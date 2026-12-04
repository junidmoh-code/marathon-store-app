// The streamed Gemini call: thought text and drafts are reported as they
// arrive, a thought part is never the output, and an image call is never retried.
import test from "node:test";
import assert from "node:assert/strict";
import { streamImage, sseSplit, foldChunk, newState } from "../newArrivals/studio/gemini-stream.mjs";

const b64 = (s) => Buffer.from(s).toString("base64");
const event = (parts, extra = {}) => `data: ${JSON.stringify({ candidates: [{ content: { parts } }], ...extra })}\n\n`;
// A streamed body cut at awkward places (mid-line), as the network delivers it.
function sseResponse(text, { status = 200, cut = 37 } = {}) {
  const bytes = Buffer.from(text);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += cut) chunks.push(bytes.subarray(i, i + cut));
  return { ok: status === 200, status, body: (async function* () { for (const c of chunks) yield c; })(), json: async () => JSON.parse(text) };
}
const STREAM = [
  event([{ thought: true, text: "First I look at the hoodie. " }]),
  event([{ thought: true, inlineData: { mimeType: "image/png", data: b64("draft-1") } }]),
  event([{ thought: true, text: "Then I place it." }, { thought: true, inline_data: { mime_type: "image/png", data: b64("FINAL") } }]),
  event([{ inlineData: { mimeType: "image/jpeg", data: b64("FINAL") } }, { text: "Done." }], { usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 5 } }),
].join("");

test("sseSplit keeps an unfinished line for the next chunk", () => {
  assert.deepEqual(sseSplit("data: {\"a\":1}\n\ndata: {\"b\""), { payloads: ["{\"a\":1}"], rest: "data: {\"b\"" });
  assert.deepEqual(sseSplit("event: x\ndata: [DONE]\n").payloads, []);
});

test("foldChunk: a thought image is a draft, never the output", () => {
  const s = newState();
  const evs = foldChunk(s, { candidates: [{ content: { parts: [{ thought: true, inlineData: { data: "AAA" } }, { inlineData: { data: "BBB" } }] } }] });
  assert.deepEqual(evs.map((e) => e.type), ["draft"]);
  assert.equal(s.image.data, "BBB");
  assert.equal(s.drafts.length, 1);
});

test("streamImage reports thoughts and drafts in order and returns the final image with its usage", async () => {
  const seen = [];
  const calls = [];
  const out = await streamImage("gemini-3-pro-image", [{ text: "p" }], { aspectRatio: "3:4", imageSize: "2K" }, {
    apiKey: "k",
    fetchImpl: async (url, init) => { calls.push({ url, init }); return sseResponse(STREAM); },
    onEvent: (ev) => seen.push(ev.type === "thought" ? `t:${ev.text}` : `d:${ev.n}`),
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /gemini-3-pro-image:streamGenerateContent\?alt=sse$/);
  assert.equal(calls[0].init.headers["x-goog-api-key"], "k");
  assert.deepEqual(JSON.parse(calls[0].init.body).generationConfig, { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: "3:4", imageSize: "2K" }, thinkingConfig: { includeThoughts: true } });
  assert.deepEqual(seen, ["t:First I look at the hoodie. ", "d:1", "t:Then I place it.", "d:2"]);
  assert.equal(out.buffer.toString(), "FINAL");
  assert.equal(out.thoughts, "First I look at the hoodie. Then I place it.");
  assert.equal(out.thoughtImages, 2);
  // The draft identical to the final image is the final image, not a draft.
  assert.deepEqual(out.drafts.map((d) => d.buffer.toString()), ["draft-1"]);
  assert.deepEqual(out.usage, { promptTokenCount: 9, candidatesTokenCount: 5 });
  assert.equal(out.text, "Done.");
});

test("an API error is thrown with its status and the image call is NOT retried", async () => {
  let n = 0;
  const fetchImpl = async () => { n += 1; return sseResponse(JSON.stringify({ error: { message: "The model is overloaded" } }), { status: 503 }); };
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", fetchImpl }), (e) => e.status === 503 && /overloaded/.test(e.message));
  assert.equal(n, 1);
});

test("a 400 naming the thinking field is resent once without it; any other 400 is final", async () => {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return bodies.length === 1 ? sseResponse(JSON.stringify({ error: { message: "Unknown name thinkingConfig" } }), { status: 400 }) : sseResponse(STREAM);
  };
  const out = await streamImage("m", [], {}, { apiKey: "k", fetchImpl });
  assert.equal(bodies.length, 2);
  assert.equal("thinkingConfig" in bodies[1].generationConfig, false);
  assert.match(out.thoughtsUnsupported, /thinkingConfig/);
  let n = 0;
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => { n += 1; return sseResponse(JSON.stringify({ error: { message: "bad image" } }), { status: 400 }); } }), /bad image/);
  assert.equal(n, 1);
});

test("an answer with no image is a refusal, with Gemini's words", async () => {
  const text = `data: ${JSON.stringify({ candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [{ text: "I can't make that." }] } }] })}\n\n`;
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => sseResponse(text) }), (e) => e.refusal === true && /IMAGE_SAFETY/.test(e.message) && /can't make/.test(e.message));
});

test("no key, no call", async () => {
  await assert.rejects(streamImage("m", [], {}, { fetchImpl: async () => { throw new Error("called"); } }), /no Gemini key/);
});

// ── a paid image is never thrown away; a broken stream is not "Gemini declined" ──
function breakingResponse(text, { failAfter }) {
  const bytes = Buffer.from(text);
  return { ok: true, status: 200, body: (async function* () { yield bytes.subarray(0, failAfter); throw new Error("socket hang up"); })() };
}

test("the connection breaks AFTER the image arrived: the image is kept", async () => {
  const text = event([{ inlineData: { mimeType: "image/jpeg", data: b64("FINAL") } }]) + event([{ text: "trailing" }]);
  const cutAt = text.indexOf("\n\n") + 2;
  const out = await streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => breakingResponse(text, { failAfter: cutAt }) });
  assert.equal(out.buffer.toString(), "FINAL");
  assert.match(out.cutShort, /socket hang up/);
});

test("the connection breaks BEFORE any image: an error, not a refusal", async () => {
  const text = event([{ thought: true, text: "thinking" }]) + event([{ inlineData: { mimeType: "image/jpeg", data: b64("FINAL") } }]);
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => breakingResponse(text, { failAfter: 20 }) }), (e) => !e.refusal && /socket hang up/.test(e.message));
});

test("an error sent inside the stream is that error — never 'Gemini declined'", async () => {
  const text = `${event([{ thought: true, text: "thinking" }])}data: ${JSON.stringify({ error: { code: 503, message: "The model is overloaded" } })}\n\n`;
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => sseResponse(text) }), (e) => e.status === 503 && !e.refusal && /overloaded/.test(e.message));
});

test("a stream that simply stops, with no image and no finish reason, is a broken connection (502), not a refusal", async () => {
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => sseResponse(event([{ thought: true, text: "thinking" }])) }), (e) => e.status === 502 && !e.refusal);
});

test("one multi-megabyte image line split over many chunks, with multi-byte text beside it, arrives whole", async () => {
  const big = Buffer.alloc(3 * 1024 * 1024, 7).toString("base64");
  const text = event([{ thought: true, text: "Je réfléchis — 思考中 ✓" }]) + event([{ inlineData: { mimeType: "image/png", data: big } }], { usageMetadata: { promptTokenCount: 1 } });
  const out = await streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => sseResponse(text, { cut: 65_537 }) });
  assert.equal(out.buffer.length, 3 * 1024 * 1024);
  assert.equal(out.thoughts, "Je réfléchis — 思考中 ✓");
  // And cut inside a multi-byte character.
  const out2 = await streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => sseResponse(text, { cut: 31 }) });
  assert.equal(out2.thoughts, "Je réfléchis — 思考中 ✓");
});

test("a timeout before any image is reported as taking too long (504)", async () => {
  const fetchImpl = (url, init) => new Promise((_, reject) => { init.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; reject(e); }); });
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", fetchImpl, timeoutMs: 20 }), (e) => e.status === 504 && /no photo within/.test(e.message));
});

test("a last payload with no trailing newline is still read", async () => {
  const text = `${event([{ thought: true, text: "t" }])}data: ${JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/jpeg", data: b64("FINAL") } }] } }] })}`;
  const out = await streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => sseResponse(text, { cut: 4096 }) });
  assert.equal(out.buffer.toString(), "FINAL");
});

// ── ONE PHOTO PER CALL + THE GUARD (3 Dec 2026) ─────────────────────────────
// Three runs were ONE Gemini call each in which it made the photo eleven times over (22,000 image tokens, five
// minutes, R46 instead of R4). The first finished photo is the photo; the call is closed, never repeated.
import { IMAGE_TIMEOUT_MS, SPEND_LIMIT_ZAR, billedZar } from "../newArrivals/studio/gemini-stream.mjs";

// A stream sent one event at a time that stops when the caller closes it (as a real connection does).
function liveResponse(events, { gapMs = 0, sent = { n: 0 } } = {}) {
  return (url, init) => ({
    ok: true, status: 200,
    body: (async function* () {
      for (const e of events) {
        if (init.signal.aborted) { const err = new Error("This operation was aborted"); err.name = "AbortError"; throw err; }
        sent.n += 1;
        yield Buffer.from(e);
        if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
      }
      // …then the connection stays open until it is closed.
      await new Promise((_, reject) => { const stop = () => { const err = new Error("This operation was aborted"); err.name = "AbortError"; reject(err); }; if (init.signal.aborted) stop(); else init.signal.addEventListener("abort", stop); });
    })(),
  });
}
const photo = (name, usage = null) => event([{ inlineData: { mimeType: "image/jpeg", data: b64(name) } }], usage ? { usageMetadata: usage } : {});
const approving = event([{ thought: true, text: "I am approving the render." }]);

test("the three-minute and R10 limits are what Junid set", () => {
  assert.equal(IMAGE_TIMEOUT_MS, 180_000);
  assert.equal(SPEND_LIMIT_ZAR, 10);
});

test("billedZar: the 3 Dec run's own usage is about R46 at list prices; a normal 4K photo about R4", () => {
  const loop = { candidatesTokenCount: 23881, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 22000 }], promptTokenCount: 1862 };
  const normal = { candidatesTokenCount: 1147, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 2000 }], promptTokenCount: 2670, thoughtsTokenCount: 271 };
  assert.ok(billedZar("gemini-3-pro-image", loop) > 40);
  assert.ok(billedZar("gemini-3-pro-image", normal) > 3 && billedZar("gemini-3-pro-image", normal) < 6);
  assert.equal(billedZar("gemini-3-pro-image", null), 0);
});

test("Gemini makes the photo ELEVEN times in one call (3 Dec 2026): the FIRST is kept and the call is closed at the second", async () => {
  const sent = { n: 0 };
  const events = [];
  for (let i = 1; i <= 11; i += 1) events.push(photo(`PHOTO-${i}`), approving);
  let calls = 0;
  const live = liveResponse(events, { sent });
  const out = await streamImage("gemini-3-pro-image", [], {}, { apiKey: "k", fetchImpl: (u, init) => { calls += 1; return live(u, init); } });
  assert.equal(out.buffer.toString(), "PHOTO-1");
  assert.equal(calls, 1, "never a second call");
  assert.equal(out.extraImages, 1);
  assert.match(out.cutShort, /make the photo again — stopped; the first photo is kept/);
  assert.equal(sent.n, 3, "the stream was closed at the second photo: nothing after it was read");
});

test("the photo is in and Gemini keeps working: the call is closed after a moment, the photo kept", async () => {
  const t0 = Date.now();
  const out = await streamImage("gemini-3-pro-image", [], {}, { apiKey: "k", graceMs: 30, fetchImpl: liveResponse([photo("PHOTO-1"), approving]) });
  assert.equal(out.buffer.toString(), "PHOTO-1");
  assert.match(out.cutShort, /kept working after the photo arrived — stopped/);
  assert.ok(Date.now() - t0 < 2000);
});

test("a stream that ends by itself right after the photo is not 'stopped' (its bill is read)", async () => {
  const usage = { promptTokenCount: 9, candidatesTokenCount: 5 };
  const out = await streamImage("m", [], {}, { apiKey: "k", fetchImpl: async () => sseResponse(photo("FINAL", usage)) });
  assert.equal(out.cutShort, undefined);
  assert.equal(out.extraImages, undefined);
  assert.deepEqual(out.usage, usage);
});

test("THE SPEND GUARD: a call that has billed past the limit with no photo is closed, said plainly, its usage kept for the spend", async () => {
  const dear = { promptTokenCount: 1000, thoughtsTokenCount: 80_000 }; // ≈ $0.96 ≈ R17
  let calls = 0;
  const live = liveResponse([event([{ thought: true, text: "thinking…" }], { usageMetadata: dear }), photo("LATE")], { gapMs: 20 });
  await assert.rejects(streamImage("gemini-3-pro-image", [], {}, { apiKey: "k", fetchImpl: (u, init) => { calls += 1; return live(u, init); } }),
    (e) => e.guard === true && /stopped at the R10 \/ 3-minute limit — this call had billed about R\d+/.test(e.message) && e.usage?.thoughtsTokenCount === dear.thoughtsTokenCount && !e.refusal);
  assert.equal(calls, 1);
});

test("THE SPEND GUARD with the photo already in: the photo is kept", async () => {
  const dear = { promptTokenCount: 1000, candidatesTokenCount: 6000, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 6000 }] };
  const out = await streamImage("gemini-3-pro-image", [], {}, { apiKey: "k", fetchImpl: liveResponse([photo("PHOTO-1", dear), approving]) });
  assert.equal(out.buffer.toString(), "PHOTO-1");
  assert.match(out.cutShort, /stopped at the R10/);
});

test("THE TIME LIMIT: no photo by the limit is a 504, and a caller cannot ask for longer than three minutes", async () => {
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", timeoutMs: 40, fetchImpl: liveResponse([approving]) }), (e) => e.status === 504 && /gave no photo within/.test(e.message));
});

test("stopped at the time limit: what the call had billed so far goes with the 504 (the spend counts it)", async () => {
  const usage = { promptTokenCount: 1000, thoughtsTokenCount: 5000 };
  await assert.rejects(streamImage("m", [], {}, { apiKey: "k", timeoutMs: 40, fetchImpl: liveResponse([event([{ thought: true, text: "t" }], { usageMetadata: usage })]) }),
    (e) => e.status === 504 && e.usage?.thoughtsTokenCount === 5000);
});

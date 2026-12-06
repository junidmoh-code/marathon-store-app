// ── GEMINI, STREAMED ────────────────────────────────────────────────────────
// The image call of the locked baseline — the same model, the same request
// body (contents + generationConfig) the Mac mini sent to :generateContent —
// sent to :streamGenerateContent instead, so the card can show Gemini's
// thought summary and its interim drafts while it works. Only the transport
// differs: the body is byte-for-byte what generateImage() built.
//
// ONE attempt per tap: an image call is never retried — a 500 or a timeout can
// come after a billed image. The one exception is a 400 naming the thinking
// field (no image made, nothing billed): the same request goes once more
// without it.
//
// ONE PHOTO PER CALL (3 Dec 2026): three runs that day were ONE call each in
// which Gemini made its photo, approved it, then made it again — eleven 4K
// photos in a row, 22,000 image tokens, five minutes, R46 a run instead of R4.
// So the FIRST finished photo is the photo: the stream is given a moment to
// end by itself and is then closed, and a second photo closes it at once.
// THE GUARD: a call is also closed at three minutes, or when what it has
// billed so far passes the spend limit.
import { createRequire } from "node:module";
import { usageRow, costOf } from "./record.mjs";
const prices = createRequire(import.meta.url)("./config/prices.json");
// S38-BOXFIX: an answer that is not a real image is refused (never stored, shown or counted as a photo).
const imageGuard = createRequire(import.meta.url)("../../lib/image-guard.cjs");
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
// THREE MINUTES (Junid, 3 Dec 2026; was 480 s): a 4K photo takes about half a minute — a call still going at three
// minutes is not making one photo.
export const IMAGE_TIMEOUT_MS = 180_000;
// How long the stream may run on after the photo has arrived (its closing lines carry the bill) before it is closed.
export const AFTER_IMAGE_GRACE_MS = 2_000;
// What one call may bill before it is closed (rand, at the configured rate).
export const SPEND_LIMIT_ZAR = 10;
export const LIMIT_TEXT = `the R${SPEND_LIMIT_ZAR} / ${Math.round(IMAGE_TIMEOUT_MS / 60_000)}-minute limit`;

/** What a call has billed so far, in rand at list prices (0 when the API has not said). Pure. */
export function billedZar(model, usage) {
  const row = usageRow(model, usage);
  if (!row) return 0;
  const zar = costOf([row], prices).zar;
  return Number.isFinite(zar) && zar > 0 ? zar : 0;
}
export const THINKING_CONFIG = Object.freeze({ includeThoughts: true });

export const imagePart = (buffer, mime = "image/jpeg") => ({ inline_data: { mime_type: mime, data: Buffer.from(buffer).toString("base64") } });
export const textPart = (text) => ({ text });

/** Is this a 400 naming the thinking field (no image made, nothing billed)? Pure. */
export function thinkingRejected(e) {
  return e?.status === 400 && /thinking|includeThoughts/i.test(String(e.message || ""));
}

/** The request body. Pure — pinned by the baseline test. */
// temperature (29 Nov 2026): set only when generation.json names one — lower = less invention.
export function requestBody(parts, imageConfig, { includeThoughts = true, temperature = null } = {}) {
  const base = { responseModalities: ["IMAGE", "TEXT"], imageConfig, ...(Number.isFinite(temperature) ? { temperature } : {}) };
  return { contents: [{ parts }], generationConfig: includeThoughts ? { ...base, thinkingConfig: { ...THINKING_CONFIG } } : base };
}

const isImg = (p) => !!(p && (p.inlineData || p.inline_data));
const inline = (p) => p.inlineData || p.inline_data;

/**
 * Fold one response chunk (a streamed event, or a whole non-streamed answer)
 * into the running state. Thought parts are never the output: the image is the
 * FIRST non-thought inline image (a later one is counted, never kept — see
 * ONE PHOTO PER CALL above). Returns the events this chunk adds. Pure.
 */
export function foldChunk(state, json) {
  const events = [];
  // An error sent inside the stream (the model failed part-way).
  if (json?.error) state.error = { status: Number(json.error.code) || 500, message: String(json.error.message || "no detail") };
  if (json?.usageMetadata) state.usage = json.usageMetadata;
  if (json?.promptFeedback?.blockReason) state.blockReason = json.promptFeedback.blockReason;
  const cand = json?.candidates?.[0];
  if (cand?.finishReason) state.finishReason = cand.finishReason;
  for (const p of cand?.content?.parts || []) {
    if (p.thought === true && p.text) {
      state.thoughts += p.text;
      events.push({ type: "thought", text: p.text });
    } else if (p.thought === true && isImg(p)) {
      const d = inline(p);
      const draft = { data: d.data, mime: d.mimeType || d.mime_type || "image/png" };
      state.drafts.push(draft);
      events.push({ type: "draft", draft, n: state.drafts.length });
    } else if (isImg(p)) {
      const d = inline(p);
      if (state.image) state.extraImages += 1;
      else state.image = { data: d.data, mime: d.mimeType || d.mime_type || "image/png" };
    } else if (p.text) {
      state.text += p.text;
    }
  }
  return events;
}

export const newState = () => ({ thoughts: "", drafts: [], image: null, text: "", usage: null, finishReason: null, blockReason: null, error: null, unread: 0, cutShort: null, extraImages: 0 });

/** Split a growing SSE buffer into complete `data:` payloads + the unfinished tail. Pure. */
export function sseSplit(buffer) {
  const lines = buffer.split(/\r?\n/);
  const rest = lines.pop();
  const payloads = [];
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const body = line.slice(5).trim();
    if (body && body !== "[DONE]") payloads.push(body);
  }
  return { payloads, rest };
}

async function once(model, body, { apiKey, fetchImpl, timeoutMs, onEvent, graceMs = AFTER_IMAGE_GRACE_MS, spendLimitZar = SPEND_LIMIT_ZAR }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const state = newState();
  // WE close the stream (never a retry): `stopped` says why, in plain words.
  let stopped = null, grace = null;
  const stop = (why) => { if (!stopped) { stopped = why; ctl.abort(); } };
  const guard = () => {
    if (state.extraImages) return stop("Gemini went on to make the photo again — stopped; the first photo is kept");
    const zar = billedZar(model, state.usage);
    if (zar > spendLimitZar) return stop(`stopped at ${LIMIT_TEXT} — this call had billed about R${zar.toFixed(2)}`);
    if (state.image && !grace) grace = setTimeout(() => stop("Gemini kept working after the photo arrived — stopped; the photo is kept"), graceMs);
  };
  try {
    const res = await fetchImpl(`${BASE}/${model}:streamGenerateContent?alt=sse`, {
      method: "POST", signal: ctl.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      const detail = (Array.isArray(json) ? json[0] : json)?.error?.message || "no detail";
      const err = new Error(`Gemini ${model} ${res.status}: ${detail}`.slice(0, 300));
      err.status = res.status;
      throw err;
    }
    const decoder = new TextDecoder();
    let buffer = "";
    const take = async (payloads) => {
      for (const body of payloads) {
        let json;
        // A line that cannot be read is counted: with no image at the end it is a broken stream, not a refusal.
        try { json = JSON.parse(body); } catch { state.unread += 1; continue; }
        for (const ev of foldChunk(state, json)) { try { await onEvent?.(ev); } catch { /* the card's view never affects the generation */ } }
        guard();
        if (stopped) return;
      }
    };
    try {
      for await (const chunk of res.body) {
        const piece = decoder.decode(chunk, { stream: true });
        buffer += piece;
        // Only a chunk that ends a line is worth splitting (the image is ONE multi-megabyte line).
        if (!piece.includes("\n")) continue;
        const { payloads, rest } = sseSplit(buffer);
        buffer = rest;
        await take(payloads);
        if (stopped) break;
      }
      if (!stopped) await take(sseSplit(`${buffer}\n`).payloads);
      if (stopped && !state.image) throw new Error(stopped);
      if (stopped) state.cutShort = stopped;
    } catch (e) {
      // THE IMAGE IS PAID FOR once it has arrived: a connection that breaks (or
      // times out, or is closed by the guard) after it is kept, never thrown away.
      if (!state.image) {
        // (What it had billed goes with the error either way: a call stopped at the time limit is counted too.)
        if (!stopped) { if (e && typeof e === "object" && !e.usage) e.usage = state.usage; throw e; }
        // Closed by the guard with no photo yet: said as that, with what was billed (the caller counts it).
        const err = new Error(stopped);
        err.guard = true; err.usage = state.usage;
        throw err;
      }
      state.cutShort = stopped || String(e?.message || e).slice(0, 120);
    }
    return state;
  } finally { clearTimeout(timer); clearTimeout(grace); }
}

/**
 * One image generation, streamed. onEvent({ type: "thought", text } |
 * { type: "draft", draft: { data, mime }, n }) is called as Gemini works.
 * → { buffer, mime, text, thoughts, thoughtImages, drafts, request, usage, requestMs, thoughtsUnsupported }
 * Throws with `refusal` when the model answered and made no image; with
 * `status` for an API error.
 */
export async function streamImage(model, parts, imageConfig, opts = {}) {
  const { apiKey, fetchImpl = fetch, onEvent = null } = opts;
  // The three-minute limit holds whatever a caller asks for: it can only be shorter.
  const timeoutMs = Math.min(IMAGE_TIMEOUT_MS, Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : IMAGE_TIMEOUT_MS);
  const lim = { ...(opts.graceMs !== undefined ? { graceMs: opts.graceMs } : {}), ...(opts.spendLimitZar !== undefined ? { spendLimitZar: opts.spendLimitZar } : {}) };
  if (!apiKey) throw new Error("no Gemini key");
  const withThoughts = opts.includeThoughts !== false;
  let body = requestBody(parts, imageConfig, { includeThoughts: withThoughts, temperature: opts.temperature ?? null });
  let thoughtsUnsupported = null;
  const t0 = Date.now();
  let state;
  try {
    state = await once(model, body, { apiKey, fetchImpl, timeoutMs, onEvent, ...lim });
  } catch (e) {
    if (e?.name === "AbortError") {
      const err = new Error(`Gemini ${model} gave no photo within ${Math.round(timeoutMs / 1000)}s`);
      err.status = 504; err.usage = e.usage || null;
      throw err;
    }
    // (The ONE resend there is: a 400 naming the thinking field — no image was made, nothing was billed.)
    if (!withThoughts || !thinkingRejected(e)) throw e;
    thoughtsUnsupported = String(e.message).slice(0, 300);
    body = requestBody(parts, imageConfig, { includeThoughts: false, temperature: opts.temperature ?? null });
    // The retry gets only what is left of the budget, so the two together stay inside the callable's 540 s.
    const left = timeoutMs - (Date.now() - t0);
    if (left <= 0) { const err = new Error(`Gemini ${model} gave no photo within ${Math.round(timeoutMs / 1000)}s`); err.status = 504; throw err; }
    try { state = await once(model, body, { apiKey, fetchImpl, timeoutMs: left, onEvent, ...lim }); }
    catch (e2) {
      if (e2?.name === "AbortError") { const err = new Error(`Gemini ${model} gave no photo within ${Math.round(timeoutMs / 1000)}s`); err.status = 504; err.usage = e2.usage || null; throw err; }
      throw e2;
    }
  }
  const requestMs = Date.now() - t0;
  if (!state.image) {
    // The stream itself failed (an error inside it, an unreadable line, or it
    // simply stopped): infrastructure — never reported as Gemini declining.
    if (state.error || state.unread || (!state.finishReason && !state.blockReason)) {
      const err = new Error(state.error ? `Gemini ${model} ${state.error.status}: ${state.error.message}`.slice(0, 300) : `the connection to Gemini ${model} broke before the photo arrived`);
      err.status = state.error ? state.error.status : 502;
      err.usage = state.usage;
      throw err;
    }
    const why = state.finishReason || state.blockReason;
    const err = new Error(`generation returned no image (${why})${state.text ? `: ${state.text.trim().slice(0, 200)}` : ""}`);
    err.refusal = true;
    err.usage = state.usage;
    throw err;
  }
  // NOT A PHOTO (S38-BOXFIX, 6 Dec 2026): bytes that are not a real image (words, an error page) are refused here —
  // never stored, never shown, never counted as a photo.
  try { imageGuard.assertImageBytes(Buffer.from(state.image.data, "base64"), state.image.mime); }
  catch (e) { e.usage = state.usage; throw e; }
  // A draft identical to the final image IS the final image, not a draft.
  const drafts = state.drafts.filter((d) => d.data && d.data !== state.image.data)
    .map((d) => ({ buffer: Buffer.from(d.data, "base64"), mime: d.mime }));
  return {
    buffer: Buffer.from(state.image.data, "base64"), mime: state.image.mime, text: state.text.trim(),
    thoughts: state.thoughts.trim() || null, thoughtImages: state.drafts.length, drafts,
    request: body.generationConfig, usage: state.usage, requestMs, thoughtsUnsupported,
    ...(state.cutShort ? { cutShort: state.cutShort } : {}),
    // Gemini had started the photo again (the guard closed the call): how many more it had sent.
    ...(state.extraImages ? { extraImages: state.extraImages } : {}),
  };
}

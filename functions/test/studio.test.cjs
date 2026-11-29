// The photo studio callable against the fake RTDB: one tap = one Gemini call,
// progress streamed, the photo kept with its code, its real cost and its log;
// a failure gives the item back; a second tap while one runs is refused.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const core = require("../newArrivals/core.cjs");
const { _internals: studio } = require("../newArrivals/studio.js");

const NOW = 1_791_100_000_000;
const PID = "p1791099990000";
const jpeg = (w, h, colour) => sharp({ create: { width: w, height: h, channels: 3, background: colour } }).jpeg().toBuffer();

async function world({ item = {}, product = {} } = {}) {
  const db = makeFakeDb({
    products: { [PID]: { name: "Grey Fleece Hoodie", categoryKey: "hoodies", photoUrl: "https://x/orig.jpg", stockPrice: 300, ...product } },
    new_arrivals: {
      genSeq: 80,
      items: { [PID]: { pid: PID, status: "new", enqueuedAt: 5, statusAt: 5, name: "Grey Fleece Hoodie", categoryKey: "hoodies", originalUrl: "https://x/orig.jpg", ...item } },
      by_status: { [item.status || "new"]: { [PID]: 5 } },
    },
  });
  const uploads = [];
  const saved = [];
  const plate = { buffer: await jpeg(543, 724, "#888"), width: 543, height: 724, file: "fence-single.png" };
  let clock = NOW;
  const calls = [];
  const deps = {
    now: () => (clock += 1000),
    bucket: {
      name: "b",
      file: (p) => ({ save: async (buf, opts) => { (p.endsWith(".json") ? saved : uploads).push({ path: p, bytes: buf.length, opts }); } }),
    },
    fetchBytes: async (url) => { calls.push(["fetch", url]); return { buffer: await jpeg(400, 500, "#a52") }; },
    // No matte in the tests unless one asks for it: a garment's cut-out input then falls back to the staff photo.
    cutout: async () => null,
    assets: {
      loadPlate: async () => plate,
      loadReference: async () => null,
      libraryBox: async () => null,
    },
    fx: async () => ({ rate: 17.5, day: "2026-10-04", source: "test" }),
    image: async (model, parts, imageConfig, opts) => {
      calls.push(["image", model, imageConfig, parts]);
      await opts.onEvent({ type: "thought", text: "Placing the hoodie on the fence." });
      await opts.onEvent({ type: "draft", n: 1, draft: { data: (await jpeg(300, 400, "#333")).toString("base64"), mime: "image/jpeg" } });
      return {
        buffer: await jpeg(1536, 2048, "#777"), mime: "image/jpeg", text: "", thoughts: "Placing the hoodie on the fence.", thoughtImages: 1, drafts: [],
        request: { responseModalities: ["IMAGE", "TEXT"], imageConfig, thinkingConfig: { includeThoughts: true } },
        usage: { promptTokenCount: 9000, candidatesTokenCount: 1200, thoughtsTokenCount: 300, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1120 }] },
        requestMs: 42_000, thoughtsUnsupported: null,
      };
    },
  };
  return { db, deps, uploads, saved, calls };
}
const itemOf = async (db) => (await db.ref(`${core.ITEMS}/${PID}`).once()).val();

test("one tap: Gemini is called once, progress is streamed, the photo lands on the item with code, cost and log", async () => {
  const w = await world();
  const events = [];
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps, (ev) => events.push(ev));
  assert.equal(out.ok, true);
  assert.equal(out.code, "G-0081");
  // ONE image call, on the locked model, size and the plate's nearest aspect.
  const image = w.calls.filter((c) => c[0] === "image");
  assert.equal(image.length, 1);
  assert.equal(image[0][1], "gemini-3-pro-image");
  assert.deepEqual(image[0][2], { aspectRatio: "3:4", imageSize: "4K" });
  // Generated from the ORIGINAL staff photo.
  assert.deepEqual(w.calls.filter((c) => c[0] === "fetch").map((c) => c[1]), ["https://x/orig.jpg"]);
  // The card saw the thought and the draft while it worked.
  assert.ok(events.some((e) => e.type === "thought" && /hoodie/.test(e.text)));
  const draft = events.find((e) => e.type === "draft");
  assert.match(draft.url, /-draft-1\.jpg/);
  assert.ok(events.findIndex((e) => e.type === "thought") < events.findIndex((e) => e.type === "status" && /Finishing/.test(e.text)));

  const item = await itemOf(w.db);
  assert.equal(item.status, "ready");
  assert.equal(item.generateRequest, undefined);
  const gen = item.generations[out.genId];
  assert.equal(item.currentGen, out.genId);
  assert.equal(item.generatedUrl, gen.url);
  assert.equal(gen.code, "G-0081");
  assert.equal(gen.model, "gemini-3-pro-image");
  assert.equal(gen.method, "full");
  assert.equal(gen.verdict, undefined, "a manual photo carries no verdict");
  assert.equal(item.verdict, undefined);
  assert.equal(item.naming.status, "pending");
  // REAL cost, from the usage: (9000×2 + (80+300)×12 + 1120×120) / 1e6 USD at R17.50.
  assert.equal(gen.costEstimated, false);
  assert.equal(gen.costUsd, 0.157);
  assert.equal(gen.costZar, 2.75);
  assert.equal(gen.usdZar, 17.5);
  // The index moved with the item; the ledger row says "generate".
  assert.equal((await w.db.ref(`${core.BY_STATUS}/ready/${PID}`).once()).val(), 5);
  assert.equal((await w.db.ref(`${core.BY_STATUS}/new/${PID}`).once()).val(), null);
  const decisions = Object.values((await w.db.ref(core.DECISIONS).once()).val());
  assert.deepEqual(decisions.map((d) => d.action), ["generate"]);
  // The learning log: RTDB without the prompt text, the stored record with it.
  const log = (await w.db.ref(`${core.GENLOG}/G-0081`).once()).val();
  assert.equal(log.promptText, undefined);
  assert.match(log.promptSha, /^[0-9a-f]{64}$/);
  assert.equal(log.thoughts, "Placing the hoodie on the fence.");
  assert.equal(log.drafts.length, 1);
  assert.equal(log.inputs.map((i) => i.role).join(","), "plate,source", "a garment is sent no layout diagram (21 Nov 2026)");
  assert.equal(w.saved.length, 1);
  assert.match(w.saved[0].path, /\.genlog\.json$/);
  // What the card gets back never carries the log's heavy fields.
  assert.equal(out.item.generations[out.genId].promptText, undefined);
  assert.equal(out.costZar, 2.75);
});

test("regenerate keeps every earlier photo and makes the new one the main photo", async () => {
  const w = await world({ item: { status: "ready", currentGen: "g1", generatedUrl: "https://x/g1.jpg", generations: { g1: { url: "https://x/g1.jpg", at: 1, code: "G-0007", loved: true } }, approvedAt: 9 } });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const item = await itemOf(w.db);
  assert.deepEqual(Object.keys(item.generations).sort(), ["g1", out.genId].sort());
  assert.equal(item.generations.g1.loved, true);
  assert.equal(item.currentGen, out.genId);
  assert.equal(item.approvedAt, undefined, "a new lap needs its own Approve");
  assert.equal(item.generations[out.genId].reason, "regenerate");
  const decisions = Object.values((await w.db.ref(core.DECISIONS).once()).val());
  assert.deepEqual(decisions.map((d) => d.action), ["regenerate"]);
});

test("a second tap while a photo is being made is refused — and Gemini is not called", async () => {
  const w = await world({ item: { generateRequest: { at: NOW - 60_000, by: "junid", studio: true } } });
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /already being made/);
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 0);
});

test("a request left by a run that died no longer blocks a tap", async () => {
  const w = await world({ item: { generateRequest: { at: NOW - core.REQUEST_STALE_MS - 60_000, by: "junid", studio: true } } });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(out.ok, true);
});

test("a failed generation gives the item back with a plain note and nothing else changed", async () => {
  const w = await world({ item: { status: "ready", currentGen: "g1", generatedUrl: "https://x/g1.jpg", generations: { g1: { url: "https://x/g1.jpg", at: 1 } } } });
  w.deps.image = async () => { const e = new Error("Gemini gemini-3-pro-image 503: The model is overloaded"); e.status = 503; throw e; };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /busy — tap Generate again/);
  const item = await itemOf(w.db);
  assert.equal(item.generateRequest, undefined);
  assert.equal(item.status, "ready");
  assert.equal(item.currentGen, "g1");
  assert.equal(item.lastAttempt.failed, true);
  assert.equal((await w.db.ref(`${core.ROOT}/genSeq`).once()).val(), 80, "no code is spent on a failure");
  assert.equal((await w.db.ref(core.DECISIONS).once()).val(), null);
});

test("an item on the Done tab is never regenerated", async () => {
  const w = await world({ item: { status: "approved" } });
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /not on the New tab/);
  assert.equal(w.calls.length, 0);
});

test("no usage from the API: the cost is the marked estimate, never R0", async () => {
  const w = await world();
  const image = w.deps.image;
  w.deps.image = async (...a) => ({ ...(await image(...a)), usage: null });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.costEstimated, true);
  assert.ok(gen.costZar > 0);
});

test("a category with no plate is refused before any Gemini call", async () => {
  const w = await world({ product: { categoryKey: "perfume" }, item: { categoryKey: "perfume" } });
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /no background/);
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 0);
  assert.equal((await itemOf(w.db)).generateRequest, undefined);
});

// ── A PAID PHOTO IS NEVER LOST; A LATE ONE NEVER CHANGES WHAT JUNID DECIDED ──
const STATS = `${core.ROOT}/stats`;

test("the spend is counted with the photo: real rand added to the total, nothing to the estimated part", async () => {
  const w = await world();
  await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const stats = (await w.db.ref(STATS).once()).val();
  assert.deepEqual(stats.totalSpentZar, { ".sv": { increment: 2.75 } });
  assert.deepEqual(stats.generations, { ".sv": { increment: 1 } });
  assert.equal(stats.estimatedPartZar, undefined);
});

test("usage without the image's own token count is NOT priced as real (it would be ten times too low)", async () => {
  const w = await world();
  const image = w.deps.image;
  w.deps.image = async (...a) => ({ ...(await image(...a)), usage: { promptTokenCount: 9000, candidatesTokenCount: 1200 } });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.costEstimated, true);
  assert.ok(gen.costZar > 2, "the list-price estimate of a 2K image");
  assert.deepEqual((await w.db.ref(`${STATS}/estimatedPartZar`).once()).val(), { ".sv": { increment: gen.costZar } });
});

test("the day's rate could not be read: the configured rate is used and the photo says so", async () => {
  const w = await world();
  w.deps.fx = async () => { throw new Error("offline"); };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.usdZarFallback, true);
  assert.equal(gen.usdZar, 18);
});

test("a storage hiccup after Gemini answered is retried — the paid photo lands", async () => {
  const w = await world();
  let fails = 2;
  const file = w.deps.bucket.file;
  w.deps.bucket.file = (p) => {
    const f = file(p);
    return { save: async (...a) => { if (/\/gen_\d+\.jpg$/.test(p) && fails-- > 0) throw new Error("503 backend error"); return f.save(...a); } };
  };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(out.ok, true);
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 1, "Gemini is never called again for it");
  assert.equal((await itemOf(w.db)).currentGen, out.genId);
});

test("storage down for good after Gemini answered: Junid is told it was charged, the item is given back, Gemini was called once", async () => {
  const w = await world();
  const file = w.deps.bucket.file;
  w.deps.bucket.file = (p) => (/\/gen_\d+\.jpg$/.test(p) ? { save: async () => { throw new Error("503 backend error"); } } : file(p));
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /made but could not be stored — it was charged/);
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 1);
  const item = await itemOf(w.db);
  assert.equal(item.generateRequest, undefined);
  assert.match(item.lastAttempt.reason, /charged/);
});

test("a failed regenerate leaves the item EXACTLY as it was: name, approval lap and rejection untouched", async () => {
  const before = { status: "rejected", currentGen: "g1", generatedUrl: "https://x/g1.jpg", generations: { g1: { url: "https://x/g1.jpg", at: 1 } },
    suggestedName: "Fleece hoodie in grey", rejection: { code: "junid", reason: "colour off" }, destinations: { shopify: { at: 3 } } };
  const w = await world({ item: before });
  w.deps.image = async () => { const e = new Error("Gemini gemini-3-pro-image 500: internal"); e.status = 500; throw e; };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /could not be made — tap Generate again/);
  const item = await itemOf(w.db);
  for (const k of Object.keys(before)) assert.deepEqual(item[k], before[k], k);
  assert.equal(item.lastAttempt.reason, "the photo could not be made — tap Generate again", "a fixed sentence: no upstream text reaches the card");
});

test("skipped while its photo was being made: the photo is only ADDED — the item stays skipped, nothing is named or shown", async () => {
  const w = await world();
  const image = w.deps.image;
  w.deps.image = async (...a) => {
    const cur = await itemOf(w.db);
    const next = { ...cur, status: "skipped", skippedFrom: "new" };
    delete next.generateRequest;
    await w.db.ref(`${core.ITEMS}/${PID}`).set(next);
    return image(...a);
  };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(out.addedOnly, true);
  const item = await itemOf(w.db);
  assert.equal(item.status, "skipped");
  assert.ok(item.generations[out.genId].url, "the paid photo is kept");
  assert.equal(item.currentGen, undefined);
  assert.equal(item.generatedUrl, undefined);
  assert.equal(item.naming, undefined);
});

test("JUNID'S APPROVE IS FINAL: a run that outlives its claim never replaces the photo he approved", async () => {
  const w = await world({ item: { status: "ready", currentGen: "g1", generatedUrl: "https://x/g1.jpg", generations: { g1: { url: "https://x/g1.jpg", at: 1 } }, suggestedName: "Approved name" } });
  const image = w.deps.image;
  w.deps.image = async (...a) => {
    // Meanwhile (the claim went stale) Junid approved the photo he was looking at.
    const cur = await itemOf(w.db);
    const next = { ...cur, status: "approved", approvedAt: NOW + 5, approvedBy: "junid" };
    delete next.generateRequest;
    await w.db.ref(`${core.ITEMS}/${PID}`).set(next);
    return image(...a);
  };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const item = await itemOf(w.db);
  assert.equal(item.status, "approved");
  assert.equal(item.approvedAt, NOW + 5);
  assert.equal(item.currentGen, "g1");
  assert.equal(item.generatedUrl, "https://x/g1.jpg", "the chain publishes generatedUrl: it is still the approved photo");
  assert.equal(item.suggestedName, "Approved name");
  assert.ok(item.generations[out.genId].url);
  assert.equal(out.addedOnly, true);
});

test("a second run's claim is never cleared by the first run landing", async () => {
  const w = await world();
  const image = w.deps.image;
  const other = { at: NOW + 999_999, by: "junid", studio: true };
  w.deps.image = async (...a) => { await w.db.ref(`${core.ITEMS}/${PID}/generateRequest`).set(other); return image(...a); };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const item = await itemOf(w.db);
  assert.deepEqual(item.generateRequest, other);
  assert.ok(item.generations[out.genId].url);
  assert.equal(item.currentGen, undefined);
});

test("photos are fetched only from the app's own storage, over https, with no redirect followed", async () => {
  const seen = [];
  const fetchImpl = async (u, init) => { seen.push([String(u), init.redirect]); return { ok: true, headers: { get: () => "10" }, arrayBuffer: async () => new ArrayBuffer(10) }; };
  await assert.rejects(studio.fetchBytes("http://firebasestorage.googleapis.com/a", { fetchImpl }), /own storage/);
  await assert.rejects(studio.fetchBytes("https://169.254.169.254/computeMetadata/v1/", { fetchImpl }), /own storage/);
  await assert.rejects(studio.fetchBytes("https://evil.example/firebasestorage.googleapis.com/a", { fetchImpl }), /own storage/);
  await assert.rejects(studio.fetchBytes("not a url", { fetchImpl }), /not a web address/);
  assert.equal(seen.length, 0);
  assert.equal((await studio.fetchBytes("https://firebasestorage.googleapis.com/v0/b/x/o/p.jpg?alt=media", { fetchImpl })).buffer.length, 10);
  assert.deepEqual(seen.map((s) => s[1]), ["error"]);
  await assert.rejects(studio.fetchBytes("https://storage.googleapis.com/x", { fetchImpl: async () => ({ ok: true, headers: { get: () => String(41 * 1024 * 1024) }, arrayBuffer: async () => new ArrayBuffer(1) }) }), /too large/);
});

test("a failing run never clears a request that is not its own", async () => {
  const w = await world();
  const other = { at: NOW + 999_999, by: "junid", studio: true };
  w.deps.image = async () => { await w.db.ref(`${core.ITEMS}/${PID}/generateRequest`).set(other); const e = new Error("500"); e.status = 500; throw e; };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /could not be made/);
  const item = await itemOf(w.db);
  assert.deepEqual(item.generateRequest, other);
  assert.equal(item.lastAttempt, undefined, "the other run's item is not marked failed");
});

test("storage down after Gemini answered: what the image cost is still counted in the spend", async () => {
  const w = await world();
  const file = w.deps.bucket.file;
  w.deps.bucket.file = (p) => (/\/gen_\d+\.jpg$/.test(p) ? { save: async () => { throw new Error("503 backend error"); } } : file(p));
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /it was charged/);
  assert.deepEqual((await w.db.ref(`${STATS}/totalSpentZar`).once()).val(), { ".sv": { increment: 2.75 } });
});

// The landing write commits on the server, but its answer is lost: the retry
// must see it already landed — the lane index still moves, the photo is still "mine".
function loseFirstLandingAnswer(db) {
  const ref = db.ref.bind(db);
  let lost = false;
  db.ref = (path) => {
    const r = ref(path);
    if (path !== `${core.ITEMS}/${PID}`) return r;
    const transaction = r.transaction.bind(r);
    r.transaction = async (fn) => {
      const res = await transaction(fn);
      const v = res && res.snapshot && res.snapshot.val();
      if (!lost && v && v.currentGen && String(v.currentGen).startsWith("g17")) { lost = true; throw new Error("socket closed"); }
      return res;
    };
    return r;
  };
}

test("the landing write is safe to retry: one generation, the lane index moved, the photo is the card's", async () => {
  const w = await world();
  loseFirstLandingAnswer(w.db);
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(out.addedOnly, undefined);
  const item = await itemOf(w.db);
  assert.equal(item.status, "ready");
  assert.deepEqual(Object.keys(item.generations), [out.genId]);
  assert.equal((await w.db.ref(`${core.BY_STATUS}/ready/${PID}`).once()).val(), 5);
  assert.equal((await w.db.ref(`${core.BY_STATUS}/new/${PID}`).once()).val(), null);
  assert.deepEqual(Object.values((await w.db.ref(core.DECISIONS).once()).val()).map((d) => d.action), ["generate"]);
});

test("the photo could not be put on the item at all: a rescue row names it, the spend is counted, the item is given back", async () => {
  const w = await world();
  const ref = w.db.ref.bind(w.db);
  let claimed = false;
  w.db.ref = (path) => {
    const r = ref(path);
    if (path !== `${core.ITEMS}/${PID}`) return r;
    const transaction = r.transaction.bind(r);
    // The claim goes through; every landing try fails; the release goes through.
    r.transaction = async (fn) => {
      if (!claimed) { claimed = true; return transaction(fn); }
      const probe = fn((await r.once()).val());
      if (probe && probe.lastAttempt && probe.lastAttempt.failed) return transaction(fn);
      throw new Error("database unavailable");
    };
    return r;
  };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /made but could not be put on the card/);
  const rescue = (await w.db.ref(`${core.ROOT}/rescue/${PID}`).once()).val();
  assert.equal(Object.keys(rescue).length, 1);
  assert.match(Object.values(rescue)[0].gen.url, /gen_\d+\.jpg/);
  assert.deepEqual((await w.db.ref(`${STATS}/totalSpentZar`).once()).val(), { ".sv": { increment: 2.75 } });
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 1);
  // Given back: the next tap is not refused, and the card says what happened.
  const item = await itemOf(w.db);
  assert.equal(item.generateRequest, undefined);
  assert.equal(item.lastAttempt.failed, true);
  assert.match(item.lastAttempt.reason, /it is kept/);
});

test("a paid failure with no usage reported: the estimate is counted AND marked as estimated", async () => {
  const w = await world();
  const image = w.deps.image;
  w.deps.image = async (...a) => ({ ...(await image(...a)), usage: null });
  const file = w.deps.bucket.file;
  w.deps.bucket.file = (p) => (/\/gen_\d+\.jpg$/.test(p) ? { save: async () => { throw new Error("503"); } } : file(p));
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /it was charged/);
  const stats = (await w.db.ref(STATS).once()).val();
  assert.deepEqual(stats.estimatedPartZar, stats.totalSpentZar);
  assert.ok(stats.totalSpentZar[".sv"].increment > 2);
});

test("a request left for the retired Mac mini queue is taken over by a tap (nobody else will serve it)", async () => {
  const w = await world({ item: { generateRequest: { at: 1, by: "junid" } } });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(out.ok, true);
  assert.equal((await itemOf(w.db)).generateRequest, undefined);
});

test("a late photo (the item was approved meanwhile) writes no decision row for Junid", async () => {
  const w = await world({ item: { status: "ready", currentGen: "g1", generatedUrl: "https://x/g1.jpg", generations: { g1: { url: "https://x/g1.jpg", at: 1 } } } });
  const image = w.deps.image;
  w.deps.image = async (...a) => {
    const cur = await itemOf(w.db);
    const next = { ...cur, status: "approved", approvedAt: NOW + 5 };
    delete next.generateRequest;
    await w.db.ref(`${core.ITEMS}/${PID}`).set(next);
    return image(...a);
  };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal((await w.db.ref(core.DECISIONS).once()).val(), null);
  // It is still in the learning log and the spend.
  assert.ok((await w.db.ref(`${core.GENLOG}/${out.code}`).once()).val());
});

test("a shoe whose own box photo cannot be read is still generated — never held back for its box", async () => {
  const w = await world({ product: { name: "Nike Air", categoryKey: "sneakers", brand: "Nike", photoBoxUrl: "https://cdn.other.example/box.jpg" }, item: { categoryKey: "sneakers" } });
  const fetchBytes = w.deps.fetchBytes;
  w.deps.fetchBytes = async (url) => { if (/box\.jpg/.test(url)) throw new Error("the photo is not stored in the app's own storage"); return fetchBytes(url); };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const item = await itemOf(w.db);
  assert.equal(item.boxUsed.mode, "none");
  assert.ok(item.generations[out.genId].url);
  // It is said on the record, not hidden.
  assert.match((await w.db.ref(`${core.GENLOG}/${out.code}/boxNote`).once()).val(), /own box photo could not be read/);
  // The SHOE photo failing is never swallowed.
  const w2 = await world({ product: { categoryKey: "sneakers" }, item: { categoryKey: "sneakers" } });
  w2.deps.fetchBytes = async () => { throw new Error("fetch 500 for the photo"); };
  await assert.rejects(studio.studioGenerate(w2.db, { pid: PID }, "junid", w2.deps), /could not be made/);
});

// ── the method, the layers in force, the numbers kept ────────────────────────
const garmentOnGrey = (fill) => sharp(Buffer.from(`<svg width="900" height="1200" xmlns="http://www.w3.org/2000/svg"><rect width="900" height="1200" fill="#DEDEDE"/><path d="M 300 150 L 600 150 L 760 330 L 660 420 L 620 370 L 620 1050 L 280 1050 L 280 370 L 240 420 L 140 330 Z" fill="${fill}"/></svg>`)).png().toBuffer();

test("Split on a tap: Gemini makes the product only, code places it; the record says split and keeps both photos", async () => {
  const w = await world();
  const image = w.deps.image;
  w.deps.image = async (model, parts, cfg, opts) => ({ ...(await image(model, parts, cfg, opts)), buffer: await garmentOnGrey("#1d3f8a"), mime: "image/png" });
  const out = await studio.studioGenerate(w.db, { pid: PID, method: "split" }, "junid", w.deps);
  const item = await itemOf(w.db);
  const gen = item.generations[out.genId];
  assert.equal(gen.method, "split");
  assert.match(gen.promptVersion, /^split-product-.* \(split\)$/);
  assert.equal(gen.note, undefined);
  // No plate, reference or diagram is sent to Gemini in the split method.
  const call = w.calls.find((c) => c[0] === "image");
  assert.equal(call[3].length, 3);
  const log = (await w.db.ref(`${core.GENLOG}/${out.code}`).once()).val();
  assert.equal(log.method, "split");
  assert.match(log.split.productImage.path, /-product\.jpg$/);
  assert.ok(log.split.placed.garment);
  // What Gemini was sent, and what code itself put in the photo.
  assert.equal(log.inputs.map((i) => i.role).join(","), "source,plate (placed by code)");
});

test("Split that cannot place the product: Gemini's photo is the generation, with a plain note on it for the card", async () => {
  const w = await world();
  const image = w.deps.image;
  w.deps.image = async (model, parts, cfg, opts) => ({ ...(await image(model, parts, cfg, opts)), buffer: await garmentOnGrey("#DEDEDE"), mime: "image/png" });
  const out = await studio.studioGenerate(w.db, { pid: PID, method: "split" }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.match(gen.url, /-product\.jpg/);
  assert.match(gen.note, /^Split could not place this one/);
  assert.equal(out.item.generations[out.genId].note, gen.note);
});

test("the item's own method is used when the tap names none; with neither, Full Gemini", async () => {
  const split = await world({ item: { method: "split" } });
  const image = split.deps.image;
  split.deps.image = async (model, parts, cfg, opts) => ({ ...(await image(model, parts, cfg, opts)), buffer: await garmentOnGrey("#1d3f8a"), mime: "image/png" });
  const a = await studio.studioGenerate(split.db, { pid: PID }, "junid", split.deps);
  assert.equal((await itemOf(split.db)).generations[a.genId].method, "split");
  const full = await world();
  const b = await studio.studioGenerate(full.db, { pid: PID }, "junid", full.deps);
  assert.equal((await itemOf(full.db)).generations[b.genId].method, "full");
});

test("a hoodie's prompt carries the garment finish; the record names the layers that made the photo, and pixel measurements are kept", async () => {
  const w = await world();
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.deepEqual(gen.layers, { garmentFinish: true });
  assert.equal(gen.promptVersion, "baseline-2026-10-02+garmentFinish (studio-2026-11-29.fidelity)");
  const call = w.calls.find((c) => c[0] === "image");
  assert.match(call[3][0].text, /^THE FIRST RULE — THE SAME GARMENT/);
  const log = (await w.db.ref(`${core.GENLOG}/${out.code}`).once()).val();
  assert.ok(log.measurements && log.measurements.noise && log.measurements.background, "numbers for the weekly report");
  assert.ok(gen.measurements);
});

test("a t-shirt (and a golf polo) gets the garment finish too since 21 Nov 2026 — no garment is left on the bare baseline", async () => {
  for (const key of ["t-shirts", "golf-t-shirts"]) {
    const w = await world({ product: { categoryKey: key, name: "Plain Tee" }, item: { categoryKey: key } });
    const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
    const gen = (await itemOf(w.db)).generations[out.genId];
    assert.deepEqual(gen.layers, { garmentFinish: true });
    assert.match(w.calls.find((c) => c[0] === "image")[3][0].text, /^THE FIRST RULE — THE SAME GARMENT/);
  }
});

test("a sneaker with no box photo: the brand's library box and two example photos are sent, each labelled for what it is", async () => {
  const w = await world({ product: { name: "Nike Air", categoryKey: "sneakers", brand: "Nike" }, item: { categoryKey: "sneakers" } });
  const lib = await sharp({ create: { width: 300, height: 200, channels: 4, background: "#e85d04" } }).png().toBuffer();
  const ex = await jpeg(300, 400, "#222");
  w.deps.assets = { ...w.deps.assets, libraryBox: async (key) => (key === "nike" ? { buffer: lib, kind: "stand-in" } : null), loadReference: async () => ({ buffer: await jpeg(300, 400, "#444"), file: "footwear-reference.png" }),
    loadExamples: async () => [{ file: "a.jpg", forModel: ex }, { file: "b.jpg", forModel: ex }] };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const parts = w.calls.find((c) => c[0] === "image")[3];
  const labels = parts.filter((p) => p.text).map((p) => p.text.split(" — ")[0]);
  // The example photos are switched off (4 Oct live test: the request got no answer in 5 minutes with them).
  assert.deepEqual(labels.slice(1), ["BACKGROUND PLATE", "REFERENCE", "LAYOUT DIAGRAM", "SHOE PHOTO", "BOX PHOTO"]);
  assert.match(parts[0].text, /the sentence above calling it "this product's own box" does not apply/);
  assert.match(parts.find((p) => p.text && p.text.startsWith("BOX PHOTO")).text, /a box of this shoe's brand/);
  assert.match(parts[0].text, /Only if the SHOE PHOTO shows no box, use the brand's box/);
  const item = await itemOf(w.db);
  assert.deepEqual(item.boxUsed, { mode: "library", source: "stand-in", brand: "nike" });
  assert.deepEqual(item.generations[out.genId].layers, { footwearBox: true, footwearPose: true });
  assert.equal(item.generations[out.genId].promptVersion, "baseline-2026-10-02+footwearBox+footwearPose (studio-2026-10-04.1)");
  const log = (await w.db.ref(`${core.GENLOG}/${out.code}`).once()).val();
  assert.equal(log.inputs.map((i) => i.role).join(","), "plate,reference,layoutDiagram,source,box");
});

test("Gemini's prepaid credit has run out (402): said in those words — not 'tap again' — and the item is given back", async () => {
  const w = await world();
  w.deps.image = async () => { const e = new Error("Gemini gemini-3-pro-image 402: Your prepayment credits are depleted."); e.status = 402; throw e; };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /No photo — the Gemini prepaid credit has run out — top it up in Google AI Studio, then tap Generate again\./);
  const item = await itemOf(w.db);
  assert.equal(item.generateRequest, undefined);
  assert.match(item.lastAttempt.reason, /prepaid credit has run out/);
});

test("the example photos cannot be loaded: the shoe is still generated, without them — and the record does not claim them", async () => {
  const w = await world({ product: { name: "Nike Air", categoryKey: "sneakers", brand: "Nike" }, item: { categoryKey: "sneakers" } });
  w.deps.assets = { ...w.deps.assets, loadExamples: async () => { throw new Error("footwear-example-x.jpg in Storage is not the locked example — refusing to use it"); } };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.deepEqual(gen.layers, { footwearBox: true, footwearPose: true });
  const labels = w.calls.find((c) => c[0] === "image")[3].filter((p) => p.text).map((p) => p.text.split(" — ")[0]);
  assert.ok(!labels.includes("MORE EXAMPLES OF THE SAME COMPOSITION"));
});

// ── THE FOOTWEAR PLATE LOCK (Junid, 5 Oct) ───────────────────────────────────
// Switched OFF since 20 Nov 2026 (the last-good setup has Gemini compose the whole photo); the code is kept and
// these tests run it with the switch turned on.
const shoeWorld = async () => {
  const w = await world({ product: { name: "Nike Air", categoryKey: "sneakers", brand: "Nike" }, item: { categoryKey: "sneakers" } });
  w.deps.generation = { ...require("../newArrivals/studio/config/generation.json"), footwearCorrection: true };
  return w;
};

test("a footwear photo is CORRECTED: the photo shown is the one placed on the fixed plate; Gemini's own is kept beside it; the record says what was done", async () => {
  const w = await shoeWorld();
  const fixedJpeg = await jpeg(300, 400, "#00ff88");
  let asked = null;
  w.deps.correct = async (args) => { asked = args; return { buffer: fixedJpeg, version: "v", how: "against the plate", found: { shoe: { left: 0.2, top: 0.5, right: 0.7, bottom: 0.7 }, box: null }, placed: { shoe: { left: 0.206, top: 0.6, right: 0.772, bottom: 0.72, scale: 1 } }, deviations: null }; };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.ok(Buffer.isBuffer(asked.photoBuf) && asked.plate && asked.spec.shoe, "the correction is given Gemini's photo, the plate and the layout");
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.corrected, true);
  assert.match(gen.uncorrected.url, /-uncorrected\.jpg/);
  assert.equal(gen.note, undefined);
  const main = w.uploads.find((u) => /gen_\d+\.jpg$/.test(u.path)), before = w.uploads.find((u) => /-uncorrected\.jpg$/.test(u.path));
  assert.ok(main && before, w.uploads.map((u) => u.path).join(" "));
  assert.equal(gen.path, main.path);
  // The corrected bytes are what was stored as the photo; Gemini's own went beside it.
  assert.equal(main.bytes, fixedJpeg.length);
  assert.notEqual(before.bytes, fixedJpeg.length);
  const log = (await w.db.ref(`${core.GENLOG}/${out.code}/correction`).once()).val();
  assert.equal(log.applied, true); assert.equal(log.how, "against the plate");
});

test("the shoe cannot be lifted: Gemini's photo is KEPT and the card is told why; a correction that throws costs nothing either", async () => {
  for (const correct of [async () => ({ problem: "no shoe was found standing on the pedestal" }), async () => { throw new Error("boom"); }]) {
    const w = await shoeWorld();
    w.deps.correct = correct;
    const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
    const it = await itemOf(w.db), gen = it.generations[out.genId];
    assert.equal(it.status, "ready");
    assert.equal(gen.corrected, false);
    assert.equal(gen.uncorrected, undefined);
    assert.match(gen.note, /^Not placed on your backdrop — .*\. The photo shown is Gemini's own, so its pedestal and background are not your fixed plate; tap Regenerate to try again\.$/);
    assert.equal(w.uploads.filter((u) => /-uncorrected/.test(u.path)).length, 0);
  }
});

test("clothing is never sent to the footwear correction; with the switch off, footwear is not either", async () => {
  const c = await world();
  c.deps.correct = async () => { throw new Error("called for clothing"); };
  const co = await studio.studioGenerate(c.db, { pid: PID }, "junid", c.deps);
  assert.equal((await itemOf(c.db)).generations[co.genId].corrected, undefined);
  const s = await shoeWorld();
  s.deps.generation = { ...require("../newArrivals/studio/config/generation.json"), footwearCorrection: false };
  s.deps.correct = async () => { throw new Error("called with the switch off"); };
  const so = await studio.studioGenerate(s.db, { pid: PID }, "junid", s.deps);
  assert.equal((await itemOf(s.db)).generations[so.genId].corrected, undefined);
});

test("Gemini was given a box but none is found in its photo: the corrected photo is kept and the card SAYS it has no box", async () => {
  const w = await shoeWorld();
  const lib = await sharp({ create: { width: 300, height: 200, channels: 4, background: "#e85d04" } }).png().toBuffer();
  w.deps.assets = { ...w.deps.assets, libraryBox: async () => ({ buffer: lib, kind: "stand-in" }) };
  w.deps.correct = async () => ({ buffer: await jpeg(300, 400, "#00ff88"), version: "v", how: "against the plate", found: { shoe: {}, box: null }, placed: { shoe: { left: 0.2, top: 0.6, right: 0.77, bottom: 0.72 } } });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.corrected, true);
  assert.match(gen.note, /^The box could not be found on its own in Gemini's photo, so it was not placed — check this photo\./);
  assert.equal((await w.db.ref(`${core.GENLOG}/${out.code}/correction/boxMissing`).once()).val(), true);
});

test("the corrected photo cannot be stored: Gemini's own (already stored) is shown, and it is said — the paid photo is never lost", async () => {
  const w = await shoeWorld();
  w.deps.correct = async () => ({ buffer: await jpeg(300, 400, "#00ff88"), version: "v", how: "against the plate", found: { shoe: {}, box: null }, placed: { shoe: { left: 0.2, top: 0.6, right: 0.77, bottom: 0.72 } } });
  const file = w.deps.bucket.file.bind(w.deps.bucket);
  w.deps.bucket.file = (p) => (/gen_\d+\.jpg$/.test(p) ? { save: async () => { throw new Error("storage down"); } } : file(p));
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const it = await itemOf(w.db), gen = it.generations[out.genId];
  assert.equal(it.status, "ready");
  assert.match(gen.path, /-uncorrected\.jpg$/);
  assert.equal(gen.corrected, false);
  assert.equal(gen.uncorrected, undefined);
  assert.match(gen.note, /^Not placed on your backdrop — the corrected photo could not be stored\./);
});

test("an answer that is not a readable image is never stored or shown as a photo: the tap fails, the item is given back", async () => {
  const w = await shoeWorld();
  const image = w.deps.image;
  w.deps.image = async (...a) => ({ ...(await image(...a)), buffer: Buffer.from("not an image"), mime: "image/png" });
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /No photo/);
  const it = await itemOf(w.db);
  assert.equal(it.generateRequest, undefined);
  assert.equal(Object.keys(it.generations || {}).length, 0);
  assert.notEqual(it.status, "ready");
  assert.equal(w.uploads.filter((u) => /gen_\d+/.test(u.path)).length, 0);
});

// ── THE SECOND ENGINE: OpenAI's gpt-image-1, behind the same interface ───────
test("Full OpenAI on a tap: the SAME prompt and images go to gpt-image-1; the record says which engine made it; nothing else differs", async () => {
  const gemini = await world();
  const a = await studio.studioGenerate(gemini.db, { pid: PID }, "junid", gemini.deps);
  const openai = await world();
  const b = await studio.studioGenerate(openai.db, { pid: PID, provider: "openai" }, "junid", openai.deps);
  const ga = gemini.calls.find((c) => c[0] === "image"), gb = openai.calls.find((c) => c[0] === "image");
  assert.equal(ga[1], "gemini-3-pro-image");
  assert.equal(gb[1], "gpt-image-1");
  // Same prompt, same parts, same image config — only the engine differs.
  // The same prompt and the same images — except the frame: gpt-image-1 makes 2:3 (Gemini 3:4), so the
  // layout diagram is drawn in that frame; everything else is byte for byte the same.
  const texts = (parts) => parts.filter((p) => p.text).map((p) => p.text);
  // Each image with the sentence before it, the layout diagram left out.
  const images = (parts) => parts.map((p, i) => (p.inline_data ? [parts[i - 1]?.text || "", p.inline_data.data] : null)).filter((x) => x && !/^LAYOUT DIAGRAM/.test(x[0]));
  assert.deepEqual(texts(gb[3]), texts(ga[3]));
  assert.ok(images(ga[3]).length >= 2);
  assert.deepEqual(images(gb[3]), images(ga[3]), "plate, reference, product and box are the same bytes");
  assert.equal(gb[2].aspectRatio, "2:3"); assert.equal(ga[2].aspectRatio, "3:4");
  const ia = await itemOf(gemini.db), ib = await itemOf(openai.db);
  assert.equal(ia.generations[a.genId].provider, "gemini");
  assert.equal(ib.generations[b.genId].provider, "openai");
  assert.equal(ib.generations[b.genId].model, "gpt-image-1");
  assert.equal(ib.generations[b.genId].promptVersion, ia.generations[a.genId].promptVersion);
  assert.equal(ib.status, "ready");
  assert.equal(ib.naming.status, "pending", "approval, naming and posting do not care which engine made it");
  assert.equal((await openai.db.ref(`${core.GENLOG}/${b.code}/provider`).once()).val(), "openai");
});

test("the item's own provider is used when the tap names none; with neither, Gemini", async () => {
  const w = await world({ item: { provider: "openai" } });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal((await itemOf(w.db)).generations[out.genId].provider, "openai");
  const d = await world();
  const o2 = await studio.studioGenerate(d.db, { pid: PID }, "junid", d.deps);
  assert.equal((await itemOf(d.db)).generations[o2.genId].provider, "gemini");
  await assert.rejects(studio.studioGenerate(d.db, { pid: PID, provider: "midjourney" }, "junid", d.deps), /Provider is gemini or openai/);
});

test("Split (OpenAI) that cannot be cut out keeps OpenAI's own photo and says so — naming OpenAI, as the Gemini split names Gemini", async () => {
  const w = await world();
  const image = w.deps.image;
  w.deps.image = async (model, parts, cfg, opts) => ({ ...(await image(model, parts, cfg, opts)), buffer: await garmentOnGrey("#DEDEDE"), mime: "image/png" });
  const out = await studio.studioGenerate(w.db, { pid: PID, method: "split", provider: "openai" }, "junid", w.deps);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.method, "split");
  assert.equal(gen.provider, "openai");
  assert.match(gen.note, /^Split could not place this one — .* The photo shown is OpenAI's own, on grey; try Full OpenAI for this item\.$/);
  assert.match(gen.url, /-product\.jpg/);
});

test("OpenAI's errors are said in the same plain way: declined, out of credit, a refused key, too slow", async () => {
  const say = async (err) => {
    const w = await world();
    w.deps.image = async () => { throw err; };
    let msg = null;
    await studio.studioGenerate(w.db, { pid: PID, provider: "openai" }, "junid", w.deps).catch((e) => { msg = e.message; });
    assert.equal((await itemOf(w.db)).generateRequest, undefined, "the item is given back");
    return msg;
  };
  assert.equal(await say(Object.assign(new Error("OpenAI gpt-image-1 400: rejected by the safety system"), { status: 400, refusal: true })), "No photo — OpenAI declined to make this photo.");
  assert.equal(await say(Object.assign(new Error("OpenAI gpt-image-1 429: You exceeded your current quota, please check your plan and billing details"), { status: 429 })), "No photo — the OpenAI credit has run out — top it up on the OpenAI platform, then tap Generate again.");
  assert.equal(await say(Object.assign(new Error("OpenAI gpt-image-1 429: Rate limit reached"), { status: 429 })), "No photo — the photo service is busy — tap Generate again.");
  assert.equal(await say(Object.assign(new Error("OpenAI gpt-image-1 401: Incorrect API key"), { status: 401 })), "No photo — the OpenAI key was refused — it needs replacing in Secret Manager.");
  assert.equal(await say(Object.assign(new Error("OpenAI gpt-image-1 gave no photo within 300s"), { status: 504 })), "No photo — OpenAI took too long and the connection was closed — it may still have been charged; tap Generate to try again.");
});

test("OpenAI gets the SAME garment finish on a hoodie and the SAME box rule + shoe references on a sneaker — and its request puts the real product first", async () => {
  const { toPromptAndImages } = await import("../newArrivals/studio/openai-image.mjs");
  const { footwearBoxLayer, FOOTWEAR_POSE_LAYER } = await import("../newArrivals/studio/prompt.mjs");
  const { GARMENT_FIDELITY } = await import("../lib/style-kit-catalogue.mjs");
  // Clothing: the garment finish, word for word, in the prompt OpenAI is sent.
  const h = await world();
  const ho = await studio.studioGenerate(h.db, { pid: PID, provider: "openai" }, "junid", h.deps);
  const hParts = h.calls.find((c) => c[0] === "image")[3];
  assert.ok(toPromptAndImages(hParts).prompt.includes(GARMENT_FIDELITY));
  assert.deepEqual((await itemOf(h.db)).generations[ho.genId].layers, { garmentFinish: true });
  // Footwear: no box photo of its own → the brand's library box, never an invented one; the reference photo goes too.
  const s = await world({ product: { name: "Nike Air", categoryKey: "sneakers", brand: "Nike" }, item: { categoryKey: "sneakers" } });
  const lib = await sharp({ create: { width: 300, height: 200, channels: 4, background: "#e85d04" } }).png().toBuffer();
  s.deps.assets = { ...s.deps.assets, libraryBox: async (key) => (key === "nike" ? { buffer: lib, kind: "stand-in" } : null), loadReference: async () => ({ buffer: await jpeg(300, 400, "#444"), file: "footwear-reference.png" }) };
  const so = await studio.studioGenerate(s.db, { pid: PID, provider: "openai" }, "junid", s.deps);
  const call = s.calls.find((c) => c[0] === "image");
  assert.equal(call[1], "gpt-image-1");
  const sent = toPromptAndImages(call[3]);
  assert.ok(sent.prompt.includes(footwearBoxLayer("library")));
  assert.ok(sent.prompt.includes(FOOTWEAR_POSE_LAYER));
  assert.ok(sent.prompt.includes("Never invent a box") || sent.prompt.includes("a box's logo is never invented"));
  const order = sent.images.map((i) => i.label.split(" — ")[0]);
  assert.deepEqual(order.slice(0, 2), ["SHOE PHOTO", "BOX PHOTO"], "the real shoe, then its box, are the first images OpenAI sees");
  assert.ok(order.includes("REFERENCE") && order.includes("BACKGROUND PLATE") && order.includes("LAYOUT DIAGRAM"));
  const gen = (await itemOf(s.db)).generations[so.genId];
  assert.equal(gen.provider, "openai");
  assert.equal(gen.layers.footwearBox, true); assert.equal(gen.layers.footwearPose, true);
});

// ── THE PAUSE SWITCH (Junid, 8 Oct) ───────────────────────────────────────────
test("generation is paused: the tap is refused BEFORE any model call, on either engine; the item is untouched; nothing is spent", async () => {
  for (const provider of [undefined, "openai"]) {
    const w = await world();
    await w.db.ref("new_arrivals/pause/generation").set({ paused: true, at: 1, by: "junid" });
    let called = 0;
    w.deps.image = async () => { called += 1; throw new Error("never"); };
    await assert.rejects(studio.studioGenerate(w.db, { pid: PID, provider }, "junid", w.deps), /Paused — New Arrivals generation is switched off on the New Arrivals card\./);
    assert.equal(called, 0);
    const it = await itemOf(w.db);
    assert.equal(it.generateRequest, undefined);
    assert.equal(Object.keys(it.generations || {}).length, 0);
    assert.equal((await w.db.ref(`${core.ROOT}/stats/totalSpentZar`).once()).val(), null);
  }
  // Switched back on: it generates.
  const w = await world();
  await w.db.ref("new_arrivals/pause/generation").set({ paused: false, at: 2, by: "junid" });
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.ok(out.genId);
});

test("paused AFTER the tap was accepted, while the photo was being prepared: the model call itself is refused; the item is given back", async () => {
  const w = await world();
  const fetchBytes = w.deps.fetchBytes;
  // The switch flips while the original photo is being read.
  w.deps.fetchBytes = async (...a) => { await w.db.ref("new_arrivals/pause/generation").set({ paused: true, at: 9, by: "junid" }); return fetchBytes(...a); };
  let called = 0;
  w.deps.image = async () => { called += 1; throw new Error("never"); };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /Paused — New Arrivals generation is switched off/);
  assert.equal(called, 0);
  const it = await itemOf(w.db);
  assert.equal(it.generateRequest, undefined, "the claim is released");
  assert.equal(Object.keys(it.generations || {}).length, 0);
});

// ── NO AUTOMATIC CHECK, NO AUTOMATIC RETRY (Junid, 29 Nov 2026) ────────────
// Junid approves every photo himself. The garment check / drift guard and its retry and cut-out fallback (the
// white card of 28 Nov) are gone: one tap = one image call, and what it made is the photo on the card.
const textsOf = (call) => call[3].filter((p) => p.text).map((p) => p.text);

test("no automatic check or retry: a garment is ONE image call and lands as made, even with a check available", async () => {
  const w = await world();
  let checked = 0, cut = 0;
  w.deps.kit = { driftCheck: async () => { checked++; return { checked: true, drift: true, faults: ["wrinkles"], issues: "creased" }; } };
  w.deps.cutout = async () => { cut++; return null; };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 1);
  assert.equal(checked, 0, "never checked"); assert.equal(cut, 1, "the cut-out is tried once, as the INPUT only");
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.match(decodeURIComponent(gen.url), /\/new_arrivals\/gen_\d+\.jpg/);
  assert.equal(gen.driftFallback, undefined);
});

test("a garment is sent NO layout diagram (it was drawn into the wall); footwear keeps its diagram", async () => {
  const w = await world();
  await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  const t = textsOf(w.calls.find((c) => c[0] === "image"));
  assert.ok(!t.some((x) => x.startsWith("LAYOUT DIAGRAM")));
  assert.ok(t.some((x) => x.startsWith("NO LAYOUT DIAGRAM is sent for a garment")));
  const s = await world({ product: { name: "Nike Air", categoryKey: "sneakers", category: "Footwear" }, item: { categoryKey: "sneakers" } });
  await studio.studioGenerate(s.db, { pid: PID }, "junid", s.deps);
  const ts = textsOf(s.calls.find((c) => c[0] === "image"));
  assert.ok(ts.some((x) => x.startsWith("LAYOUT DIAGRAM")));
  assert.ok(!ts.some((x) => x.startsWith("NO LAYOUT DIAGRAM")));
});



// ── REGENERATE ALWAYS STARTS FROM THE ORIGINAL PHOTO (Junid, 29 Nov 2026) ───
// The source sent to Gemini is the ORIGINAL uploaded photo for every generation and regeneration — never the
// last generation, never an approved AI photo, whichever generator made it.
test("3 regenerations in a row all send the ORIGINAL photo's bytes — even after the product photo moved to AI photos", async () => {
  const crypto = require("node:crypto");
  const { forModel } = await import("../newArrivals/studio/compose.mjs");
  const fb = (path) => `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(path)}?alt=media&token=t`;
  const STAFF = fb(`products/${PID}/photo.jpg`);
  const w = await world({ product: { photoUrl: STAFF }, item: { originalUrl: STAFF } });
  const origBytes = await jpeg(400, 500, "#a52");
  const aiBytes = await jpeg(400, 500, "#25a");
  const fetched = [];
  // The original answers with its own bytes; ANY other photo (a generation, an AI Studio photo) with different ones.
  w.deps.fetchBytes = async (url) => { fetched.push(url); return { buffer: url === STAFF ? origBytes : aiBytes }; };
  // A garment is cut out first (29 Nov 2026): the cut-out must be made from the ORIGINAL's bytes every time.
  const cutFrom = [];
  w.deps.cutout = async (buf) => { cutFrom.push(buf); return null; };
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const want = sha(Buffer.from((await forModel(origBytes)).toString("base64")));
  const sentSource = (call) => {
    const parts = call[3];
    const i = parts.findIndex((p) => p.text && p.text.startsWith("GARMENT PHOTO"));
    return sha(Buffer.from(parts[i + 1].inline_data?.data || parts[i + 1].inlineData?.data || ""));
  };
  const tap = async () => { const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps); return out; };
  await tap(); // the first Generate
  const sources = [];
  for (let k = 1; k <= 3; k++) {
    const item = await itemOf(w.db);
    // What can move between taps: the product photo becomes an AI photo.
    if (k === 2) await w.db.ref(`products/${PID}`).update({ photoUrl: item.generatedUrl, photoUrlOriginal: STAFF }); // New Arrivals approve
    if (k === 3) await w.db.ref(`products/${PID}`).update({ photoUrl: fb(`products/${PID}/photo_proposal_abc.jpg`), photoUrlOriginal: null }); // AI Studio approve, no original kept
    assert.ok(item.generatedUrl, "it has a generated photo — this tap is a Regenerate");
    await tap();
    sources.push(sentSource(w.calls.filter((c) => c[0] === "image").at(-1)));
  }
  assert.equal(sources.length, 3);
  for (const s of sources) assert.equal(s, want, "the original photo's bytes, every time");
  const imgCalls = w.calls.filter((c) => c[0] === "image");
  assert.equal(sentSource(imgCalls[0]), want);
  // Never fetched as a source: a generated photo or the AI Studio photo (the generator reads only the original).
  assert.ok(fetched.every((u) => u === STAFF), `only the original was read: ${fetched.filter((u) => u !== STAFF).join(", ")}`);
  assert.equal(cutFrom.length, 4, "every tap cut out the garment");
  assert.ok(cutFrom.every((b) => b.equals(origBytes)), "always from the original photo's bytes");
});

test("source rule: an AI-made photo from ANY generator is never the original (New Arrivals, Shopify publisher, AI Studio)", () => {
  const sp = require("../newArrivals/sourcePhoto.cjs");
  const fb = (path) => `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(path)}?alt=media&token=t`;
  const STAFF = fb(`products/${PID}/photo.jpg`);
  for (const ai of [`products/${PID}/new_arrivals/gen_1.jpg`, `products/${PID}/shopify/2.jpg`, `products/${PID}/photo_proposal_x.png`]) {
    assert.equal(sp.isAiMadePhoto(fb(ai)), true, ai);
    assert.equal(sp.currentSourceUrl(PID, { photoUrl: fb(ai) }, { originalUrl: STAFF }), STAFF, `${ai} as the photo`);
    assert.equal(sp.currentSourceUrl(PID, { photoUrl: fb(ai), photoUrlOriginal: fb(ai) }, { originalUrl: STAFF }), STAFF, `${ai} as the "original" too`);
    assert.equal(sp.currentSourceUrl(PID, { photoUrl: fb(ai) }, null), null, "no original left → no source (refused), never the AI photo");
  }
  assert.equal(sp.isAiMadePhoto(STAFF), false);
});

// ── THE FIDELITY GATE (Junid, 29 Nov 2026, third brief) ─────────────────────
// Every photo is checked against its source; failed → ONE retry told the reason; failed again → "AI photo
// rejected": nothing is kept and the item shows the app photo. A check that cannot run is never a pass.
function fidelity(answers) {
  const seen = [];
  return { seen, fidelityCheck: async (orig, gen, opts) => { seen.push(opts); const a = answers.shift(); return a === null ? { checked: false, pass: false, reason: "down" } : a === "pass" ? { checked: true, pass: true, failed: [], reason: "" } : { checked: true, pass: false, failed: a, reason: `changed ${a.join("+")}` }; } };
}
const imgCalls = (w) => w.calls.filter((c) => c[0] === "image");
const lastTexts = (w) => imgCalls(w).at(-1)[3].filter((p) => p.text).map((p) => p.text);

test("fidelity gate: a photo that passes lands as made — ONE image call, the verdict on the record", async () => {
  const w = await world();
  const f = fidelity(["pass"]);
  w.deps.kit = { fidelityCheck: f.fidelityCheck };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(imgCalls(w).length, 1);
  assert.deepEqual(f.seen, [{ name: "Grey Fleece Hoodie" }], "the check is told the product's name");
  const item = await itemOf(w.db);
  assert.equal(item.currentGen, out.genId); assert.ok(item.generatedUrl);
  assert.equal(item.generations[out.genId].fidelity.verdict, "pass");
});

test("fidelity gate: failed once → ONE retry told the reason; the retry lands when it passes; both images booked", async () => {
  const w = await world();
  const f = fidelity([["silhouette", "pockets"], "pass"]);
  w.deps.kit = { fidelityCheck: f.fidelityCheck };
  const spends = [];
  const ref = w.db.ref.bind(w.db);
  w.db.ref = (path) => { const r = ref(path); if (path === core.ROOT) { const up = r.update.bind(r); r.update = (v) => { if (v["stats/totalSpentZar"]) spends.push(v["stats/totalSpentZar"][".sv"].increment); return up(v); }; } return r; };
  const out = await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(imgCalls(w).length, 2, "one retry, never more");
  const fix = lastTexts(w).find((t) => t.startsWith("FIX FROM THE LAST ATTEMPT"));
  assert.match(fix, /rejected as a DIFFERENT item \(changed silhouette\+pockets\)/); assert.match(fix, /CUT AND SILHOUETTE/); assert.match(fix, /POCKETS/);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.fidelity.verdict, "pass"); assert.equal(gen.fidelity.retried, true);
  // Booked in ONE total with the kept photo: twice one image's cost (the same usage each call in this world).
  const one = await world(); one.deps.kit = { fidelityCheck: fidelity(["pass"]).fidelityCheck };
  const oneSpends = []; const ref1 = one.db.ref.bind(one.db);
  one.db.ref = (path) => { const r = ref1(path); if (path === core.ROOT) { const up = r.update.bind(r); r.update = (v) => { if (v["stats/totalSpentZar"]) oneSpends.push(v["stats/totalSpentZar"][".sv"].increment); return up(v); }; } return r; };
  await studio.studioGenerate(one.db, { pid: PID }, "junid", one.deps);
  assert.equal(spends.length, 1); assert.ok(Math.abs(spends[0] - 2 * oneSpends[0]) < 1e-6, "the rejected image and the kept one are both counted");
});

test("fidelity gate: failed twice → AI photo rejected: nothing kept, the item falls back to the APP photo", async () => {
  // The item already shows an older AI photo: after the rejection it shows the app photo instead.
  const w = await world({ item: { status: "ready", generatedUrl: "https://firebasestorage.googleapis.com/v0/b/b/o/old.jpg", currentGen: "gOld", generations: { gOld: { url: "https://firebasestorage.googleapis.com/v0/b/b/o/old.jpg", at: 1 } } } });
  const f = fidelity([["silhouette"], ["details"]]);
  w.deps.kit = { fidelityCheck: f.fidelityCheck };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /AI photo rejected — changed details; the app photo is used/);
  assert.equal(imgCalls(w).length, 2, "never a third call");
  const item = await itemOf(w.db);
  assert.equal(item.generatedUrl, undefined, "the AI photo is no longer shown or approvable");
  assert.equal(item.currentGen, undefined);
  assert.deepEqual(Object.keys(item.generations), ["gOld"], "no rejected image is added; history kept");
  assert.equal(item.lastAttempt.aiRejected, true); assert.match(item.lastAttempt.reason, /^AI photo rejected/);
  assert.equal(item.lastAttempt.fidelity.attempts.length, 2);
  assert.equal(item.generateRequest, undefined, "the claim is released");
});

test("fidelity gate: a check that cannot run (twice) is never a pass — rejected at once, no second photo paid for", async () => {
  const w = await world();
  const f = fidelity([null, null]);
  w.deps.kit = { fidelityCheck: f.fidelityCheck };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /AI photo rejected — it could not be checked automatically/);
  assert.equal(imgCalls(w).length, 1); assert.equal(f.seen.length, 2, "the check itself is tried twice");
  assert.equal((await itemOf(w.db)).lastAttempt.aiRejected, true);
});

test("the configured temperature (0.5) reaches Gemini's request body; unset leaves the model default", async () => {
  const { requestBody } = await import("../newArrivals/studio/gemini-stream.mjs");
  assert.equal(requestBody([], { aspectRatio: "3:4" }, { temperature: 0.5 }).generationConfig.temperature, 0.5);
  assert.equal("temperature" in requestBody([], { aspectRatio: "3:4" }).generationConfig, false);
  const w = await world();
  let opts = null;
  const image = w.deps.image;
  w.deps.image = async (m, parts, cfg, o) => { opts = o; return image(m, parts, cfg, o); };
  await studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps);
  assert.equal(opts.temperature, 0.5);
});

test("fidelity gate: a rejected READY item goes back to the New lane, index moved — never 'ready' with no photo", async () => {
  const w = await world({ item: { status: "ready", generatedUrl: "https://firebasestorage.googleapis.com/v0/b/b/o/old.jpg", currentGen: "gOld", generations: { gOld: { url: "https://firebasestorage.googleapis.com/v0/b/b/o/old.jpg", at: 1 } } } });
  w.deps.kit = { fidelityCheck: fidelity([["silhouette"], ["silhouette"]]).fidelityCheck };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), /AI photo rejected/);
  const item = await itemOf(w.db);
  assert.equal(item.status, "new");
  assert.equal((await w.db.ref(`${core.ROOT}/by_status/ready/${PID}`).once()).val(), null);
  assert.ok((await w.db.ref(`${core.ROOT}/by_status/new/${PID}`).once()).val() !== null);
});

test("fidelity gate: the retry failing for another reason (credit, pause, busy) is said as itself — not 'AI photo rejected' — and the first image is still booked", async () => {
  const w = await world();
  w.deps.kit = { fidelityCheck: fidelity([["details"]]).fidelityCheck };
  let n = 0;
  const image = w.deps.image;
  w.deps.image = async (...a) => { n++; if (n === 2) { const e = new Error("credit"); e.status = 402; throw e; } return image(...a); };
  const spends = [];
  const ref = w.db.ref.bind(w.db);
  w.db.ref = (path) => { const r = ref(path); if (path === core.ROOT) { const up = r.update.bind(r); r.update = (v) => { if (v["stats/totalSpentZar"]) spends.push(v["stats/totalSpentZar"][".sv"].increment); return up(v); }; } return r; };
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID }, "junid", w.deps), (e) => { assert.doesNotMatch(e.message, /AI photo rejected/); assert.match(e.message, /credit has run out/); return true; });
  assert.ok(spends.length >= 1 && spends[0] > 0, "the first (rejected) image is booked");
});

test("production wires the fidelity check: studioKitDeps (what kit:true gives both callers) includes fidelityCheck", async () => {
  const { studioKitDeps } = await import("../newArrivals/studio/kit.mjs");
  const d = studioKitDeps({ db: {}, apiKey: "k", fetchBytes: async () => ({}) });
  assert.equal(typeof d.fidelityCheck, "function");
  const src = require("node:fs").readFileSync(require.resolve("../newArrivals/studio.js"), "utf8") + require("node:fs").readFileSync(require.resolve("../blackFriday/generate.js"), "utf8");
  assert.equal((src.match(/kit: true \}, emit\)/g) || []).length, 2, "both production handlers pass kit: true");
});

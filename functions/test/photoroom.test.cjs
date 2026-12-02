// Photoroom's client and its two pipeline stages against a MOCKED endpoint: each call is exactly the documented one
// (endpoint, key header, the ironing model-version header, the form fields), one retry on a 5xx or a network
// failure and none on a 4xx, a plain reason for the card, every call counted; and — through the studio callable —
// a real chain, its cost, its run log, and "not connected" while the key is unset.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const photoroom = require("../lib/photoroom.cjs");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const core = require("../newArrivals/core.cjs");
const { _internals: studio } = require("../newArrivals/studio.js");
const { _internals: cfg } = require("../newArrivals/stagesConfig.js");

const KEY = "sk_pr_test_0123456789abcdef";
const jpeg = (w, h, colour) => sharp({ create: { width: w, height: h, channels: 3, background: colour } }).jpeg().toBuffer();
const png = (w, h, colour, alpha = 1) => sharp({ create: { width: w, height: h, channels: 4, background: { ...colour, alpha } } }).png().toBuffer();
const noWait = { sleep: async () => {}, retryWaitMs: 0 };

/** A mocked Photoroom: answers[i] is the i-th call's answer ({ status, body } | Error | Buffer). Records every request. */
function mock(answers) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const fields = {};
    let file = null;
    for (const [k, v] of init.body.entries()) { if (typeof v === "string") fields[k] = v; else file = { name: v.name, type: v.type, bytes: Buffer.from(await v.arrayBuffer()) }; }
    seen.push({ url: String(url), method: init.method, headers: init.headers, fields, file, signal: init.signal });
    const a = typeof answers === "function" ? await answers(seen.length - 1, fields) : answers[Math.min(seen.length - 1, answers.length - 1)];
    if (a instanceof Error) throw a;
    if (Buffer.isBuffer(a)) return new Response(a, { status: 200, headers: { "content-type": "image/png" } });
    return new Response(typeof a.body === "string" ? a.body : JSON.stringify(a.body ?? {}), { status: a.status, headers: { "content-type": "application/json" } });
  };
  return { fetchImpl, seen };
}

test("the key: unset, blank and placeholder values are 'not connected'; a real key is connected", () => {
  for (const k of [undefined, null, "", "   ", "unset", "NOT_SET", "not-set", "placeholder", "changeme", "todo", "xxxxxxxxxxxxxxxxxxxx", "short", "has a space in it 12345"]) assert.equal(photoroom.isConnected(k), false, String(k));
  assert.equal(photoroom.isConnected(KEY), true);
  assert.equal(photoroom.isConnected(`  ${KEY}\n`), true);
  assert.equal(photoroom.isConnected("sandbox_sk_pr_0123456789abcdef"), true);
});

test("AI Ironing is the documented call: v2/edit, the key header, the model-version header, the background kept", async () => {
  const out = await png(900, 1200, { r: 10, g: 200, b: 10 });
  const m = mock([out]);
  const counter = { calls: 0, ok: 0 };
  const src = await jpeg(900, 1200, "#a52");
  const r = await photoroom.ironing({ apiKey: KEY, buffer: src, counter, fetchImpl: m.fetchImpl });
  assert.equal(m.seen.length, 1);
  const q = m.seen[0];
  assert.equal(q.url, "https://image-api.photoroom.com/v2/edit");
  assert.equal(q.method, "POST");
  assert.equal(q.headers["x-api-key"], KEY);
  assert.equal(q.headers["pr-ironing-model-version"], "v2");
  assert.deepEqual(q.fields, { "ironing.mode": "ai.auto", removeBackground: "false", referenceBox: "originalImage" });
  assert.ok(q.file && q.file.bytes.equals(src), "the photo itself is uploaded as imageFile");
  assert.ok(q.signal, "the call has a timeout");
  assert.ok(r.buffer.equals(out));
  assert.deepEqual(counter, { calls: 1, ok: 1 });
});

test("Ghost Mannequin is its own documented call: ai.auto, the closest documented shape, no ironing header or field", async () => {
  const m = mock([await png(768, 1024, { r: 0, g: 0, b: 200 })]);
  await photoroom.ghostMannequin({ apiKey: KEY, buffer: await jpeg(900, 1200, "#a52"), width: 900, height: 1200, fetchImpl: m.fetchImpl });
  const q = m.seen[0];
  assert.equal(q.url, "https://image-api.photoroom.com/v2/edit");
  assert.deepEqual(q.fields, { "ghostMannequin.mode": "ai.auto", "ghostMannequin.size": "PORTRAIT_HD_4_3" });
  assert.equal("pr-ironing-model-version" in q.headers, false);
  // The documented sizes, by shape.
  assert.equal(photoroom.ghostSizeFor(1000, 1000), "SQUARE_HD");
  assert.equal(photoroom.ghostSizeFor(1536, 2048), "PORTRAIT_HD_4_3");
  assert.equal(photoroom.ghostSizeFor(1000, 1500), "PORTRAIT_HD_3_2");
  assert.equal(photoroom.ghostSizeFor(1080, 1920), "PORTRAIT_HD_16_9");
  assert.equal(photoroom.ghostSizeFor(2048, 1536), "LANDSCAPE_HD_4_3");
  assert.equal(photoroom.ghostSizeFor(1920, 1080), "LANDSCAPE_HD_16_9");
  assert.equal(photoroom.ghostSizeFor(null, 0), "SQUARE_HD");
});

test("a 5xx is tried once more and then succeeds: two calls counted, one photo", async () => {
  const out = await png(10, 10, { r: 1, g: 2, b: 3 });
  const m = mock([{ status: 503, body: { error: { message: "overloaded" } } }, out]);
  const counter = { calls: 0, ok: 0 };
  const r = await photoroom.ironing({ apiKey: KEY, buffer: await jpeg(10, 10, "#fff"), counter, fetchImpl: m.fetchImpl, ...noWait });
  assert.equal(r.attempts, 2);
  assert.deepEqual(counter, { calls: 2, ok: 1 });
  assert.ok(m.seen[1].file.bytes.length > 0, "the retry sends the photo again");
});

test("two 5xx answers: ONE retry only, then a plain reason", async () => {
  const m = mock([{ status: 500, body: { error: { message: "boom" } } }]);
  const counter = { calls: 0, ok: 0 };
  await assert.rejects(photoroom.ghostMannequin({ apiKey: KEY, buffer: await jpeg(10, 10, "#fff"), counter, fetchImpl: m.fetchImpl, ...noWait }),
    (e) => e.photoroom === true && e.status === 500 && /fault \(500\) twice/.test(e.plain));
  assert.equal(m.seen.length, 2);
  assert.deepEqual(counter, { calls: 2, ok: 0 });
});

test("a 4xx is never retried: no credit, a refused key, a bad photo each say so plainly", async () => {
  for (const [status, body, plain] of [
    [402, { error: { detail: "payment required" } }, /credit has run out/],
    [403, { error: { message: "forbidden" } }, /refused the key/],
    [401, {}, /refused the key/],
    [429, {}, /busy/],
    [400, { error: { message: "image too small" } }, /could not use this photo \(image too small\)/],
  ]) {
    const m = mock([{ status, body }]);
    await assert.rejects(photoroom.ironing({ apiKey: KEY, buffer: await jpeg(10, 10, "#fff"), fetchImpl: m.fetchImpl, ...noWait }), (e) => e.status === status && plain.test(e.plain));
    assert.equal(m.seen.length, 1, `${status} is not retried`);
  }
});

test("the network failing, or the timeout, is tried once more; twice is a plain reason", async () => {
  const out = await png(10, 10, { r: 1, g: 2, b: 3 });
  const once = mock([new TypeError("fetch failed"), out]);
  assert.equal((await photoroom.ironing({ apiKey: KEY, buffer: await jpeg(10, 10, "#fff"), fetchImpl: once.fetchImpl, ...noWait })).attempts, 2);
  const down = mock([new TypeError("fetch failed")]);
  await assert.rejects(photoroom.ironing({ apiKey: KEY, buffer: await jpeg(10, 10, "#fff"), fetchImpl: down.fetchImpl, ...noWait }), (e) => e.network === true && /could not be reached, twice/.test(e.plain));
  assert.equal(down.seen.length, 2);
  // A real timeout: the endpoint never answers within the limit.
  let n = 0;
  const hang = (url, init) => { n++; return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))); };
  // (AbortSignal.timeout's timer does not hold the process open by itself; a server always has other work pending.)
  const alive = setInterval(() => {}, 10);
  try {
    await assert.rejects(photoroom.ironing({ apiKey: KEY, buffer: await jpeg(10, 10, "#fff"), fetchImpl: hang, timeoutMs: 30, ...noWait }), (e) => e.network === true && /did not answer within/.test(e.plain));
  } finally { clearInterval(alive); }
  assert.equal(n, 2);
});

test("with no usable key nothing is sent at all", async () => {
  const m = mock([await png(10, 10, { r: 1, g: 2, b: 3 })]);
  await assert.rejects(photoroom.ironing({ apiKey: "unset", buffer: await jpeg(10, 10, "#fff"), fetchImpl: m.fetchImpl }), /not connected/);
  assert.equal(m.seen.length, 0);
});

// ── through the studio callable ──────────────────────────────────────────────
const NOW = 1_791_100_000_000;
const PID = "p1791099990000";
const ORIG = "https://x/orig.jpg";
async function world({ key = KEY, answers }) {
  const db = makeFakeDb({
    products: { [PID]: { name: "Grey Fleece Hoodie", categoryKey: "hoodies", photoUrl: ORIG, stockPrice: 300 } },
    new_arrivals: { genSeq: 80, items: { [PID]: { pid: PID, status: "new", enqueuedAt: 5, statusAt: 5, name: "Grey Fleece Hoodie", categoryKey: "hoodies", originalUrl: ORIG } }, by_status: { new: { [PID]: 5 } } },
  });
  const stored = new Map();
  const plate = { buffer: await jpeg(543, 724, "#888"), width: 543, height: 724, file: "fence-single.png" };
  let clock = NOW, images = 0;
  const m = mock(answers);
  const deps = {
    now: () => (clock += 1000),
    bucket: { name: "b", file: (p) => ({ save: async (buf) => { stored.set(p, buf); } }) },
    fetchBytes: async (url) => { if (url !== ORIG) throw new Error(`unexpected fetch ${url}`); return { buffer: await jpeg(400, 500, "#a52") }; },
    cutout: async () => null, outline: null,
    assets: { loadPlate: async () => plate, loadReference: async () => null, libraryBox: async () => null },
    fx: async () => ({ rate: 17.5, day: "2026-12-02", source: "test" }),
    image: async (model, parts, imageConfig) => { images++; return { buffer: await jpeg(1536, 2048, "#777"), mime: "image/jpeg", text: "", thoughts: "", thoughtImages: 0, drafts: [], request: { imageConfig }, usage: { promptTokenCount: 9000, candidatesTokenCount: 1200, thoughtsTokenCount: 300, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1120 }] }, requestMs: 42_000, thoughtsUnsupported: null }; },
    photoroomKey: key, photoroomNet: { fetchImpl: m.fetchImpl, ...noWait },
  };
  return { db, deps, stored, seen: m.seen, images: () => images };
}
const itemOf = async (db) => (await db.ref(`${core.ITEMS}/${PID}`).once()).val();
const pipe = (order, off = []) => ({ v: 1, stages: order.map((stage) => ({ stage, enabled: !off.includes(stage), options: {} })) });
const logOf = async (db) => Object.values((await db.ref("new_arrivals/stageRuns").once()).val() || {}).flatMap((d) => Object.entries(d));

test("Gemini → Ironing → Ghost with the real stages: two separate Photoroom calls, each fed the photo before, the run costed and logged", async () => {
  const ironed = await png(1536, 2048, { r: 0, g: 170, b: 0 });
  const ghost = await png(768, 1024, { r: 0, g: 0, b: 204 }, 0); // a cut-out: fully transparent here
  const w = await world({ answers: (i, fields) => (fields["ironing.mode"] ? ironed : ghost) });
  const out = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"]) }, "junid", w.deps);
  assert.equal(out.ok, true);
  assert.equal(w.images(), 1);
  // Ironing and ghost mannequin are SEPARATE calls, in order.
  assert.equal(w.seen.length, 2);
  assert.equal(w.seen[0].fields["ironing.mode"], "ai.auto");
  assert.equal(w.seen[0].fields.removeBackground, "false");
  assert.equal("ghostMannequin.mode" in w.seen[0].fields, false);
  assert.equal(w.seen[1].fields["ghostMannequin.mode"], "ai.auto");
  assert.equal(w.seen[1].fields["ghostMannequin.size"], "PORTRAIT_HD_4_3");
  assert.equal("ironing.mode" in w.seen[1].fields, false);
  // Ironing was sent Gemini's photo (grey, full size); ghost was sent the ironed one (green).
  const mean = async (b) => (await sharp(b).stats()).channels.slice(0, 3).map((c) => Math.round(c.mean));
  assert.deepEqual((await sharp(w.seen[0].file.bytes).metadata()).format, "jpeg");
  assert.ok((await mean(w.seen[0].file.bytes)).every((v) => Math.abs(v - 119) <= 6));
  assert.ok(Math.abs((await mean(w.seen[1].file.bytes))[1] - 170) <= 6);
  const item = await itemOf(w.db);
  const gen = item.generations[out.genId];
  assert.deepEqual(gen.stages.map((s) => [s.stage, s.ok]), [["gemini", true], ["ironing", true], ["ghost", true]]);
  assert.equal(gen.photoroomCalls, 2);
  // Each kept photo is a JPEG; the transparent ghost cut-out was laid on white.
  for (const s of gen.stages) assert.equal((await sharp(w.stored.get(s.path)).metadata()).format, "jpeg");
  assert.deepEqual(await mean(w.stored.get(gen.stages[2].path)), [255, 255, 255]);
  assert.equal(gen.url, gen.stages[2].url);
  // Cost: Gemini's R2.75 + 2 × $0.10 at 17.5 = R3.50 → R6.25, marked as an estimate.
  assert.equal(gen.costZar, 6.25);
  assert.equal(gen.costEstimated, true);
  assert.equal(out.costZar, 6.25);
  // The run log: one row, keyed by day then run.
  const rows = await logOf(w.db);
  assert.equal(rows.length, 1);
  const [id, row] = rows[0];
  assert.equal(id, `${PID}_${out.genId}`);
  assert.match(Object.keys((await w.db.ref("new_arrivals/stageRuns").once()).val())[0], /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(row.ok, true);
  assert.deepEqual(row.order, ["gemini", "ironing", "ghost"]);
  assert.equal(row.summary, "Gemini → Ironing → Ghost");
  assert.deepEqual(row.stages.map((s) => [s.stage, s.ok, s.ms > 0]), [["gemini", true, true], ["ironing", true, true], ["ghost", true, true]]);
  assert.equal(row.photoroomCalls, 2);
  assert.equal(row.photoroomMade, 2);
  assert.equal(row.photoroomEstUsd, 0.2);
  assert.equal(row.by, "junid");
});

test("the key not set: a chain with Photoroom is refused before anything is claimed or called; Gemini alone still generates", async () => {
  for (const key of ["", "unset", null]) {
    const w = await world({ key, answers: [await png(10, 10, { r: 1, g: 2, b: 3 })] });
    await assert.rejects(studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["ironing", "gemini", "ghost"], ["ghost"]) }, "junid", w.deps), /Photoroom is not connected/);
    assert.equal(w.seen.length, 0);
    assert.equal(w.images(), 0);
    const item = await itemOf(w.db);
    assert.equal(item.generateRequest, undefined);
    assert.equal(item.lastAttempt, undefined);
    // Gemini alone, with the same missing key: exactly as it was.
    const out = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"], ["ironing", "ghost"]) }, "junid", w.deps);
    assert.equal(out.ok, true);
    assert.equal(w.seen.length, 0);
    assert.equal((await itemOf(w.db)).generations[out.genId].costZar, 2.75);
  }
});

test("ghost mannequin failing after Gemini and ironing: said in plain words, the two photos kept to view, nothing lands, the run logged as failed", async () => {
  const ironed = await png(1536, 2048, { r: 0, g: 170, b: 0 });
  const w = await world({ answers: (i, fields) => (fields["ironing.mode"] ? ironed : { status: 500, body: { error: { message: "boom" } } }) });
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"]) }, "junid", w.deps),
    /No photo — Ghost mannequin failed: Photoroom had a fault \(500\) twice — tap Generate again\./);
  assert.equal(w.seen.length, 3, "ironing once, ghost twice (one retry)");
  const item = await itemOf(w.db);
  assert.equal(item.generations, undefined);
  assert.equal(item.generatedUrl, undefined);
  assert.equal(item.status, "new");
  assert.deepEqual(item.lastAttempt.stages.map((s) => [s.stage, s.ok, !!s.url]), [["gemini", true, true], ["ironing", true, true], ["ghost", false, false]]);
  const [[, row]] = await logOf(w.db);
  assert.equal(row.ok, false);
  assert.equal(row.failedStage, "ghost");
  assert.equal(row.photoroomCalls, 3);
  assert.equal(row.photoroomMade, 1);
  assert.match(row.stages[2].error, /fault \(500\) twice/);
});

test("Photoroom only (Ironing alone): no Gemini call, the cost is Photoroom's estimate", async () => {
  const w = await world({ answers: [await png(400, 500, { r: 0, g: 170, b: 0 })] });
  const out = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"], ["gemini", "ghost"]) }, "junid", w.deps);
  assert.equal(w.images(), 0);
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.equal(gen.provider, "photoroom");
  assert.equal(gen.costZar, 1.75);
  assert.equal(gen.costEstimated, true);
  assert.equal(gen.photoroomCalls, 1);
});

// ── what the sheet reads and keeps ───────────────────────────────────────────
test("the sheet's config: 'connected' follows the key; a person's last toggles and order are kept and read back; a default is one value", async () => {
  const db = makeFakeDb({});
  const first = await cfg.stagesConfig(db, { action: "get" }, "uidA", { photoroomKey: "unset" });
  assert.equal(first.connected, false);
  assert.equal(first.source, "builtin");
  assert.deepEqual(first.config.stages.map((s) => [s.stage, s.enabled]), [["gemini", true], ["ironing", false], ["ghost", false]]);
  assert.equal((await cfg.stagesConfig(db, {}, "uidA", { photoroomKey: KEY })).connected, true);
  const mine = { v: 1, stages: [{ stage: "ironing", enabled: true }, { stage: "gemini", enabled: true, options: { style: "concrete" } }, { stage: "ghost", enabled: false }, { stage: "junk", enabled: true }] };
  const set = await cfg.stagesConfig(db, { action: "set", config: mine }, "uidA", { photoroomKey: KEY, now: () => 123 });
  assert.equal(set.ok, true);
  assert.deepEqual(set.config.stages.map((s) => s.stage), ["ironing", "gemini", "ghost"]);
  const back = await cfg.stagesConfig(db, { action: "get" }, "uidA", { photoroomKey: KEY });
  assert.equal(back.source, "last");
  assert.deepEqual(back.config, set.config);
  assert.equal((await db.ref("new_arrivals/stagePrefs/uidA/at").once()).val(), 123);
  // Per person: someone else starts from the default — ONE stored value when there is one.
  assert.equal((await cfg.stagesConfig(db, { action: "get" }, "uidB", { photoroomKey: KEY })).source, "builtin");
  await db.ref("new_arrivals/stageConfig/default").set({ v: 1, stages: [{ stage: "ghost", enabled: true }, { stage: "gemini", enabled: true }] });
  const other = await cfg.stagesConfig(db, { action: "get" }, "uidB", { photoroomKey: KEY });
  assert.equal(other.source, "default");
  assert.deepEqual(other.config.stages.map((s) => [s.stage, s.enabled]), [["ghost", true], ["gemini", true], ["ironing", false]]);
  await assert.rejects(cfg.stagesConfig(db, { action: "set" }, "uidA", {}), /No stage settings/);
  await assert.rejects(cfg.stagesConfig(db, { action: "get" }, "", {}), /Sign in/);
  await assert.rejects(cfg.stagesConfig(db, { action: "wipe" }, "uidA", {}), /get or set/);
});

test("a chain shares one time limit: a Photoroom stage fits its two attempts in what is left, and is not started with none", async () => {
  const { photoroomRunners, STAGE_MIN_MS } = await import("../newArrivals/studio/photoroom-stages.mjs");
  const src = await jpeg(300, 400, "#a52");
  const ctx = { inputBuffer: async () => src, store: async (i, stage) => ({ url: `https://x/${stage}.jpg`, path: `${stage}.jpg` }) };
  const timeouts = [];
  const net = (left) => ({ msLeft: () => left, ...noWait, fetchImpl: async (url, init) => { timeouts.push(init.signal); return new Response(await png(30, 40, { r: 1, g: 2, b: 3 }), { status: 200 }); } });
  // Plenty of time: the stage runs.
  const ok = await photoroomRunners({ apiKey: KEY, ...net(400_000) })(ctx).ironing({ input: null, index: 0 });
  assert.equal(ok.url, "https://x/ironing.jpg");
  // None left: it is not started, and says why.
  const sent = timeouts.length;
  await assert.rejects(photoroomRunners({ apiKey: KEY, ...net(STAGE_MIN_MS - 1) })(ctx).ghost({ input: null, index: 1 }), (e) => /took too long/.test(e.plain));
  assert.equal(timeouts.length, sent, "nothing was sent");
  // No key: no runners at all.
  assert.equal(photoroomRunners({ apiKey: "unset" }), null);
});

test("a placeholder anywhere in the value is not a key (review, PR #1056)", () => {
  for (const k of ["photoroom-placeholder", "PLACEHOLDER_NOT_SET_YET", "key-not-set-000000000", "changeme-changeme-123"]) assert.equal(photoroom.isConnected(k), false, k);
});

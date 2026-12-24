// The stage pipeline through the photo studio callable (fake RTDB, fake Gemini, FAKE Photoroom stages):
// Gemini alone is today's Generate; a chain feeds each stage the photo before it, keeps every stage's photo and lands
// only the last; a stage that fails gives the item back with what was made, and nothing becomes the item's photo.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const core = require("../newArrivals/core.cjs");
const { _internals: studio } = require("../newArrivals/studio.js");

const NOW = 1_791_100_000_000;
const PID = "p1791099990000";
const ORIG = "https://x/orig.jpg";
const jpeg = (w, h, colour) => sharp({ create: { width: w, height: h, channels: 3, background: colour } }).jpeg().toBuffer();
const meanOf = async (buf) => { const s = await sharp(buf).stats(); return s.channels.slice(0, 3).map((c) => Math.round(c.mean)); };
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 6);
const ORIG_RGB = [170, 85, 34], IRONED_RGB = [0, 170, 0], GHOST_RGB = [0, 0, 204], GEMINI_RGB = [119, 119, 119];

async function world({ failing = null } = {}) {
  const db = makeFakeDb({
    products: { [PID]: { name: "Grey Fleece Hoodie", categoryKey: "hoodies", photoUrl: ORIG, stockPrice: 300 } },
    new_arrivals: {
      genSeq: 80,
      items: { [PID]: { pid: PID, status: "new", enqueuedAt: 5, statusAt: 5, name: "Grey Fleece Hoodie", categoryKey: "hoodies", originalUrl: ORIG } },
      by_status: { new: { [PID]: 5 } },
    },
  });
  const uploads = [], saved = [], calls = [], stageInputs = [];
  const stored = new Map();
  const plate = { buffer: await jpeg(543, 724, "#888"), width: 543, height: 724, file: "fence-single.png" };
  let clock = NOW;
  // A FAKE Photoroom stage: it records the photo it was given and returns a flat colour of its own.
  const fakeStage = (stage, colour) => (ctx) => async ({ input, index }) => {
    const inBuf = await ctx.inputBuffer(input);
    stageInputs.push([stage, await meanOf(inBuf)]);
    if (failing === stage) { const e = new Error(`${stage} upstream said no`); e.plain = "the service refused the photo"; throw e; }
    const out = await jpeg(800, 1000, colour);
    const up = await ctx.store(index, stage, out);
    return { buffer: out, url: up.url, path: up.path };
  };
  const deps = {
    now: () => (clock += 1000),
    bucket: { name: "b", file: (p) => ({ save: async (buf, opts) => { (p.endsWith(".json") ? saved : uploads).push({ path: p, bytes: buf.length, opts }); stored.set(p, buf); } }) },
    fetchBytes: async (url) => { calls.push(["fetch", url]); if (url !== ORIG) throw new Error(`unexpected fetch ${url}`); return { buffer: await jpeg(400, 500, "#a52") }; },
    cutout: async () => null,
    outline: null,
    assets: { loadPlate: async () => plate, loadReference: async () => null, libraryBox: async () => null },
    fx: async () => ({ rate: 17.5, day: "2026-12-02", source: "test" }),
    image: async (model, parts, imageConfig) => {
      // The photo Gemini was SENT as the garment photo.
      const img = parts[parts.findIndex((p) => typeof p.text === "string" && /^GARMENT PHOTO/.test(p.text)) + 1];
      calls.push(["image", model, imageConfig, await meanOf(Buffer.from(img.inline_data.data, "base64"))]);
      if (failing === "gemini") { const e = new Error("503 overloaded"); e.status = 503; throw e; }
      return {
        buffer: await jpeg(1536, 2048, "#777"), mime: "image/jpeg", text: "", thoughts: "", thoughtImages: 0, drafts: [],
        request: { imageConfig }, usage: { promptTokenCount: 9000, candidatesTokenCount: 1200, thoughtsTokenCount: 300, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1120 }] },
        requestMs: 42_000, thoughtsUnsupported: null,
      };
    },
    stageRunners: (ctx) => ({ ironing: fakeStage("ironing", "#00aa00")(ctx), ghost: fakeStage("ghost", "#0000cc")(ctx) }),
  };
  return { db, deps, uploads, saved, calls, stageInputs, stored };
}
const itemOf = async (db) => (await db.ref(`${core.ITEMS}/${PID}`).once()).val();
const pipe = (order, off = [], style = "marathon", mode = "live") => ({ v: 1, mode, stages: order.map((stage) => ({ stage, enabled: !off.includes(stage), options: stage === "gemini" ? { style } : {} })) });
const sentToGemini = (w) => w.calls.filter((c) => c[0] === "image").map((c) => c[3]);

test("Gemini alone (a pipeline sent) is today's Generate: same single call, same record, no stage files", async () => {
  const plain = await world();
  const a = await studio.studioGenerate(plain.db, { pid: PID }, "junid", plain.deps);
  const w = await world();
  const b = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"], ["ironing", "ghost"]) }, "junid", w.deps);
  // (Each upload's download token is random: it is not part of the comparison.)
  const same = (x) => JSON.parse(JSON.stringify(x).replace(/token=[0-9a-f-]{36}/g, "token=T"));
  assert.deepEqual(same(b), same(a));
  assert.deepEqual(same(await itemOf(w.db)), same(await itemOf(plain.db)));
  assert.deepEqual(w.uploads.map((u) => u.path), plain.uploads.map((u) => u.path));
  assert.deepEqual(w.calls.map((c) => c.slice(0, 3)), plain.calls.map((c) => c.slice(0, 3)));
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 1);
  assert.equal(w.stageInputs.length, 0);
  const gen = (await itemOf(w.db)).generations[b.genId];
  assert.equal("stages" in gen, false);
  assert.equal(gen.provider, "gemini");
});

test("Ironing → Gemini: Gemini works from the ironed photo; both photos are kept; the last one lands", async () => {
  const w = await world();
  const events = [];
  const out = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["ironing", "gemini", "ghost"], ["ghost"]) }, "junid", w.deps, (ev) => events.push(ev));
  assert.equal(out.ok, true);
  assert.ok(near(w.stageInputs[0][1], ORIG_RGB), "ironing was given the product's own photo");
  assert.ok(near(sentToGemini(w)[0], IRONED_RGB), "Gemini was given the ironed photo, not the original");
  const item = await itemOf(w.db);
  const gen = item.generations[out.genId];
  assert.deepEqual(gen.stages.map((s) => s.stage), ["ironing", "gemini"]);
  assert.ok(gen.stages.every((s) => s.ok && s.url && s.ms >= 0));
  assert.equal(gen.pipeline, "Ironing → Gemini");
  assert.match(gen.stages[0].path, new RegExp(`${out.genId}-s1-ironing\\.jpg$`));
  // The generation's photo — what Approve applies — is the LAST stage's.
  assert.equal(gen.url, gen.stages[1].url);
  assert.equal(item.generatedUrl, gen.url);
  assert.equal(item.status, "ready");
  // The card was told each stage as it started and finished.
  assert.ok(events.some((e) => e.type === "status" && /Stage 1 of 2 — Photoroom Ironing/.test(e.text)));
  assert.deepEqual(events.filter((e) => e.type === "stage").map((e) => e.stage), ["ironing", "gemini"]);
});

test("Gemini → Ironing → Ghost: each stage is fed the one before; three photos kept; ghost's is the photo", async () => {
  const w = await world();
  const out = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"]) }, "junid", w.deps);
  assert.ok(near(sentToGemini(w)[0], ORIG_RGB));
  assert.deepEqual(w.stageInputs.map((s) => s[0]), ["ironing", "ghost"]);
  assert.ok(near(w.stageInputs[0][1], GEMINI_RGB), "ironing was given Gemini's photo");
  assert.ok(near(w.stageInputs[1][1], IRONED_RGB), "ghost was given the ironed photo");
  const gen = (await itemOf(w.db)).generations[out.genId];
  assert.deepEqual(gen.stages.map((s) => s.stage), ["gemini", "ironing", "ghost"]);
  assert.equal(gen.url, gen.stages[2].url);
  assert.ok(near(await meanOf(w.stored.get(gen.stages[2].path)), GHOST_RGB));
  assert.equal(new Set(gen.stages.map((s) => s.url)).size, 3);
  assert.equal(gen.provider, "gemini");
});

test("every order of the three runs in that order", async () => {
  for (const order of [["ghost", "gemini", "ironing"], ["ironing", "ghost", "gemini"], ["ghost", "ironing", "gemini"], ["gemini", "ghost", "ironing"]]) {
    const w = await world();
    const out = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(order) }, "junid", w.deps);
    const gen = (await itemOf(w.db)).generations[out.genId];
    assert.deepEqual(gen.stages.map((s) => s.stage), order);
    assert.equal(gen.url, gen.stages[2].url);
  }
});

test("Photoroom only (Gemini off): no Gemini call, no Gemini cost, the photo still lands", async () => {
  const w = await world();
  const out = await studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"], ["gemini", "ghost"]) }, "junid", w.deps);
  assert.equal(w.calls.filter((c) => c[0] === "image").length, 0);
  const item = await itemOf(w.db);
  const gen = item.generations[out.genId];
  assert.equal(gen.provider, "photoroom");
  assert.deepEqual(gen.stages.map((s) => s.stage), ["ironing"]);
  assert.equal(gen.costZar, 0);
  assert.equal(item.status, "ready");
});

test("a mid-chain failure: named in plain words, the item is given back, the earlier photo stays viewable, nothing lands", async () => {
  const w = await world({ failing: "ghost" });
  const before = await itemOf(w.db);
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ghost", "ironing"]) }, "junid", w.deps),
    /No photo — Ghost mannequin failed: the service refused the photo\./);
  const item = await itemOf(w.db);
  // Never the item's photo: no generation, no current photo, still on New, the claim released.
  assert.equal(item.generations, undefined);
  assert.equal(item.currentGen, undefined);
  assert.equal(item.generatedUrl, undefined);
  assert.equal(item.status, before.status);
  assert.equal(item.generateRequest, undefined);
  assert.equal(item.lastAttempt.failed, true);
  assert.match(item.lastAttempt.reason, /^Ghost mannequin failed/);
  // What was made before the failure is kept to look at; ironing (after ghost) never ran.
  assert.deepEqual(item.lastAttempt.stages.map((s) => [s.stage, s.ok]), [["gemini", true], ["ghost", false]]);
  assert.ok(item.lastAttempt.stages[0].url);
  assert.deepEqual(w.stageInputs.map((s) => s[0]), ["ghost"]);
  // Gemini's photo was made and paid for: it is counted in the spend.
  assert.deepEqual((await w.db.ref("new_arrivals/stats/totalSpentZar").once()).val(), { ".sv": { increment: 2.75 } });
});

test("Gemini failing inside a chain keeps its own plain sentence, as that stage's failure", async () => {
  const w = await world({ failing: "gemini" });
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["ironing", "gemini", "ghost"]) }, "junid", w.deps),
    /No photo — Gemini failed: the photo service is busy — tap Generate again\./);
  const item = await itemOf(w.db);
  assert.deepEqual(item.lastAttempt.stages.map((s) => [s.stage, s.ok]), [["ironing", true], ["gemini", false]]);
  assert.equal(item.generations, undefined);
});

test("no stage switched on is refused before anything is claimed; a Photoroom stage with no key is refused in plain words", async () => {
  const w = await world();
  await assert.rejects(studio.studioGenerate(w.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"], ["gemini", "ironing", "ghost"]) }, "junid", w.deps), /no stage is switched on/);
  assert.equal((await itemOf(w.db)).generateRequest, undefined);
  const noKey = await world();
  delete noKey.deps.stageRunners;
  await assert.rejects(studio.studioGenerate(noKey.db, { pid: PID, pipeline: pipe(["gemini", "ironing", "ghost"], ["ghost"]) }, "junid", noKey.deps), /Photoroom Live is not connected/);
  const item = await itemOf(noKey.db);
  assert.equal(item.generateRequest, undefined);
  assert.equal(noKey.calls.filter((c) => c[0] === "image").length, 0, "Gemini is not called for a chain that cannot finish");
});

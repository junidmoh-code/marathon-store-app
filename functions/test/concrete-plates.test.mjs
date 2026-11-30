// Concrete fixed plates (Junid, 30 Nov 2026): the background is never generated — Gemini steams the garment onto
// white with the live steam prompt, code hangs it on the approved plate, scaled uniformly, with a soft shadow.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import sharp from "sharp";
import * as c from "../newArrivals/studio/concrete.mjs";
import * as studio from "../newArrivals/studio/studio.mjs";
import { GARMENT_STEAM } from "../lib/style-kit-catalogue.mjs";

const require = createRequire(import.meta.url);
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

// A textured "Concrete" plate (so a moved or regenerated background would show), W×H.
async function texturedPlate(W = 600, H = 800) {
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 3, v = 110 + ((x * 7 + y * 13) % 40);
    raw[o] = v; raw[o + 1] = v - 5; raw[o + 2] = v - 10;
  }
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}
// Gemini's answer: solid garment rectangles on white. rects: [{ left, top, width, height, rgb }]
async function onWhite(W, H, rects) {
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/>${rects.map((r) => `<rect x="${r.left}" y="${r.top}" width="${r.width}" height="${r.height}" fill="rgb(${r.rgb.join(",")})"/>`).join("")}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
const STAFF = "https://firebasestorage.googleapis.com/v0/b/x/o/staff.jpg?alt=media";

async function setup({ which = "single", geminiRects, plateSpec = null, cutout = undefined }) {
  const plateBuf = await texturedPlate();
  const plate = { buffer: plateBuf, width: 600, height: 800, spec: plateSpec || c.defaultSpec(which), version: "v1" };
  const gw = which === "set" ? 1200 : 900, gh = which === "set" ? 900 : 1200;
  const gemini = await onWhite(gw, gh, geminiRects);
  const staff = await sharp({ create: { width: 480, height: 640, channels: 3, background: { r: 40, g: 120, b: 40 } } }).jpeg().toBuffer();
  const uploads = {}, calls = [];
  const deps = {
    fetchBytes: async () => ({ buffer: staff }),
    ...(cutout !== undefined ? { cutout } : {}),
    image: async (model, parts, imageConfig) => { calls.push({ model, parts, imageConfig }); return { buffer: gemini, mime: "image/png", usage: { x: 1 } }; },
    upload: async (p, b) => { uploads[p] = b; return { path: p, url: `u:${p}` }; },
    now: () => 7, generation: { imageModel: "gemini-3-pro-image", imageSize: "4K" },
    loadConcretePlate: async (w) => (w === which ? plate : null),
  };
  return { plateBuf, plate, deps, uploads, calls };
}
const product = (categoryKey) => ({ categoryKey, name: "Test item", photoUrl: STAFF });

test("the prompt is the live steam prompt word for word, then white — no hanger, no background", () => {
  for (const w of ["single", "set"]) {
    const p = c.concretePrompt(w, "Renato pants");
    assert.ok(p.startsWith(GARMENT_STEAM), "GARMENT_STEAM comes first, untouched");
    assert.match(p, /pure white \(#FFFFFF\)/);
    assert.match(p, /no hanger/);
    assert.doesNotMatch(p, /when in doubt|do not generate a new version/i);
  }
  assert.match(c.concretePrompt("set"), /TOP on the LEFT and the BOTTOM on the RIGHT/);
});

test("one tap = one Gemini call; the garment is hung on the plate, scaled uniformly, top at the hanger", async () => {
  const s = await setup({ geminiRects: [{ left: 300, top: 150, width: 300, height: 900, rgb: [200, 40, 120] }] });
  const r = await studio.generate({ item: { pid: "p1", categoryKey: "pants" }, product: product("pants"), genId: "g1", style: "concrete", deps: s.deps });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].imageConfig.aspectRatio, "3:4");
  assert.equal(r.style, "concrete"); assert.equal(r.kind, "single"); assert.equal(r.plate, "single");
  const g = r.placed.garment, box = s.plate.spec.box;
  // Uniform: the garment's width:length (300:900) is kept on the plate.
  const ratio = ((g.right - g.left) * 600) / ((g.bottom - g.top) * 800);
  assert.ok(Math.abs(ratio - 1 / 3) < 0.02, `ratio ${ratio}`);
  assert.ok(Math.abs(g.top - box.top) < 0.003, "hung from the box top (the hanger)");
  assert.ok(g.bottom <= box.bottom + 0.003 && g.left >= box.left - 0.003 && g.right <= box.right + 0.003, "inside the hang box");
  // The photo is the plate: away from the garment and its shadow every pixel is the plate's (JPEG q95 only).
  const out = s.uploads["products/p1/new_arrivals/gen_7.jpg"];
  assert.ok(out, "the composed photo is stored");
  const m = await sharp(out).metadata(); assert.equal(m.width, 600); assert.equal(m.height, 800);
  const a = await sharp(out).removeAlpha().raw().toBuffer(), b = await sharp(s.plateBuf).removeAlpha().raw().toBuffer();
  let tot = 0, n = 0;
  for (let y = 0; y < 800; y++) for (let x = 0; x < 600; x++) {
    const fx = x / 600, fy = y / 800;
    if (fx > g.left - 0.06 && fx < g.right + 0.06 && fy > g.top - 0.06 && fy < g.bottom + 0.06) continue;
    for (let k = 0; k < 3; k++) { tot += Math.abs(a[(y * 600 + x) * 3 + k] - b[(y * 600 + x) * 3 + k]); n++; }
  }
  assert.ok(tot / n < 2.5, `background mean difference ${tot / n}`);
  // The garment itself is on it.
  const ci = (Math.round(((g.top + g.bottom) / 2) * 800) * 600 + Math.round(((g.left + g.right) / 2) * 600)) * 3;
  assert.ok(a[ci] > 170 && a[ci + 1] < 90, "garment colour at its centre");
  // Gemini's white photo is only a side thumbnail, never the photo.
  assert.ok(r.uncorrected && /steamed-white/.test(r.uncorrected.path));
  assert.equal(r.generated.path, "products/p1/new_arrivals/gen_7.jpg");
});

test("a set: top on the left hanger, bottom on the right, one common scale", async () => {
  const s = await setup({
    which: "set",
    geminiRects: [{ left: 100, top: 150, width: 420, height: 400, rgb: [20, 20, 20] }, { left: 700, top: 150, width: 300, height: 650, rgb: [30, 30, 90] }],
  });
  const r = await studio.generate({ item: { pid: "p2", categoryKey: "tracksuits" }, product: product("tracksuits"), genId: "g2", style: "concrete", deps: s.deps });
  assert.equal(s.calls[0].imageConfig.aspectRatio, "4:3");
  assert.equal(r.kind, "twopiece"); assert.equal(r.plate, "set");
  const [top, bottom] = r.placed.pieces;
  assert.ok(top.right <= 0.5 && bottom.left >= 0.5, "top left, bottom right");
  assert.ok(Math.abs(top.scale - bottom.scale) < 0.01, "same scale");
  const rt = ((top.right - top.left) * 600) / ((top.bottom - top.top) * 800);
  assert.ok(Math.abs(rt - 420 / 400) < 0.03, `top ratio ${rt}`);
});

test("refusals: no approved plate, or not clothing — nothing is generated", async () => {
  const s = await setup({ geminiRects: [{ left: 300, top: 150, width: 300, height: 900, rgb: [200, 40, 120] }] });
  s.deps.loadConcretePlate = async () => null;
  await assert.rejects(studio.generate({ item: { pid: "p3", categoryKey: "pants" }, product: product("pants"), genId: "g", style: "concrete", deps: s.deps }), /not approved yet/);
  await assert.rejects(studio.generate({ item: { pid: "p3", categoryKey: "sneakers" }, product: product("sneakers"), genId: "g", style: "concrete", deps: s.deps }), /clothing plates only/);
  assert.equal(s.calls.length, 0);
});

test("a set whose pieces came back touching is a paid failure, never a white photo", async () => {
  const s = await setup({ which: "set", geminiRects: [{ left: 100, top: 150, width: 900, height: 650, rgb: [20, 20, 20] }] });
  await assert.rejects(studio.generate({ item: { pid: "p4", categoryKey: "tracksuits" }, product: product("tracksuits"), genId: "g", style: "concrete", deps: s.deps }),
    (e) => e.paid === true && /could not be cut out/.test(e.message));
  assert.ok(!Object.keys(s.uploads).some((p) => /gen_\d+\.jpg$/.test(p)), "no photo stored");
});

test("Marathon (no style, or anything else) never touches the Concrete path", async () => {
  assert.equal(c.styleOf(undefined), "marathon"); assert.equal(c.styleOf("house"), "marathon"); assert.equal(c.styleOf("concrete"), "concrete");
  let concreteAsked = false;
  const deps = { loadConcretePlate: async () => { concreteAsked = true; return null; } };
  await assert.rejects(studio.generate({ item: { pid: "p5", categoryKey: "bags" }, product: { categoryKey: "bags", photoUrl: STAFF }, genId: "g", deps }));
  assert.equal(concreteAsked, false);
});

test("measureSpec finds where the garment hung (reference vs plate); unmeasurable → default", async () => {
  const plateBuf = await texturedPlate();
  const plate = { buffer: plateBuf, width: 600, height: 800 };
  const garment = await sharp({ create: { width: 240, height: 520, channels: 3, background: { r: 230, g: 120, b: 160 } } }).png().toBuffer();
  const ref = await sharp(plateBuf).composite([{ input: garment, left: 180, top: 120 }]).png().toBuffer();
  const m = await c.measureSpec(ref, plate, "single");
  assert.equal(m.source, "measured");
  assert.ok(Math.abs(m.spec.box.left - 0.3) < 0.03 && Math.abs(m.spec.box.top - 0.15) < 0.03 && Math.abs(m.spec.box.bottom - 0.8) < 0.03, JSON.stringify(m.spec));
  const two = await sharp(plateBuf).composite([{ input: await sharp(garment).resize(200, 300).png().toBuffer(), left: 60, top: 120 }, { input: await sharp(garment).resize(150, 500).png().toBuffer(), left: 380, top: 120 }]).png().toBuffer();
  const s2 = await c.measureSpec(two, plate, "set");
  assert.equal(s2.source, "measured"); assert.ok(s2.spec.items[0].centreX < 0.5 && s2.spec.items[1].centreX > 0.5);
  const none = await c.measureSpec(plateBuf, plate, "single");
  assert.equal(none.source, "default"); assert.deepEqual(none.spec, c.defaultSpec("single"));
});

test("plateFromModel crops to the reference's exact shape, never stretched, lossless", async () => {
  const gen = await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#777" } }).jpeg().toBuffer();
  const p = await c.plateFromModel(gen, { width: 1086, height: 1448 });
  assert.ok(Math.abs(p.width / p.height - 1086 / 1448) < 0.003);
  assert.equal((await sharp(p.buffer).metadata()).format, "png");
});

// ── the concretePlates callable ─────────────────────────────────────────────
test("concretePlates: make → waits for approval; approve → in use (previous kept); discard; one at a time", async () => {
  const { _internals } = require("../concretePlates/concretePlates.js");
  const db = makeFakeDb({});
  const files = {};
  const plateBuf = await texturedPlate();
  const garment = await sharp({ create: { width: 240, height: 520, channels: 3, background: { r: 230, g: 120, b: 160 } } }).png().toBuffer();
  const ref = await sharp(plateBuf).composite([{ input: garment, left: 180, top: 120 }]).jpeg({ quality: 95 }).toBuffer();
  const bucket = { name: "b", file: (p) => ({ save: async (buf) => { files[p] = buf; }, download: async () => [files[p]] }) };
  let geminiCalls = 0;
  const deps = { bucket, now: (() => { let t = 1_000_000; return () => (t += 1000); })(), image: async () => { geminiCalls++; return { buffer: plateBuf, mime: "image/png", usage: null }; }, fx: async () => ({ rate: 18 }) };
  const got0 = await _internals.concretePlates(db, { action: "get" }, "u1", deps);
  assert.equal(got0.plates.single.approved, null); assert.equal(got0.plates.set.label, "PLATE-SET");
  await assert.rejects(_internals.concretePlates(db, { action: "make", which: "single" }, "u1", deps), /reference photo first/);
  const made = await _internals.concretePlates(db, { action: "make", which: "single", image: ref.toString("base64") }, "u1", deps);
  assert.equal(geminiCalls, 1);
  assert.ok(made.plate.draft && !made.plate.approved && !made.plate.making);
  assert.equal(made.plate.draft.specSource, "measured");
  const rec = db.state.root.config.concrete_plates.single;
  assert.ok(files[rec.draft.path] && files[rec.draft.sourcePath], "plate and source stored");
  await assert.rejects(_internals.concretePlates(db, { action: "approve", which: "single", version: "v0" }, "u1", deps), /changed since you looked/);
  const ok = await _internals.concretePlates(db, { action: "approve", which: "single", version: made.plate.draft.version }, "u1", deps);
  assert.ok(ok.plate.approved && !ok.plate.draft);
  // Remake from the same photo: a new draft; the approved plate stays in use until approved again.
  await _internals.concretePlates(db, { action: "make", which: "single" }, "u1", deps);
  assert.equal(geminiCalls, 2);
  const v1 = db.state.root.config.concrete_plates.single.approved.version;
  await _internals.concretePlates(db, { action: "approve", which: "single", version: db.state.root.config.concrete_plates.single.draft.version }, "u1", deps);
  const after = db.state.root.config.concrete_plates.single;
  assert.notEqual(after.approved.version, v1); assert.equal(after.previous.version, v1);
  await assert.rejects(_internals.concretePlates(db, { action: "discard", which: "single" }, "u1", deps), /no new plate waiting/);
  // A make already running refuses a second (no double charge).
  db.state.root.config.concrete_plates.set = { making: { at: deps.now(), by: "u1" } };
  await assert.rejects(_internals.concretePlates(db, { action: "make", which: "set", image: ref.toString("base64") }, "u1", deps), /already being made/);
  assert.equal(geminiCalls, 2);
});

test("concretePlates: a failed make releases the lock", async () => {
  const { _internals } = require("../concretePlates/concretePlates.js");
  const db = makeFakeDb({});
  const files = {};
  const bucket = { name: "b", file: (p) => ({ save: async (buf) => { files[p] = buf; }, download: async () => [files[p]] }) };
  const ref = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#888" } }).jpeg().toBuffer();
  const deps = { bucket, now: () => 5_000_000, image: async () => { const e = new Error("busy"); e.status = 503; throw e; }, fx: async () => ({ rate: 18 }) };
  await assert.rejects(_internals.concretePlates(db, { action: "make", which: "set", image: ref.toString("base64") }, "u1", deps), /busy/);
  assert.equal(db.state.root.config?.concrete_plates?.set?.making ?? null, null);
});

test("concretePlates: only the owners (verified Junid / Jafer) — not an admin, not anonymous", async () => {
  const { _internals } = require("../concretePlates/concretePlates.js");
  const db = makeFakeDb({ users: { a1: { stockRole: "admin" } } });
  const req = (token) => ({ auth: { uid: "a1", token } });
  await _internals.assertPlateAccess(db, req({ email: "gunidmoh@gmail.com", email_verified: true }));
  await assert.rejects(_internals.assertPlateAccess(db, req({ email: "staff@x.com", email_verified: true })), /Only Junid/);
  await assert.rejects(_internals.assertPlateAccess(db, req({ email: "gunidmoh@gmail.com", email_verified: false })), /Only Junid/);
  await assert.rejects(_internals.assertPlateAccess(db, req({ firebase: { sign_in_provider: "anonymous" } })), /Sign in/);
});

test("Concrete refuses a garment with no category (set or single unknown) and a category with no plate", async () => {
  const { deps, calls } = await (async () => { const plateBuf = await texturedPlate(); return { deps: { loadConcretePlate: async () => ({ buffer: plateBuf, spec: c.defaultSpec("single") }), image: async () => { throw new Error("no"); } }, calls: [] }; })();
  await assert.rejects(c.concreteGenerate({ item: { pid: "p" }, product: { category: "Clothing", photoUrl: STAFF }, genId: "g", deps }), /category first/);
  await assert.rejects(c.concreteGenerate({ item: { pid: "p" }, product: { categoryKey: "bags", photoUrl: STAFF }, genId: "g", deps }), /no Concrete plate/);
  assert.equal(calls.length, 0);
});

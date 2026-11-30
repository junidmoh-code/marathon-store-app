// Concrete PLATE-BAG (Junid, 30 Nov 2026): the bag stands centred on a raw concrete cube plinth in front of the grey
// concrete wall. The background is a FIXED plate; Gemini only cleans the product onto white, code cuts it out, scales
// it uniformly and stands it on the plinth top with a soft shadow. Caps and other accessories use it until their own.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import sharp from "sharp";
import * as c from "../newArrivals/studio/concrete.mjs";
import { composeOnPlate, placeInBox } from "../newArrivals/studio/place.mjs";

const require = createRequire(import.meta.url);
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

const W = 600, H = 660;
async function texturedPlate(w = W, h = H) {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 3, v = 110 + ((x * 7 + y * 13) % 40);
    raw[o] = v; raw[o + 1] = v - 5; raw[o + 2] = v - 10;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}
async function onWhite(w, h, rects) {
  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/>${rects.map((r) => `<rect x="${r.left}" y="${r.top}" width="${r.width}" height="${r.height}" fill="rgb(${r.rgb.join(",")})"/>`).join("")}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
const STAFF = "https://firebasestorage.googleapis.com/v0/b/x/o/staff.jpg?alt=media";

// ── routing ──────────────────────────────────────────────────────────────────
test("concretePlateFor: clothing single / set, accessories on PLATE-BAG, footwear and the rest refused", () => {
  assert.equal(c.concretePlateFor({ categoryKey: "pants" }), "single");
  assert.equal(c.concretePlateFor({ categoryKey: "hoodies" }), "single");
  assert.equal(c.concretePlateFor({ categoryKey: "tracksuits" }), "set");
  for (const k of ["bags", "caps-beanies", "fitted-caps", "visors", "sunglasses", "belts", "wallets", "perfumes", "watches", "chains-bracelets", "gloves", "accessories"]) {
    assert.equal(c.concretePlateFor({ categoryKey: k }), "bag", k);
  }
  assert.equal(c.concretePlateFor({ categoryKey: "sneakers" }).refused, "footwear");
  assert.equal(c.concretePlateFor({ category: "Footwear" }).refused, "footwear");
  assert.equal(c.concretePlateFor({ category: "Clothing" }).refused, "unknown");
  assert.equal(c.concretePlateFor({ categoryKey: "lamps" }).refused, "none");
  assert.equal(c.concretePlateFor(null).refused, "none");
  // Caps and accessories: their own group plate would come first once it exists; today only PLATE-BAG.
  assert.equal(c.standingGroupFor({ categoryKey: "caps-beanies" }), "caps");
  assert.equal(c.standingGroupFor({ categoryKey: "perfumes" }), "accessories");
  assert.deepEqual(c.plateCandidates("bag", { categoryKey: "caps-beanies" }), ["bag"]);
  assert.deepEqual(c.plateCandidates("bag", { categoryKey: "bags" }), ["bag"]);
  assert.deepEqual(c.plateCandidates("single", { categoryKey: "pants" }), ["single"]);
  assert.ok(c.PLATE_KEYS.includes("bag") && c.PLATES.bag.label === "PLATE-BAG" && c.PLATES.bag.stand === true && c.PLATES.bag.pieces === 1);
});

test("platePrompt('bag'): the same photograph with the bag and its tag removed, the plinth and wall kept, nothing new", () => {
  const p = c.platePrompt("bag");
  assert.match(p, /raw concrete cube plinth in front of the grey concrete wall/);
  assert.match(p, /bag removed/);
  assert.match(p, /tag/);
  assert.match(p, /Keep the plinth exactly/);
  assert.match(p, /empty plinth top and the concrete wall/);
  assert.match(p, /camera position, framing, crop/);
  assert.match(p, /Nothing new/);
  assert.doesNotMatch(p, /hanger|clothing/i);
  // The clothing plates' prompts are unchanged.
  assert.match(c.platePrompt("single"), /the hanger hanging empty from the post/);
  assert.match(c.platePrompt("set"), /both wooden hangers/);
});

test("the product prompt: PRODUCT_CLEAN — the split method's proven wording: upright on plain light grey, tack-sharp, never changed; never the garment steam prompt", async () => {
  const sp = await import("../newArrivals/studio/split-prompts.mjs");
  const p = c.concretePrompt("bag", "Gucci crossbody");
  assert.ok(p.startsWith(c.PRODUCT_CLEAN));
  assert.ok(p.includes(sp.STUDIO_GREY), "plain light-grey studio background (code cuts it out)");
  assert.match(p, /standing upright on its base as it would on a shelf/);
  assert.match(p, /never hanging/);
  assert.match(p, /Never mirror or flip/);
  assert.match(p, /tack-sharp focus/);
  assert.match(p, /bleed of the original\s+background/);
  assert.match(p, /This product is: Gucci crossbody\./);
  assert.ok(!p.includes(c.concretePrompt("single").split("\n\n")[0]), "never the garment steam prompt");
  assert.equal(c.ASPECT.bag, "1:1");
});

test("defaultSpec / measureSpec for PLATE-BAG: the box is where the bag stood, its bottom the plinth top", async () => {
  assert.deepEqual(c.defaultSpec("bag"), { box: { left: 0.27, right: 0.73, top: 0.33, bottom: 0.69 } });
  const plateBuf = await texturedPlate();
  const plate = { buffer: plateBuf, width: W, height: H };
  // A bag 240×220 standing with its bottom at 69% of the height, centred.
  const bag = await sharp({ create: { width: 240, height: 220, channels: 3, background: { r: 140, g: 60, b: 20 } } }).png().toBuffer();
  const bottom = Math.round(0.69 * H);
  const ref = await sharp(plateBuf).composite([{ input: bag, left: 180, top: bottom - 220 }]).png().toBuffer();
  const m = await c.measureSpec(ref, plate, "bag");
  assert.equal(m.source, "measured");
  const b = m.spec.box;
  assert.ok(Math.abs(b.bottom - 0.69) < 0.03, `bottom ${b.bottom}`);
  assert.ok(Math.abs((b.left + b.right) / 2 - 0.5) < 0.03, `centre ${(b.left + b.right) / 2}`);
  assert.ok(Math.abs(b.left - 0.3) < 0.03 && Math.abs(b.top - (bottom - 220) / H) < 0.03, JSON.stringify(b));
  // A small tag-sized difference is not a bag; nothing measurable → the default place.
  const none = await c.measureSpec(plateBuf, plate, "bag");
  assert.equal(none.source, "default"); assert.deepEqual(none.spec, c.defaultSpec("bag"));
  // A "difference" filling the whole frame is not sane for a standing product → default.
  const whole = await sharp({ create: { width: W, height: H, channels: 3, background: "#fff" } }).png().toBuffer();
  assert.equal((await c.measureSpec(whole, plate, "bag")).source, "default");
});

// ── placement ────────────────────────────────────────────────────────────────
test("placeInBox align bottom: uniform fit, centred, bottom on the box bottom", () => {
  const p = placeInBox({ width: 200, height: 100 }, { left: 0.27, right: 0.73, top: 0.33, bottom: 0.69 }, { width: 600, height: 660 }, { align: "bottom" });
  assert.ok(Math.abs(p.top + p.height - 0.69 * 660) < 1e-6);
  assert.ok(Math.abs(p.left + p.width / 2 - 300) < 1e-6);
  assert.ok(Math.abs(p.width / p.height - 2) < 1e-9);
  assert.ok(Math.abs(p.width - 0.46 * 600) < 1e-6, "the binding dimension fills the box");
});

test("composeOnPlate 'standing': on the plinth line, centred, uniform scale, every other background pixel the plate's", async () => {
  const plateBuf = await texturedPlate();
  const spec = c.defaultSpec("bag");
  // A tall product (a perfume box) 90×200 with alpha: the height binds.
  const product = await sharp({ create: { width: 90, height: 200, channels: 4, background: { r: 20, g: 160, b: 220, alpha: 1 } } }).png().toBuffer();
  const out = await composeOnPlate({ kind: "standing", plate: { buffer: plateBuf }, spec, parts: { product }, lossless: true });
  const p = out.placed.product;
  assert.ok(Math.abs(p.bottom - 0.69) <= 0.002, `bottom ${p.bottom}`);
  assert.ok(Math.abs((p.left + p.right) / 2 - 0.5) <= 0.003, `centre ${(p.left + p.right) / 2}`);
  assert.ok(Math.abs(p.top - 0.33) <= 0.002, "the height binds: it fills the box top to bottom");
  const ratio = ((p.right - p.left) * W) / ((p.bottom - p.top) * H);
  assert.ok(Math.abs(ratio - 90 / 200) < 0.02, `ratio ${ratio}`);
  assert.deepEqual(out.productBox, p);
  assert.equal(out.deviations.find((d) => d.edge === "product.bottom").off <= 0.002, true);
  // Pixels: lossless, so away from the product and its shadow the plate is untouched (exactly).
  const a = await sharp(out.buffer).removeAlpha().raw().toBuffer(), b = await sharp(plateBuf).removeAlpha().raw().toBuffer();
  let changed = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = x / W, fy = y / H;
    if (fx > p.left - 0.06 && fx < p.right + 0.06 && fy > p.top - 0.04 && fy < p.bottom + 0.05) continue;
    const i = (y * W + x) * 3;
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) changed++;
  }
  assert.equal(changed, 0, "background pixels away from the product / shadow are the plate's own");
  // The product is there, and the contact shadow darkens the plinth top just under it.
  const ci = (Math.round(((p.top + p.bottom) / 2) * H) * W + Math.round(0.5 * W)) * 3;
  assert.ok(a[ci] < 60 && a[ci + 2] > 180, "product colour at its centre");
  const si = ((Math.round(p.bottom * H) + 1) * W + Math.round(0.5 * W)) * 3;
  assert.ok(a[si] < b[si], "the contact shadow under it");
});

// ── a whole Concrete photo of a bag ──────────────────────────────────────────
async function bagSetup({ approved = true } = {}) {
  const plateBuf = await texturedPlate();
  const plate = { buffer: plateBuf, width: W, height: H, spec: c.defaultSpec("bag"), version: "vB" };
  const gemini = await onWhite(1024, 1024, [{ left: 312, top: 262, width: 400, height: 500, rgb: [150, 70, 30] }]);
  const staff = await sharp({ create: { width: 480, height: 640, channels: 3, background: { r: 40, g: 120, b: 40 } } }).jpeg().toBuffer();
  const uploads = {}, calls = [], asked = [];
  const deps = {
    fetchBytes: async () => ({ buffer: staff }),
    image: async (model, parts, imageConfig) => { calls.push({ model, parts, imageConfig }); return { buffer: gemini, mime: "image/png", usage: { x: 1 } }; },
    upload: async (p, b) => { uploads[p] = b; return { path: p, url: `u:${p}` }; },
    now: () => 9, generation: { imageModel: "gemini-3-pro-image", imageSize: "4K" },
    loadConcretePlate: async (w) => { asked.push(w); return approved && w === "bag" ? plate : null; },
  };
  return { plateBuf, plate, deps, uploads, calls, asked };
}

test("a bag: one Gemini call (PRODUCT_CLEAN, 1:1), stood on the plinth by code, record shape kept", async () => {
  const s = await bagSetup();
  const r = await c.concreteGenerate({ item: { pid: "b1", categoryKey: "bags" }, product: { categoryKey: "bags", name: "Tote", photoUrl: STAFF }, genId: "g", deps: s.deps });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].imageConfig.aspectRatio, "1:1");
  assert.ok(s.calls[0].parts[0].text.startsWith(c.PRODUCT_CLEAN));
  assert.equal(r.style, "concrete"); assert.equal(r.plate, "bag"); assert.equal(r.plateVersion, "vB"); assert.equal(r.kind, "standing");
  assert.match(r.plateFile, /^PLATE-BAG vB$/);
  const p = r.placed.product;
  assert.ok(Math.abs(p.bottom - 0.69) <= 0.003, `on the plinth top: ${p.bottom}`);
  assert.ok(Math.abs((p.left + p.right) / 2 - 0.5) <= 0.004);
  const ratio = ((p.right - p.left) * W) / ((p.bottom - p.top) * H);
  assert.ok(Math.abs(ratio - 400 / 500) < 0.03, `uniform: ${ratio}`);
  assert.ok(s.uploads["products/b1/new_arrivals/gen_9.jpg"], "the composed photo");
  assert.ok(r.uncorrected && /steamed-white/.test(r.uncorrected.path), "Gemini's white photo only as a side thumbnail");
});

test("a cap with no PLATE-BAG approved is refused, saying what is missing; nothing is generated", async () => {
  const s = await bagSetup({ approved: false });
  await assert.rejects(c.concreteGenerate({ item: { pid: "c1" }, product: { categoryKey: "caps-beanies", photoUrl: STAFF }, genId: "g", deps: s.deps }), /PLATE-BAG is not approved yet/);
  assert.deepEqual(s.asked, ["bag"]);
  assert.equal(s.calls.length, 0);
});

// ── the concretePlates callable ─────────────────────────────────────────────
const { _internals } = require("../concretePlates/concretePlates.js");

test("discard: a draft that was the record's only field is discarded (not 'nothing to discard')", async () => {
  const db = makeFakeDb({ config: { concrete_plates: { bag: { draft: { version: "v1", path: "x", spec: {} } } } } });
  const r = await _internals.concretePlates(db, { action: "discard", which: "bag", version: "v1" }, "u1", { now: () => 1 });
  assert.equal(r.ok, true);
  assert.equal(r.plate.draft, null);
  assert.equal(db.state.root.config?.concrete_plates?.bag ?? null, null);
  // Nothing waiting now: a second discard says so.
  await assert.rejects(_internals.concretePlates(db, { action: "discard", which: "bag" }, "u1", { now: () => 2 }), /no new plate waiting/);
});

test("make PLATE-BAG from a houseStyles/concrete/bags reference; a clothing reference is refused for it", async () => {
  const plateBuf = await texturedPlate();
  const bag = await sharp({ create: { width: 240, height: 220, channels: 3, background: { r: 140, g: 60, b: 20 } } }).png().toBuffer();
  const ref = await sharp(plateBuf).composite([{ input: bag, left: 180, top: Math.round(0.69 * H) - 220 }]).jpeg({ quality: 95 }).toBuffer();
  const files = { "houseStyles/concrete/bags/1764500000000-abcdef.jpg": ref, "houseStyles/concrete/clothing/1764500000000-abcdef.jpg": ref };
  const bucket = { name: "b", file: (p) => ({ save: async (buf) => { files[p] = buf; }, download: async () => { if (!files[p]) { const e = new Error("nf"); e.code = 404; throw e; } return [files[p]]; } }) };
  const db = makeFakeDb({});
  let calls = 0; const prompts = [];
  const deps = { bucket, now: (() => { let t = 2_000_000; return () => (t += 1000); })(), image: async (m, parts) => { calls++; prompts.push(parts[0].text); return { buffer: plateBuf, mime: "image/png", usage: null }; }, fx: async () => ({ rate: 18 }) };
  await assert.rejects(_internals.concretePlates(db, { action: "make", which: "bag", refPath: "houseStyles/concrete/clothing/1764500000000-abcdef.jpg" }, "u1", deps), /Bags \/ Caps \/ Accessories/);
  await assert.rejects(_internals.concretePlates(db, { action: "make", which: "single", refPath: "houseStyles/concrete/bags/1764500000000-abcdef.jpg" }, "u1", deps), /Clothing/);
  assert.equal(calls, 0);
  const made = await _internals.concretePlates(db, { action: "make", which: "bag", refPath: "houseStyles/concrete/bags/1764500000000-abcdef.jpg" }, "u1", deps);
  assert.equal(calls, 1);
  assert.match(prompts[0], /plinth/);
  assert.equal(made.plate.draft.specSource, "measured");
  assert.ok(Math.abs(made.plate.draft.spec.box.bottom - 0.69) < 0.03);
  const got = await _internals.concretePlates(db, { action: "get" }, "u1", deps);
  assert.equal(got.plates.bag.label, "PLATE-BAG");
  assert.ok(got.plates.bag.draft && !got.plates.bag.approved);
});

test("test: the real pipeline on the DRAFT plate for a BF sample; writes only the plate record and products/concrete-plates", async () => {
  const plateBuf = await texturedPlate();
  const files = { "products/concrete-plates/bag/plate-1.png": plateBuf };
  const saved = [];
  const bucket = { name: "b", file: (p) => ({ save: async (buf) => { saved.push(p); files[p] = buf; }, download: async () => [files[p]] }) };
  const draft = { url: "u:plate", path: "products/concrete-plates/bag/plate-1.png", spec: c.defaultSpec("bag"), specSource: "default", version: "v1" };
  const writes = [], reads = [];
  const db = makeFakeDb({
    config: { concrete_plates: { bag: { draft } } },
    bf_campaign_2026: { items: { main: {
      t1: { kind: "clothing", name: "Tee", qty: 40, photo: "https://x/t.jpg" },
      h1: { kind: "headwear", name: "Cap", qty: 50, photo: "https://x/c.jpg" },
      b1: { kind: "bags", name: "Tote", qty: 20, photo: "https://x/b.jpg" },
    } } },
    products: { t1: { categoryKey: "t-shirts", name: "Tee", photoUrl: STAFF }, h1: { categoryKey: "caps-beanies", name: "Cap", photoUrl: STAFF }, b1: { categoryKey: "bags", name: "Tote", photoUrl: STAFF } },
  }, { afterWrite: (p) => { writes.push(p); }, beforeRead: (p) => { reads.push(p); } });
  const gemini = await onWhite(1024, 1024, [{ left: 312, top: 262, width: 400, height: 500, rgb: [150, 70, 30] }]);
  const staff = await sharp({ create: { width: 480, height: 640, channels: 3, background: { r: 40, g: 120, b: 40 } } }).jpeg().toBuffer();
  let calls = 0;
  const deps = { bucket, now: (() => { let t = 3_000_000; return () => (t += 1000); })(), fx: async () => ({ rate: 18 }),
    image: async () => { calls++; return { buffer: gemini, mime: "image/png", usage: { promptTokenCount: 1000, candidatesTokenCount: 1300 } }; },
    fetchBytes: async () => ({ buffer: staff }), cutout: null };
  // A draft version that changed since Junid looked is refused before anything is paid for.
  await assert.rejects(_internals.concretePlates(db, { action: "test", which: "bag", version: "v0" }, "u1", deps), /changed since you looked/);
  const r = await _internals.concretePlates(db, { action: "test", which: "bag", version: "v1" }, "u1", deps);
  assert.equal(calls, 1);
  assert.equal(r.ok, true);
  assert.equal(r.test.pid, "b1", "a real bag first, from the campaign's own node");
  assert.match(r.test.path, /^products\/concrete-plates\/bag\/test-\d+\.jpg$/);
  const rec = db.state.root.config.concrete_plates.bag;
  assert.equal(rec.draft.test.pid, "b1"); assert.equal(rec.draft.test.url, r.test.url);
  assert.ok(Number.isFinite(rec.draft.test.costZar));
  assert.equal(rec.making ?? null, null, "the lock is released");
  assert.equal(rec.approved ?? null, null, "the draft is not approved by a test");
  assert.equal(r.plate.draft.test.url, r.test.url, "the page sees the test on the draft");
  // Nothing outside the plate record / the plate's folder was written.
  for (const p of writes) assert.ok(p.startsWith("config/concrete_plates/"), `db write ${p}`);
  for (const p of saved) assert.ok(p.startsWith("products/concrete-plates/bag/"), `file ${p}`);
  assert.ok(saved.length >= 1);
  // Never a whole /products read: only per-product reads.
  assert.ok(!reads.some((p) => p === "products" || p === "/products" || p === "products/"), reads.join(","));
  assert.ok(reads.includes("products/b1"));
  // While a make or test runs, another test is refused (one at a time) and costs nothing.
  db.state.root.config.concrete_plates.bag.making = { at: deps.now(), by: "u1", what: "plate" };
  await assert.rejects(_internals.concretePlates(db, { action: "test", which: "bag", version: "v1" }, "u1", deps), /already being made/);
  assert.equal(calls, 1);
});

test("test: clothing sample from the campaign; paused generation refuses; a named product must fit the plate", async () => {
  const plateBuf = await texturedPlate(600, 800);
  const files = { "p/plate.png": plateBuf };
  const bucket = { name: "b", file: (p) => ({ save: async (buf) => { files[p] = buf; }, download: async () => [files[p]] }) };
  const draft = { url: "u", path: "p/plate.png", spec: c.defaultSpec("single"), version: "v1" };
  const db = makeFakeDb({
    config: { concrete_plates: { single: { draft } } },
    new_arrivals: { pause: { generation: { paused: true } } },
    bf_campaign_2026: { items: { main: { b1: { kind: "bags", qty: 9, photo: "x" }, t1: { kind: "clothing", qty: 5, photo: "x" } } } },
    products: { b1: { categoryKey: "bags", photoUrl: STAFF }, t1: { categoryKey: "pants", name: "Pants", photoUrl: STAFF } },
  });
  const gemini = await onWhite(900, 1200, [{ left: 300, top: 150, width: 300, height: 900, rgb: [200, 40, 120] }]);
  const staff = await sharp({ create: { width: 480, height: 640, channels: 3, background: { r: 40, g: 120, b: 40 } } }).jpeg().toBuffer();
  let calls = 0;
  const deps = { bucket, now: (() => { let t = 4_000_000; return () => (t += 1000); })(), fx: async () => ({ rate: 18 }),
    image: async () => { calls++; return { buffer: gemini, mime: "image/png", usage: null }; }, fetchBytes: async () => ({ buffer: staff }), cutout: null };
  await assert.rejects(_internals.concretePlates(db, { action: "test", which: "single" }, "u1", deps), /Paused/);
  db.state.root.new_arrivals.pause.generation.paused = false;
  await assert.rejects(_internals.concretePlates(db, { action: "test", which: "single", pid: "b1" }, "u1", deps), /does not go on PLATE-SINGLE/);
  assert.equal(calls, 0);
  const r = await _internals.concretePlates(db, { action: "test", which: "single" }, "u1", deps);
  assert.equal(r.test.pid, "t1");
  assert.equal(calls, 1);
  assert.ok(!db.state.root.products.t1.gens && !db.state.root.products.t1.photoUrlOriginal, "the product is untouched");
  assert.deepEqual(Object.keys(db.state.root.products.t1).sort(), ["categoryKey", "name", "photoUrl"]);
});

test("greyMatte range (standing products only): an enclosed gap a little brighter than the edges (a bag's handle loop) is background; a small silver badge stays", async () => {
  const sharp = (await import("sharp")).default;
  const cu = await import("../newArrivals/studio/cutout.mjs");
  const W = 400, H = 400, ch = 3, px = Buffer.alloc(W * H * ch);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * ch;
    // Light grey, brighter towards the middle (218 at the edges → 238 in the centre), as Gemini lights it.
    const d = Math.hypot(x - W / 2, y - H / 2) / (W / 2), g = Math.round(238 - 20 * Math.min(1, d));
    px[o] = g; px[o + 1] = g; px[o + 2] = g + 3;
  }
  const paint = (x0, y0, x1, y1, rgb) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * W + x) * ch; px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; } };
  paint(100, 200, 300, 330, [80, 82, 60]);   // the bag body (olive)
  paint(150, 80, 165, 200, [80, 82, 60]);    // left handle
  paint(235, 80, 250, 200, [80, 82, 60]);    // right handle
  paint(150, 80, 250, 95, [80, 82, 60]);     // handle top: the loop encloses (165..235, 95..200)
  paint(190, 250, 210, 262, [232, 232, 236]); // a small silver badge on the body
  const png = await sharp(px, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  const { data } = await sharp(await cu.greyMatte(png, { range: true })).raw().toBuffer({ resolveWithObject: true });
  const plain = (await sharp(await cu.greyMatte(png)).raw().toBuffer({ resolveWithObject: true })).data;
  assert.equal(plain[(150 * W + 200) * 4 + 3], 255, "without range (shoes, garments, sets) the old tight rule: the brighter gap is kept");
  const a = (x, y) => data[(y * W + x) * 4 + 3];
  assert.ok(a(200, 150) <= 96, "the handle gap is background");
  assert.equal(a(200, 300), 255, "the body stays");
  assert.equal(a(200, 256), 255, "the badge stays (too small to be a gap)");
  assert.ok(a(5, 5) <= 96, "the edge background");
});

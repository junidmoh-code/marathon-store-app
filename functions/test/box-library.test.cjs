// S38-BOXFIX (Junid, 6 Dec 2026): the brand box library, its lookup order, Generate box, Upload box, and the image
// guard that refuses words dressed as a photo.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const core = require("../boxFinder/core.cjs");
const library = require("../boxFinder/library.cjs");
const guard = require("../lib/image-guard.cjs");

const NOW = 1_796_560_000_000;
const url = (n) => `https://firebasestorage.googleapis.com/v0/b/x/o/box_library%2F${n}.jpg?alt=media`;
const entry = (n, kind = "photo", extra = {}) => ({ url: url(n), thumb: url(`${n}_t`), path: `box_library/${n}.jpg`, kind, at: NOW, ...extra });
const world = () => makeFakeDb({
  products: {
    jr: { name: "John Richmond", brand: "John Richmond", styleCode: "JR-1001" },
    af: { name: "Nike Air Force 1 Low White", styleCode: "CW2288-111" },
    am: { name: "Nike Air Max 90 Michigan", styleCode: "AJ1285-101" },
    am2: { name: "Nike Air Max 90 Infrared", styleCode: "CT1685-100" },
  },
});

test("brand table: John Richmond and the other New Arrivals brands are known (no first-word fallback)", () => {
  const brands = require("../lib/box-brands.cjs");
  assert.equal(brands.brandOf("John Richmond").key, "john-richmond");
  assert.equal(brands.brandOf("Empirio Armani black").key, "armani");
  assert.equal(brands.brandOf("Dolce & gabana Leather Derby").key, "dolce-gabbana");
  assert.equal(brands.brandOf("Adizero running shoes").key, "adidas");
  assert.equal(brands.brandOf("Hugo boss sneaker white").key, "boss");
});

test("model boxes and style keys", () => {
  assert.deepEqual(library.modelOf("nike", "Nike Air Force 1 Low"), { model: "air-force-1", label: "Air Force 1" });
  assert.equal(library.modelOf("nike", "Nike Air Max 90"), null);
  assert.equal(library.modelOf("jordan", "Air Jordan 4 Retro").model, "retro");
  assert.equal(library.styleKey("AJ1285-101"), "aj1285-101");
  assert.equal(library.styleKey("x"), "");
});

test("a generated box never replaces a real one; a real photo replaces a generated one", () => {
  assert.equal(library.replaces(entry(1, "photo"), entry(2, "generated")), false);
  assert.equal(library.replaces(entry(1, "generated"), entry(2, "photo")), true);
  assert.equal(library.replaces(entry(1, "photo"), entry(2, "upload")), true);
  assert.equal(library.replaces(null, entry(2, "generated")), true);
  assert.equal(library.replaces(entry(1), { url: "http://x" }), false);
});

test("lookup order: product > style > model > brand (real) > picked > generated; exact keys only", async () => {
  const db = world();
  // Nothing: not found.
  let r = await library.resolve(db, "am");
  assert.equal(r.box, null);
  await db.ref("box_library/brands/nike").set(entry("nike-gen", "generated"));
  r = await library.resolve(db, "am");
  assert.equal(r.box.kind, "generated"); assert.equal(r.box.from, "brand");
  await db.ref("box_finder/brands/nike/chosen").set({ id: "c1", url: url("picked"), thumb: url("picked_t"), brand: "Nike" });
  r = await library.resolve(db, "am");
  assert.equal(r.box.from, "picked", "a box Junid picked beats a drawn one");
  await db.ref("box_library/brands/nike").set(entry("nike"));
  r = await library.resolve(db, "am");
  assert.equal(r.box.from, "brand"); assert.equal(r.box.url, url("nike"));
  // The AF1 has its own box.
  await db.ref("box_library/models/nike__air-force-1").set(entry("af1", "photo", { model: "air-force-1" }));
  assert.equal((await library.resolve(db, "af")).box.url, url("af1"));
  assert.equal((await library.resolve(db, "am")).box.url, url("nike"), "an Air Max still gets the brand box");
  // The style code's box, then the product's own.
  await db.ref("box_library/styles/aj1285-101").set(entry("style"));
  assert.equal((await library.resolve(db, "am")).box.from, "style");
  await db.ref("box_library/products/am").set(entry("own", "upload"));
  assert.equal((await library.resolve(db, "am")).box.from, "product");
});

test("find: a brand in the library answers at once ('found'), nothing queued; a brand not in it is searched", async () => {
  const db = world();
  await db.ref("box_library/brands/nike").set(entry("nike"));
  const v = await core.boxFind(db, { action: "find", pid: "am" }, "junid", { now: () => NOW });
  assert.equal(v.state, "found"); assert.equal(v.box.url, url("nike"));
  assert.equal(readAt(db.state.root, "box_finder/queue/nike"), null);
  const j = await core.boxFind(db, { action: "find", pid: "jr" }, "junid", { now: () => NOW });
  assert.equal(j.state, "finding"); assert.equal(j.key, "john-richmond"); assert.equal(j.brand, "John Richmond");
  assert.equal(readAt(db.state.root, "box_finder/queue/john-richmond").brand, "John Richmond");
  // The Mac mini saves a box into the library: status with the product answers 'found'.
  await db.ref("box_library/brands/john-richmond").set(entry("jr"));
  const s = await core.boxFind(db, { action: "status", key: "john-richmond", pid: "jr" }, "junid", { now: () => NOW + 5000 });
  assert.equal(s.state, "found"); assert.equal(s.box.url, url("jr"));
  // A model search is asked as the model.
  await core.boxFind(db, { action: "find", pid: "af" }, "junid", { now: () => NOW });
  assert.equal(readAt(db.state.root, "box_finder/queue/nike"), null, "Nike is in the library: the AF1 gets the brand box at once");
});

test("find with only a drawn box: shown at once, and the web asked (at most once a day) for a real photo", async () => {
  const db = world();
  await db.ref("box_library/brands/john-richmond").set(entry("jr-gen", "generated"));
  const v = await core.boxFind(db, { action: "find", pid: "jr" }, "junid", { now: () => NOW });
  assert.equal(v.state, "found"); assert.equal(v.box.kind, "generated");
  assert.ok(readAt(db.state.root, "box_finder/queue/john-richmond"));
  await db.ref("box_finder/queue/john-richmond").remove();
  await db.ref("box_finder/brands/john-richmond/searchedAt").set(NOW + 1000);
  await db.ref("box_finder/brands/john-richmond/state").set("ready");
  await core.boxFind(db, { action: "find", pid: "jr" }, "junid", { now: () => NOW + 2000 });
  assert.equal(readAt(db.state.root, "box_finder/queue/john-richmond"), null);
});

test("generate: queues the Mac mini's free generator once per brand while one waits", async () => {
  const db = world();
  const v = await core.boxFind(db, { action: "generate", pid: "jr" }, "junid", { now: () => NOW });
  assert.equal(v.state, "generating");
  assert.deepEqual(readAt(db.state.root, "box_library/genQueue/john-richmond"), { brand: "John Richmond", at: NOW, by: "junid" });
  await core.boxFind(db, { action: "generate", pid: "jr" }, "junid", { now: () => NOW + 5000 });
  assert.equal(readAt(db.state.root, "box_library/genQueue/john-richmond").at, NOW, "not queued twice");
});

test("use: keeps the box for the product and its style code; fills an EMPTY box photo with a real box only", async () => {
  const db = world();
  await db.ref("box_library/brands/nike").set(entry("nike"));
  const u = await core.boxFind(db, { action: "use", pid: "am" }, "junid", { now: () => NOW });
  assert.equal(u.ok, true);
  assert.equal(readAt(db.state.root, "box_library/products/am").url, url("nike"));
  assert.equal(readAt(db.state.root, "box_library/styles/aj1285-101").url, url("nike"));
  assert.equal(readAt(db.state.root, "products/am/photoBoxUrl"), url("nike"));
  // A box photo already there is never replaced; a drawn box never fills it.
  await db.ref("products/am2/photoBoxUrl").set("https://firebasestorage.googleapis.com/own.jpg");
  await core.boxFind(db, { action: "use", pid: "am2" }, "junid", { now: () => NOW });
  assert.equal(readAt(db.state.root, "products/am2/photoBoxUrl"), "https://firebasestorage.googleapis.com/own.jpg");
  await db.ref("box_library/brands/john-richmond").set(entry("jr-gen", "generated"));
  await core.boxFind(db, { action: "use", pid: "jr" }, "junid", { now: () => NOW });
  assert.equal(readAt(db.state.root, "products/jr/photoBoxUrl"), null);
  await assert.rejects(core.boxFind(makeFakeDb({ products: { x: { name: "Zebra runner" } } }), { action: "use", pid: "x" }, "junid"), /No box yet/);
});

test("upload: saved to the product (box photo + library) and, ticked, to the brand; never the product's photo", async () => {
  const db = world();
  await db.ref("products/am/photoUrl").set("https://firebasestorage.googleapis.com/original.jpg");
  await db.ref("products/am/photoBoxUrl").set("https://firebasestorage.googleapis.com/oldbox.jpg");
  await db.ref("box_library/brands/nike").set(entry("nike"));
  const stored = { url: url("up"), thumb: url("up_t"), path: "box_library/nike/up.jpg" };
  const deps = { now: () => NOW, storeUpload: async (buf, key) => { assert.equal(key, "nike"); assert.ok(buf.length > 500); return stored; } };
  const data = Buffer.alloc(2000, 7).toString("base64");
  let v = await core.boxFind(db, { action: "upload", pid: "am", data }, "staff1", deps);
  assert.equal(v.state, "found"); assert.equal(v.box.kind, "upload"); assert.equal(v.forBrand, false);
  assert.equal(readAt(db.state.root, "products/am/photoUrl"), "https://firebasestorage.googleapis.com/original.jpg", "the original photo is never touched");
  assert.equal(readAt(db.state.root, "products/am/photoBoxUrl"), stored.url);
  assert.equal(readAt(db.state.root, "box_library/products/am").prevPhotoBoxUrl, "https://firebasestorage.googleapis.com/oldbox.jpg");
  assert.equal(readAt(db.state.root, "box_library/brands/nike").url, url("nike"), "not ticked: the brand box stays");
  v = await core.boxFind(db, { action: "upload", pid: "am", data, forBrand: true }, "staff1", deps);
  assert.equal(readAt(db.state.root, "box_library/brands/nike").url, stored.url);
  assert.equal(readAt(db.state.root, "box_library/brands/nike").kind, "upload");
  // Not a photo: refused in plain words.
  const bad = { now: () => NOW, storeUpload: async () => { const e = new Error("x"); e.notAnImage = true; throw e; } };
  await assert.rejects(core.boxFind(db, { action: "upload", pid: "am", data }, "staff1", bad), /not a photo/);
  await assert.rejects(core.boxFind(db, { action: "upload", pid: "am", data: "abc" }, "staff1", deps), /not a photo/);
});

test("choose (S31's 3 boxes): the picked box becomes the brand's library box, replacing a drawn one", async () => {
  const db = world();
  await db.ref("box_library/brands/nike").set(entry("nike-gen", "generated"));
  await db.ref("box_finder/brands/nike").set({ brand: "Nike", state: "ready", at: NOW, candidates: { c1: { url: url("c1"), thumb: url("c1_t"), score: 3 } } });
  await core.boxFind(db, { action: "choose", key: "nike", id: "c1" }, "junid", { now: () => NOW });
  assert.equal(readAt(db.state.root, "box_library/brands/nike").url, url("c1"));
  assert.equal(readAt(db.state.root, "box_library/brands/nike").kind, "photo");
});

// ── the image guard ──────────────────────────────────────────────────────────
test("image guard: words, JSON, an error page, a tiny file are refused; a real JPEG/PNG passes", async () => {
  const words = Buffer.from("**Verifying Instruction Compliance** I've confirmed that the generated visual is ".repeat(40));
  assert.throws(() => guard.assertImageBytes(words, "image/png"), (e) => e.notAnImage && /text/.test(e.message));
  assert.throws(() => guard.assertImageBytes(Buffer.from(JSON.stringify({ error: "x" }).repeat(200)), "image/jpeg"), (e) => e.notAnImage);
  assert.throws(() => guard.assertImageBytes(Buffer.alloc(100), "image/jpeg"), (e) => e.notAnImage);
  assert.throws(() => guard.assertImageBytes(Buffer.alloc(5000, 1), "text/plain"), (e) => e.notAnImage && /declared/.test(e.message));
  const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: "#7a8899" } })
    .composite([{ input: await sharp({ create: { width: 300, height: 200, channels: 3, background: "#c0392b" } }).png().toBuffer(), left: 150, top: 300 }])
    .jpeg().toBuffer();
  assert.equal(guard.assertImageBytes(photo, "image/jpeg"), "image/jpeg");
  const ok = await guard.assertRealImage(photo, { mime: "image/jpeg", sharp });
  assert.equal(ok.width, 600);
});

test("image guard: a rendered page of text is refused; a photo with a white background is not", async () => {
  const lines = Array.from({ length: 18 }, (_, i) => `<text x="40" y="${60 + i * 44}" font-size="30" font-family="Helvetica" fill="#111">I have confirmed that the generated visual line ${i}</text>`).join("");
  const page = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="900"><rect width="1000" height="900" fill="#fff"/>${lines}</svg>`)).png().toBuffer();
  await assert.rejects(guard.assertRealImage(page, { mime: "image/png", sharp, textPage: "refuse" }), (e) => e.notAnImage && /picture of text/.test(e.message));
  // By default the look is advisory (a paid photo is never refused on a guess): kept, flagged, logged.
  const logs = [];
  const kept = await guard.assertRealImage(page, { mime: "image/png", sharp, log: (m) => logs.push(m) });
  assert.equal(kept.textLike, true); assert.equal(logs.length, 1);
  // Architect review: a black shoe with a grey sole on a near-white plate is never refused.
  const shoe = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="900"><rect width="1000" height="900" fill="#fafafa"/><ellipse cx="500" cy="700" rx="360" ry="40" fill="#d8d8d8"/><path d="M180 640 Q260 420 520 430 Q700 440 820 600 L830 660 L180 670 Z" fill="#111"/><rect x="170" y="650" width="670" height="40" rx="18" fill="#9a9a9a"/></svg>`)).jpeg().toBuffer();
  const s1 = await guard.assertRealImage(shoe, { mime: "image/jpeg", sharp });
  assert.equal(s1.type, "image/jpeg");
  // A product on white with colour (a shoe-like orange block with a gradient) passes.
  const product = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="900"><defs><linearGradient id="g"><stop offset="0" stop-color="#f36f21"/><stop offset="1" stop-color="#2050a0"/></linearGradient></defs><rect width="1000" height="900" fill="#fff"/><ellipse cx="500" cy="450" rx="380" ry="200" fill="url(#g)"/></svg>`)).png().toBuffer();
  const ok = await guard.assertRealImage(product, { mime: "image/png", sharp });
  assert.equal(ok.type, "image/png");
});

test("image guard, streaming layer: words or a non-image type are refused; image bytes pass without a decode", () => {
  const words = Buffer.from("**Verifying Instruction Compliance** I've confirmed that the generated visual is right.");
  assert.throws(() => guard.assertNotText(words, "image/png"), (e) => e.notAnImage && e.refusal);
  assert.throws(() => guard.assertNotText(Buffer.alloc(10, 1), "text/plain"), (e) => e.notAnImage);
  assert.doesNotThrow(() => guard.assertNotText(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]), "image/png"));
  assert.doesNotThrow(() => guard.assertNotText(Buffer.from("BBB", "base64"), "image/png"));
});

test("architect review: a drawn box is never pinned to a product or style code; a real photo found later wins", async () => {
  const db = world();
  await db.ref("box_library/brands/john-richmond").set(entry("jr-gen", "generated"));
  await core.boxFind(db, { action: "use", pid: "jr" }, "junid", { now: () => NOW });
  assert.equal(readAt(db.state.root, "box_library/products/jr"), null);
  assert.equal(readAt(db.state.root, "box_library/styles/jr-1001"), null);
  // Even a drawn box already in a product slot loses to a real brand photo.
  await db.ref("box_library/products/jr").set(entry("jr-gen2", "generated"));
  await db.ref("box_library/brands/john-richmond").set(entry("jr-real"));
  const r = await library.resolve(db, "jr");
  assert.equal(r.box.url, url("jr-real")); assert.equal(r.box.from, "brand");
});

test("architect review: upload writes the product, style and brand slots in one update", async () => {
  const db = world();
  const stored = { url: url("up"), thumb: url("up_t"), path: "box_library/john-richmond/up.jpg" };
  await core.boxFind(db, { action: "upload", pid: "jr", data: Buffer.alloc(2000, 7).toString("base64"), forBrand: true }, "staff1", { now: () => NOW, storeUpload: async () => stored });
  for (const p of ["box_library/products/jr", "box_library/styles/jr-1001", "box_library/brands/john-richmond"]) assert.equal(readAt(db.state.root, p).url, stored.url, p);
  assert.equal(readAt(db.state.root, "products/jr/photoBoxUrl"), stored.url);
  assert.equal(readAt(db.state.root, "box_library/brands/john-richmond").by, "staff1");
});

test("CodeRabbit #1131: an explicit pick is this product's box at once; a style slot is its brand's only; canonical style code", async () => {
  const db = world();
  await db.ref("box_library/products/am").set(entry("old", "photo", { key: "nike" }));
  await db.ref("box_finder/brands/nike").set({ brand: "Nike", state: "ready", at: NOW, candidates: { c9: { url: url("c9"), thumb: url("c9_t"), score: 1 } } });
  await core.boxFind(db, { action: "choose", key: "nike", id: "c9", pid: "am" }, "junid", { now: () => NOW });
  assert.equal((await library.resolve(db, "am")).box.url, url("c9"));
  // Another brand with the same style code never gets this brand's style box.
  await db.ref("products/x1").set({ name: "Puma Suede", styleCode: "AJ1285-101" });
  await db.ref("box_library/brands/puma").set(entry("puma"));
  assert.equal((await library.resolve(db, "x1")).box.url, url("puma"));
  // styleCodeNormalised is the slot's key.
  await db.ref("products/am2/styleCodeNormalised").set("ct1685100");
  assert.equal((await library.productOf(db, "am2")).styleCode, "ct1685100");
  // use on a drawn box: not kept, said so.
  await db.ref("box_library/brands/john-richmond").set(entry("jr-gen", "generated"));
  const u = await core.boxFind(db, { action: "use", pid: "jr" }, "junid", { now: () => NOW });
  assert.equal(u.ok, false); assert.equal(u.drawn, true);
});

// S38-BOXFIX (Junid, 7 Dec 2026 19:18): Find box and Upload box on EVERY product that is not clothing, decided by an
// explicit clothing list; the right kind of box per category (a watch box for a watch, never a shoebox).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const core = require("../boxFinder/core.cjs");
const library = require("../boxFinder/library.cjs");
const brands = require("../lib/box-brands.cjs");

const NOW = 1_796_660_000_000;
const url = (n) => `https://firebasestorage.googleapis.com/v0/b/x/o/box_library%2F${n}.jpg?alt=media`;
const entry = (n, kind = "photo", extra = {}) => ({ url: url(n), thumb: url(`${n}_t`), path: `box_library/${n}.jpg`, kind, at: NOW, ...extra });
const kinds = () => import("../lib/box-kinds.mjs");
const world = () => makeFakeDb({
  products: {
    santos: { name: "Cartier Santos watch silver", category: "Accessories", categoryKey: "watches" },
    rb: { name: "Ray-ban Aviator black", category: "Accessories", categoryKey: "sunglasses" },
    sauv: { name: "Dior Sauvage EDP 100ml", category: "Perfume", categoryKey: "perfumes" },
    cap: { name: "New Era LA cap black", category: "Clothing", categoryKey: "fitted-caps" },
    la: { name: "LA cap black", category: "Clothing", categoryKey: "caps-beanies" },
    tee: { name: "Nike tee black", category: "Clothing", categoryKey: "t-shirts" },
    dunk: { name: "Nike Dunk Low Panda", category: "Footwear", categoryKey: "sneakers" },
    bare: { name: "Nike Air Max 90 Michigan" },
  },
});

test("clothing list: clothing has no box buttons; every other category has them, with its own kind", async () => {
  const { boxKindOf, hasBoxTools } = await kinds();
  for (const key of ["t-shirts", "pants", "hoodies", "tracksuits", "soccer-jerseys", "jackets", "shorts", "suits", "underwear", "golf-t-shirts"]) {
    assert.equal(hasBoxTools({ category: "Clothing", categoryKey: key }), false, key);
  }
  const cases = [
    [{ category: "Footwear", categoryKey: "sneakers" }, "shoe"], [{ category: "Footwear", categoryKey: "slides" }, "shoe"],
    [{ category: "Accessories", categoryKey: "watches" }, "watch"], [{ category: "Accessories", categoryKey: "sunglasses" }, "glasses"],
    [{ category: "Perfume", categoryKey: "perfumes" }, "perfume"], [{ category: "Accessories", categoryKey: "bags" }, "bag"],
    [{ category: "Accessories", categoryKey: "belts" }, "belt"], [{ category: "Clothing", categoryKey: "caps-beanies" }, "cap"],
    [{ category: "Clothing", categoryKey: "fitted-caps" }, "cap"], [{ category: "Accessories", categoryKey: "chains-bracelets" }, "jewellery"],
    // A NEW non-clothing category gets the buttons on its own (only the clothing list says no).
    [{ category: "Home", categoryKey: "candles" }, "gift"], [{ category: "Accessories", categoryKey: "keyrings" }, "gift"],
    // Black Friday rows (kind only).
    [{ kind: "watches" }, "watch"], [{ kind: "sunglasses" }, "glasses"], [{ kind: "headwear" }, "cap"], [{ kind: "perfume" }, "perfume"],
    [{ kind: "jewellery" }, "jewellery"], [{ kind: "bags" }, "bag"], [{ kind: "accessories" }, "gift"], [{ kind: "sneakers" }, "shoe"],
  ];
  for (const [r, k] of cases) assert.equal(boxKindOf(r), k, JSON.stringify(r));
  // Architect review: a Footwear category beats the name; a belt bag is a bag; no category at all = a shoe (as before).
  assert.equal(boxKindOf({ category: "Footwear", categoryKey: "new-shoes", name: "Adidas Bag Runner" }), "shoe");
  assert.equal(boxKindOf({ category: "Accessories", categoryKey: "bags", name: "Gucci Belt Bag" }), "bag");
  assert.equal(boxKindOf({ category: "Accessories", categoryKey: "misc", name: "Gucci Belt Bag" }), "bag");
  assert.equal(boxKindOf({ name: "Nike Dunk Low" }), "shoe");
  assert.equal(boxKindOf({ productType: "clothing", name: "Nike tee" }), null);
  // CodeRabbit: the taxonomy gives productType "clothing" to watches too — the category decides.
  assert.equal(boxKindOf({ productType: "clothing", category: "Accessories", categoryKey: "watches" }), "watch");
  for (const key of ["cargo-pants", "baseball-shirts", "bomber-jackets"]) assert.equal(boxKindOf({ category: "Clothing", categoryKey: key }), null, key);
  // Black Friday candidates carry the key as cat; a non-clothing key wins over kind "clothing".
  assert.equal(boxKindOf({ cat: "sneakers", name: "Nike Air Max 90" }), "shoe");
  assert.equal(boxKindOf({ cat: "watches", name: "Rolex Oyster" }), "watch");
  assert.equal(boxKindOf({ kind: "clothing", cat: "candles" }), "gift");
  assert.equal(boxKindOf({ kind: "clothing", cat: "t-shirts" }), null);
  assert.equal(boxKindOf({ kind: "clothing" }), null);
  assert.equal(boxKindOf({ category: "Clothing" }), null);
  assert.equal(boxKindOf({ category: "Clothing", name: "NY fitted cap" }), "cap");
});

test("box keys: a shoe keeps its brand key exactly; every other kind is {brand}--{kind} and fits the key rule", async () => {
  const { boxKeyOf, splitBoxKey } = await kinds();
  assert.equal(boxKeyOf("nike", "shoe"), "nike");
  assert.equal(boxKeyOf("cartier", "watch"), "cartier--watch");
  assert.ok(brands.KEY_RE.test(boxKeyOf("enfants-riches-deprimes", "jewellery")));
  assert.ok(boxKeyOf("enfants-riches-deprimes", "jewellery").length <= 40);
  assert.deepEqual(splitBoxKey("ray-ban--glasses"), { brandKey: "ray-ban", kind: "glasses" });
  assert.deepEqual(splitBoxKey("off-white"), { brandKey: "off-white", kind: "shoe" });
  const a = boxKeyOf("abcdefghijklmnopqrstuvwxyz123456789a", "cap"), b = boxKeyOf("abcdefghijklmnopqrstuvwxyz123456789b", "cap");
  assert.notEqual(a, b); assert.ok(brands.KEY_RE.test(a) && a.length <= 40 && a.endsWith("--cap"));
});

test("watch brands are known: Cartier, Patek Philippe, Audemars Piguet, Rolex", () => {
  assert.equal(brands.brandOf("Cartier Santos silver").key, "cartier");
  assert.equal(brands.brandOf("Patek Nautilus blue").key, "patek-philippe");
  assert.equal(brands.brandOf("AP Royal Oak").key, "audemars-piguet");
  assert.equal(brands.brandOf("Rolex Datejust").key, "rolex");
  assert.equal(brands.brandOf("Micheal kors watch gold").key, "michael-kors");
});

test("Find box on a watch searches for the brand's WATCH box (its own slot, never the shoebox)", async () => {
  const db = world();
  await db.ref("box_library/brands/cartier").set(entry("cartier-shoebox")); // a shoebox under the brand key: never used for the watch
  const v = await core.boxFind(db, { action: "find", pid: "santos" }, "junid", { now: () => NOW });
  assert.equal(v.key, "cartier--watch"); assert.equal(v.state, "finding");
  assert.equal(v.boxKind, "watch"); assert.equal(v.boxLabel, "watch box");
  const job = readAt(db.state.root, "box_finder/queue/cartier--watch");
  assert.equal(job.boxKind, "watch"); assert.equal(job.brand, "Cartier");
  assert.equal(readAt(db.state.root, "box_finder/queue/cartier"), null);
  // The library's watch box answers at once.
  await db.ref("box_library/brands/cartier--watch").set(entry("cartier-watch"));
  const w = await core.boxFind(db, { action: "find", pid: "santos" }, "junid", { now: () => NOW });
  assert.equal(w.state, "found"); assert.equal(w.box.url, url("cartier-watch"));
});

test("glasses, perfume (its fragrance), caps: their own kinds; an unknown cap maker is drawn plain", async () => {
  const db = world();
  assert.equal((await library.productOf(db, "rb")).key, "ray-ban--glasses");
  const p = await library.productOf(db, "sauv");
  assert.equal(p.key, "dior--perfume"); assert.equal(p.model.model, "sauvage");
  assert.equal(library.fragranceOf("dior", "Dior Diorissimo EDP 100ml").model, "diorissimo");
  assert.equal(library.fragranceOf("chanel", "Chanel No 5 EDP 100ml").model, "no-5");
  assert.equal((await library.productOf(db, "cap")).key, "new-era--cap");
  await core.boxFind(db, { action: "generate", pid: "la" }, "junid", { now: () => NOW });
  const g = readAt(db.state.root, "box_library/genQueue/la--cap");
  assert.equal(g.boxKind, "cap"); assert.equal(g.known, false);
});

test("Upload box on a watch with 'use for all Cartier watches': the watch slot, never the brand's shoebox", async () => {
  const db = world();
  const stored = { url: url("up"), thumb: url("up_t"), path: "box_library/cartier--watch/up.jpg" };
  let keyUsed = null;
  const v = await core.boxFind(db, { action: "upload", pid: "santos", data: Buffer.alloc(2000, 7).toString("base64"), forBrand: true }, "staff1", { now: () => NOW, storeUpload: async (b, k) => { keyUsed = k; return stored; } });
  assert.equal(keyUsed, "cartier--watch");
  assert.equal(readAt(db.state.root, "box_library/brands/cartier--watch").url, stored.url);
  assert.equal(readAt(db.state.root, "box_library/brands/cartier"), null);
  assert.equal(readAt(db.state.root, "products/santos/photoBoxUrl"), stored.url);
  assert.equal(v.state, "found");
});

test("SHOES EXACTLY AS BEFORE: a sneaker and a product with no category keep the bare brand key and the old job", async () => {
  const db = world();
  for (const pid of ["dunk", "bare"]) {
    const p = await library.productOf(db, pid);
    assert.equal(p.key, "nike"); assert.equal(p.boxKind, "shoe");
  }
  const v = await core.boxFind(db, { action: "find", pid: "dunk" }, "junid", { now: () => NOW });
  assert.equal(v.key, "nike"); assert.equal(v.boxKind, undefined);
  const job = readAt(db.state.root, "box_finder/queue/nike");
  assert.deepEqual(Object.keys(job).sort(), ["at", "brand", "by"]);
  await core.boxFind(db, { action: "generate", pid: "dunk" }, "junid", { now: () => NOW });
  assert.deepEqual(Object.keys(readAt(db.state.root, "box_library/genQueue/nike")).sort(), ["at", "brand", "by"]);
});

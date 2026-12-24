// The label number on a posted photo, typed into the website's search (Junid, 17 Dec 2026).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { labelCodeOf, labelHit, numberInName, publicResult, search, searchContext } = require("../lib/storefront-search.cjs");

const doc = (d) => ({ price: 1, currency: "ZAR", image: "i", inStock: true, sizes: [], ...d,
  ctx: Object.fromEntries(["name", "title", "colour", "category", "extras", "aliases"].map((f) => [f, searchContext(d[f] ?? "")])) });
const shoe = doc({ name: "Sneaker Nike Air Force 1", title: "Shell White Low", handle: "shell-white-low" });
const nb = doc({ name: "New Balance 574 Grey", title: "Grey Runner 574", handle: "grey-574" });
const near = doc({ name: "Tee 41488", title: "Tee 41488", handle: "tee" });
const docs = { p1: shoe, nb, near };
const tree = {
  "barcodes/00041487": { productId: "p1" }, "products/p1/barcodes/_": "00041487",
  "barcodes/00041490": { productId: "p1", size: "8" },                       // a size's code
  "barcodes/00041500": { productId: "hidden" }, "products/hidden/barcodes/_": "00041500", // not on the website
};
const reads = [];
const find = (q) => labelHit(q, async (p) => { reads.push(p); return tree[p] ?? null; }, (pid) => docs[pid]);

test("the whole number finds its one product, with or without zeros", async () => {
  for (const q of ["41487", "00041487", "#41487", " 41487 "]) assert.equal((await find(q)).doc, shoe);
});
test("part of a number, a size's code, an unpublished product or other text finds nothing", async () => {
  for (const q of ["4148", "1487", "414870", "41490", "41500", "0", "air 41487", "41487x", "123456789", ""]) assert.equal(await find(q), null, q);
});
test("words cost no database read", async () => {
  reads.length = 0; await find("air force"); assert.deepEqual(reads, []);
});
test("a bad id in the index is never read", async () => {
  assert.equal(await labelHit("7", async () => ({ productId: "a/b" }), () => shoe), null);
});
test("the answer carries no brand, true name, code, product id or stock price", async () => {
  const out = publicResult(await find("41487")), text = JSON.stringify(out);
  assert.deepEqual(Object.keys(out).sort(), Object.keys(publicResult({ doc: nb })).sort());
  for (const leak of ["Nike", "Air Force", "41487", "p1", "barcode"]) assert.ok(!text.includes(leak), leak);
  assert.match(text, /Shell White Low/);
});
test("a number never shows a near miss, but a model number in the name still answers", () => {
  const all = Object.values(docs);
  assert.deepEqual(numberInName(search(all, "41487", { limit: 10 }), "41487"), []);
  assert.deepEqual(numberInName(search(all, "574", { limit: 10 }), "574").map((h) => h.doc), [nb]);
});
test("labelCodeOf", () => {
  assert.equal(labelCodeOf("1234567"), "01234567"); assert.equal(labelCodeOf("123456"), "00123456"); assert.equal(labelCodeOf("00000000"), null);
});

// ─── Jamie stock-in (Junid, 6 Dec 2026) ───────────────────────────────────────
// Run: cd functions && node --test test/jamie-stockin.test.cjs
//
// The whole of Jamie's scoped access: create a product through the Add Product
// save itself, or add stock to an existing one as `received` movements; fill a
// MISSING price only; undo by a named adjustment; never delete.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const lib = require("../lib/jamie-stockin.cjs");
const { createProductAs } = require("../createProduct/createProduct.js");

const T0 = 1796550000000;
const seed = () => ({
  locations: { trophy: { id: "trophy", label: "Trophy", kind: "store", sellable: true, active: true } },
  products_meta: { lastSku: 41, lastBarcode: 41 },
});
const deps = (db, extra = {}) => { let t = T0; return { db, now: () => (t += 1), createProductAs, ...extra }; };
const watch = (over = {}) => ({
  ref: lib.refFor("mid-1", 1), location: "trophy", qtys: { _: 3 }, by: "test",
  create: { name: "Casio G-Shock GA-2100-1A1 Black", categoryKey: "watches", styleCode: "GA-2100-1A1", codeSource: "internet", retailPrice: 899 },
  source: { channel: "whatsapp", from: "27813995333", mid: "mid-1" }, ...over,
});

test("a new watch: product made by the Add Product save, one-size, Trophy, received ledger row, logged", async () => {
  const db = makeFakeDb(seed());
  const r = await lib.stockIn(watch(), deps(db));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.action, "created");
  const p = readAt(db.state.root, `products/${r.productId}`);
  assert.equal(p.categoryKey, "watches");
  assert.equal(p.subcategory, "Watches");
  assert.deepEqual(p.sizes, ["_"]);
  assert.equal(p.styleCodeNormalised, "GA21001A1");
  assert.equal(p.retailPrice, 899);
  assert.equal(p.stockPrice, undefined);              // never made up
  assert.ok(p.sku && p.barcode, "sku + barcode assigned");
  assert.ok(p.barcodes && p.barcodes._, "a shop barcode for the one size");
  assert.equal(readAt(db.state.root, `barcodes/${p.barcodes._}/productId`), r.productId);
  assert.equal(readAt(db.state.root, `stock/trophy/${r.productId}/_/qty`), 3);
  const mv = readAt(db.state.root, `stock_movements/${r.received[0].movementId}`);
  assert.equal(mv.type, "received");
  assert.equal(mv.to, "trophy");
  assert.equal(readAt(db.state.root, `style_code_index/GA21001A1/productId`), r.productId);
  const log = readAt(db.state.root, `jamie_stockin_log/${watch().ref}`);
  assert.equal(log.status, "done");
  assert.equal(log.undo.createdProduct, true);
});

test("the same ref twice makes ONE product and one stock-in", async () => {
  const db = makeFakeDb(seed());
  const a = await lib.stockIn(watch(), deps(db));
  const b = await lib.stockIn(watch(), deps(db));
  assert.equal(b.repeated, true);
  assert.equal(a.productId, b.productId);
  assert.equal(readAt(db.state.root, `stock/trophy/${a.productId}/_/qty`), 3);
});

test("a code already held: no new product, the quantity is ADDED to the holder", async () => {
  const db = makeFakeDb(seed());
  const a = await lib.stockIn(watch(), deps(db));
  const b = await lib.stockIn(watch({ ref: lib.refFor("mid-2", 1), qtys: { _: 2 } }), deps(db));
  assert.equal(b.action, "added");
  assert.equal(b.existingBy, "style_code");
  assert.equal(b.productId, a.productId);
  assert.equal(readAt(db.state.root, `stock/trophy/${a.productId}/_/qty`), 5);
  assert.equal(readAt(db.state.root, `stock_movements/${b.received[0].movementId}/type`), "received");
  assert.equal(Object.keys(readAt(db.state.root, "products")).length, 1);
});

test("add to a named product: a size it does not have is refused, nothing written", async () => {
  const db = makeFakeDb({ ...seed(), products: { p1700000000001: { id: "p1700000000001", name: "Shoe", sizes: ["8", "9"] } } });
  const r = await lib.stockIn({ ref: lib.refFor("m", 3), location: "trophy", productId: "p1700000000001", qtys: { 10: 1 }, by: "t" }, deps(db));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "size_not_on_product");
  assert.equal(readAt(db.state.root, "stock"), null);
});

test("unknown location and bad quantities are refused before anything is made", async () => {
  const db = makeFakeDb(seed());
  assert.equal((await lib.stockIn(watch({ location: "mars" }), deps(db))).reason, "unknown_location");
  assert.equal((await lib.stockIn(watch({ qtys: { _: -1 } }), deps(db))).reason, "bad_quantities");
  assert.equal((await lib.stockIn(watch({ qtys: { _: 0 } }), deps(db))).reason, "bad_quantities");
  assert.equal(readAt(db.state.root, "products"), null);
});

test("fillMissingPrice fills an empty price and NEVER changes one that exists", async () => {
  const db = makeFakeDb(seed());
  const a = await lib.stockIn(watch(), deps(db));
  const r = await lib.fillMissingPrice(deps(db), { productId: a.productId, stockPrice: 400, retailPrice: 999 });
  assert.deepEqual(r.set, { stockPrice: 400 });
  assert.deepEqual(r.kept, { retailPrice: 899 });
  assert.equal(readAt(db.state.root, `products/${a.productId}/retailPrice`), 899);
  assert.equal(readAt(db.state.root, `products/${a.productId}/stockPrice`), 400);
});

test("undo takes the stock back off by a named adjustment and deletes nothing", async () => {
  const db = makeFakeDb(seed());
  const a = await lib.stockIn(watch(), deps(db));
  const u = await lib.undoStockIn(deps(db), watch().ref);
  assert.equal(u.ok, true);
  assert.equal(readAt(db.state.root, `stock/trophy/${a.productId}/_/qty`), 0);
  assert.ok(readAt(db.state.root, `products/${a.productId}`), "product stays");
  const mv = readAt(db.state.root, `stock_movements/${u.undone.reversed[0].undoMovementId}`);
  assert.equal(mv.type, "adjustment");
  assert.match(mv.reason, /undo Jamie stock-in/);
  assert.equal((await lib.undoStockIn(deps(db), watch().ref)).already, true);
});

test("undo refuses (does not overdraw) when a unit has already sold", async () => {
  const db = makeFakeDb(seed());
  const a = await lib.stockIn(watch(), deps(db));
  await db.ref(`stock/trophy/${a.productId}/_/qty`).set(1);
  const u = await lib.undoStockIn(deps(db), watch().ref);
  assert.equal(u.ok, false);
  assert.equal(u.undone.refused[0].reason, "insufficient_stock");
  assert.equal(readAt(db.state.root, `stock/trophy/${a.productId}/_/qty`), 1);
});

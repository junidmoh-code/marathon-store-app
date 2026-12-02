// createProduct: the Add Product save, finished on the server. Against the
// in-memory database (null-first transactions, deletes empty containers) and
// the REAL handler + the REAL shared core (the compiled client modules).
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const { _handleCreateProduct } = require("../createProduct/createProduct.js");
const core = require("../createProduct/shared.generated.cjs");

const NOW = Date.parse("2026-12-02T10:00:00Z");
const ISO = new Date(NOW).toISOString();
const KEY = "k_0123456789abcdefghij";
const PID = "p1796205600000";

const world = (extra = {}) => ({
  users: {
    admin1: { displayName: "Sam", permissions: ["product_admin"], stockRole: "admin" },
    nostock: { displayName: "Pat", permissions: ["product_admin"] },
    floor: { displayName: "Lee", permissions: ["store_assistant"], stockRole: "warehouse" },
  },
  locations: { central: { name: "Central" }, hub2: { name: "Hub 2" } },
  products_meta: { lastSku: 3000, lastBarcode: 50000 },
  ...extra,
});
const auth = (uid, token = {}) => ({ uid, token: { firebase: { sign_in_provider: "password" }, ...token } });
const payload = (over = {}) => ({
  key: KEY, productId: PID,
  form: { name: "Nike Air Max 90 White", categoryKey: "sneakers", sizeRun: ["5", "5.5", "6", "7"], photo: "👟", hubs: ["hub1"], stockPrice: "450", retailPrice: "899", hasShoeBoxOption: true, printedBarcode: null },
  intake: null,
  recvLoc: "central",
  recvQtys: { 5: "3", "5.5": "2", 6: "0", 7: "" },
  by: { deviceId: "dev-12345678", personName: "Sam", store: "central" },
  ...over,
});
let ids = 0;
// A real database refuses a key holding . # $ / [ ] — the fake does not, so
// every multi-path write the handler sends is checked here.
const legalKeys = (v, where) => {
  if (!v || typeof v !== "object") return;
  for (const [k, x] of Object.entries(v)) {
    if (!Array.isArray(v)) assert.ok(!/[.#$/[\]]/.test(k) && k !== "", `illegal database key "${k}" under ${where}`);
    legalKeys(x, `${where}/${k}`);
  }
};
const strict = (db) => {
  if (db.__strict) return db;
  db.__strict = true;
  const realRef = db.ref.bind(db);
  db.ref = (path = "") => {
    const r = realRef(path);
    const up = r.update;
    r.update = async (patch) => { for (const [k, v] of Object.entries(patch)) { assert.ok(!/[.#$[\]]/.test(k), `illegal path "${k}"`); legalKeys(v, k); } return up(patch); };
    return r;
  };
  return db;
};
const deps = (db, now = NOW) => ({ db: strict(db), now: () => now, newId: () => `attempt${++ids}` });
const call = (db, data, uid = "admin1", token) => _handleCreateProduct({ auth: auth(uid, token), data }, deps(db));
const rejects = (p, code) => assert.rejects(p, (e) => { assert.equal(e.code, code, e.message); return true; });

test("one call makes the whole product: record, counters, barcodes, identity, stock, ledger", async () => {
  const db = makeFakeDb(world());
  const res = await call(db, payload());
  assert.equal(res.ok, true);
  assert.deepEqual([res.productId, res.sku, res.barcode], [PID, "3001", "00050001"]);
  const root = db.state.root;
  const p = root.products[PID];
  assert.deepEqual(
    { name: p.name, categoryKey: p.categoryKey, category: p.category, subcategory: p.subcategory, productType: p.productType, sizes: p.sizes, sku: p.sku, barcode: p.barcode, hubs: p.hubs, stockPrice: p.stockPrice, retailPrice: p.retailPrice, hasShoeBoxOption: p.hasShoeBoxOption, brand: p.brand },
    { name: "Nike Air Max 90 White", categoryKey: "sneakers", category: "Footwear", subcategory: "Sneakers", productType: "sneaker", sizes: ["5", "5.5", "6", "7"], sku: "3001", barcode: "00050001", hubs: ["hub1"], stockPrice: 450, retailPrice: 899, hasShoeBoxOption: true, brand: "Nike" },
  );
  assert.deepEqual(p.createdBy, { uid: "admin1", deviceId: "dev-12345678", at: NOW });
  assert.equal(p.newArrivalAt, NOW);
  // One counter transaction took the SKU, the product barcode and four size codes.
  assert.deepEqual(root.products_meta, { lastSku: 3001, lastBarcode: 50005 });
  assert.deepEqual(p.barcodes, { 5: "00050002", "5_5": "00050003", 6: "00050004", 7: "00050005" });
  assert.deepEqual(root.barcodes["00050003"], { productId: PID, at: ISO, size: "5.5" });
  assert.equal(root.product_identity[PID].text, "Nike Air Max 90 White");
  // Opening stock: what the shared builder says, which the twin test pins to
  // the client's applyMovement / setCellState.
  const want = core.openingStockUpdates({
    productId: PID, loc: "central", sizes: p.sizes, recvQtys: payload().recvQtys, uid: "admin1", nowIso: ISO,
    by: { deviceId: "dev-12345678", personName: "Sam", atMs: NOW, store: "central" },
    movementIdFor: (s) => core.openingMovementId(PID, s),
  }).updates;
  assert.deepEqual(root.stock.central[PID], {
    5: { qty: 3, v: 0, mv: `np_${PID}_5`, lastType: "received", updatedAt: ISO, updatedBy: "admin1" },
    "5_5": { qty: 2, v: 0, mv: `np_${PID}_5_5`, lastType: "received", updatedAt: ISO, updatedBy: "admin1" },
    6: { qty: 0, v: 0, mv: "seed", lastType: "count", state: "live", updatedAt: ISO, updatedBy: "admin1" },
  });
  for (const [path, v] of Object.entries(want)) if (path.startsWith("stock_movements/")) {
    // RTDB drops the nulls the row was written with; everything else is identical.
    const stored = readAt(root, path);
    const kept = JSON.parse(JSON.stringify(v, (k, x) => (x === null ? undefined : x)));
    assert.deepEqual(stored, kept);
    assert.equal(stored.actor, "admin1");
  }
  assert.equal(Object.keys(root.stock_movements).length, 2);
  assert.deepEqual(res.received, [{ size: "5", added: 3 }, { size: "5.5", added: 2 }]);
  assert.deepEqual(res.seeded, ["6"]);
  assert.deepEqual(res.warnings, []);
  // Nothing outside the product's own nodes was written — no request, no policy, no target.
  assert.deepEqual(Object.keys(root).sort(), ["barcodes", "locations", "product_create_ids", "product_create_keys", "product_identity", "products", "products_meta", "stock", "stock_movements", "users"]);
  assert.deepEqual(root.product_create_ids, { [PID]: KEY });      // the id is claimed by this save's key
});

test("IDEMPOTENT: the same key twice is one product and the same answer", async () => {
  const db = makeFakeDb(world());
  const first = await call(db, payload());
  const before = JSON.stringify(db.state.root);
  const again = await call(db, payload());
  assert.equal(again.repeated, true);
  const { repeated, ...rest } = again; void repeated;
  assert.deepEqual(rest, first);
  assert.equal(JSON.stringify(db.state.root), before, "a repeat writes nothing at all");
  assert.equal(Object.keys(db.state.root.products).length, 1);
  // Even a repeat that changed its mind about the id or the quantities.
  const third = await call(db, payload({ productId: "p1796205699999", recvQtys: { 5: "99" } }));
  assert.equal(third.productId, PID);
  assert.equal(JSON.stringify(db.state.root), before);
});

test("two calls racing on one key: the second is told to wait, and nothing is written twice", async () => {
  let racing = null; let raced = false;
  const db = makeFakeDb(world(), {
    afterWrite: async (path) => {
      if (raced || !String(path).includes("/reserved")) return;
      raced = true;
      racing = call(db, payload()).then(() => "made", (e) => e.code);
      await racing;
    },
  });
  const res = await call(db, payload());
  assert.equal(await racing, "unavailable");
  assert.equal(res.sku, "3001");
  assert.deepEqual(db.state.root.products_meta, { lastSku: 3001, lastBarcode: 50005 });
  assert.equal(Object.keys(db.state.root.products).length, 1);
});

test("a save that dies half-way finishes on the retry with the SAME sku, and no half product in between", async () => {
  let fail = true;
  const db = strict(makeFakeDb(world()));
  // The final multi-path write never lands, once.
  const strictRef = db.ref.bind(db);
  db.ref = (path = "") => {
    const r = strictRef(path);
    if (path === "") { const up = r.update; r.update = async (patch) => { if (fail) { fail = false; throw new Error("socket hang up"); } return up(patch); }; }
    return r;
  };
  await rejects(call(db, payload()), "unavailable");
  assert.equal(db.state.root.products, undefined, "no half-made product");
  assert.equal(db.state.root.stock, undefined);
  assert.equal(db.state.root.product_create_keys[KEY].status, "pending");
  const res = await call(db, payload());
  assert.equal(res.sku, "3001");
  assert.deepEqual(db.state.root.products_meta, { lastSku: 3001, lastBarcode: 50005 }, "the retry reused its reservation");
  assert.equal(db.state.root.product_create_keys[KEY].status, "done");
});

test("only who may open Add Product may call it", async () => {
  const db = makeFakeDb(world());
  const before = JSON.stringify(db.state.root);
  await rejects(call(db, payload(), "floor"), "permission-denied");
  await rejects(call(db, payload(), "stranger"), "permission-denied");
  await rejects(_handleCreateProduct({ auth: null, data: payload() }, deps(db)), "unauthenticated");
  await rejects(_handleCreateProduct({ auth: { uid: "x", token: { firebase: { sign_in_provider: "anonymous" } } }, data: payload() }, deps(db)), "unauthenticated");
  await rejects(call(db, payload(), "stranger", { email: "gunidmoh@gmail.com", email_verified: false }), "permission-denied");
  assert.equal(JSON.stringify(db.state.root), before);
  const ok = await call(db, payload(), "stranger", { email: "gunidmoh@gmail.com", email_verified: true });
  assert.equal(ok.ok, true);
  assert.equal(db.state.root.products[PID].createdBy.uid, "stranger");
});

test("another account cannot reuse someone's key", async () => {
  const db = makeFakeDb(world({ users: { ...world().users, admin2: { permissions: ["product_admin"], stockRole: "admin" } } }));
  await call(db, payload());
  await rejects(call(db, payload(), "admin2"), "permission-denied");
});

test("no stockRole: the product is made, the stock and barcodes are not, and it says so", async () => {
  const db = makeFakeDb(world());
  const res = await call(db, payload(), "nostock");
  const root = db.state.root;
  assert.equal(root.products[PID].sku, "3001");
  assert.equal(root.stock, undefined);
  assert.equal(root.stock_movements, undefined);
  assert.equal(root.barcodes, undefined);
  assert.equal(root.products[PID].barcodes, undefined);
  assert.deepEqual(root.products_meta, { lastSku: 3001, lastBarcode: 50001 });
  assert.deepEqual(res.warnings.map((w) => w.kind).sort(), ["barcodes_not_minted", "stock_not_received"]);
  assert.deepEqual(res.warnings.find((w) => w.kind === "stock_not_received").sizes, ["5×3", "5.5×2"]);
});

test("an unknown receive location never gets stock", async () => {
  const db = makeFakeDb(world());
  const res = await call(db, payload({ recvLoc: "nowhere" }));
  assert.equal(db.state.root.stock, undefined);
  assert.equal(res.warnings[0].reason, "unknown_location");
  assert.equal(db.state.root.products[PID].name, "Nike Air Max 90 White");
});

test("Perfume: no productType, and the printed barcode IS the barcode", async () => {
  const db = makeFakeDb(world());
  const res = await call(db, payload({
    form: { name: "Dior Sauvage 100ml", categoryKey: "perfumes", sizeRun: [], photo: "", hubs: ["hub2"], stockPrice: "", retailPrice: "1200", hasShoeBoxOption: false, printedBarcode: "3348901250146" },
    recvQtys: { _: "6" },
  }));
  const p = db.state.root.products[PID];
  assert.equal("productType" in p, false);
  assert.deepEqual([p.category, p.subcategory, p.sizes], ["Perfume", "Perfume", ["_"]]);
  assert.equal(p.printedBarcode, "3348901250146");
  assert.equal(res.printedBarcode, "3348901250146");
  assert.deepEqual(db.state.root.barcodes["3348901250146"], { productId: PID, at: ISO, size: "_" });
  assert.equal(p.barcodes, undefined, "no shop code minted beside a printed one");
  assert.deepEqual(db.state.root.products_meta, { lastSku: 3001, lastBarcode: 50001 });
  assert.equal(db.state.root.stock.central[PID]._.qty, 6);
});

test("a printed barcode that is someone else's is not taken: a shop code is minted and it says so", async () => {
  const db = makeFakeDb(world({ products: { other: { id: "other", name: "Other" } }, barcodes: { "3348901250146": { productId: "other", at: "x", size: "_" } } }));
  const res = await call(db, payload({
    form: { name: "Dior Sauvage 100ml", categoryKey: "perfumes", sizeRun: [], photo: "", hubs: ["hub2"], stockPrice: "", retailPrice: "1200", hasShoeBoxOption: false, printedBarcode: "3348901250146" },
    recvQtys: { _: "6" },
  }));
  const root = db.state.root;
  assert.equal(root.barcodes["3348901250146"].productId, "other");
  assert.equal(root.products[PID].printedBarcode, undefined);
  assert.deepEqual(root.products[PID].barcodes, { _: "00050002" });
  assert.deepEqual(root.barcodes["00050002"], { productId: PID, at: ISO, size: "_" });   // as ensureBarcodes writes a one-size code
  assert.deepEqual(res.barcodes, [{ size: "_", code: "00050002" }]);
  assert.deepEqual(res.warnings, [{ kind: "printed_barcode_not_attached", code: "3348901250146", reason: "conflict", otherProductId: "other" }]);
});

test("style code: claimed when free; someone else's claim is never overwritten", async () => {
  const intake = { styleCode: "CW2288-111", styleCodeSource: "label", styleCodeFetchedAt: NOW - 5 };
  const db = makeFakeDb(world());
  await call(db, payload({ intake }));
  const p = db.state.root.products[PID];
  assert.deepEqual([p.styleCode, p.styleCodeNormalised, p.styleCodeSource, p.styleCodeConfirmedBy], ["CW2288-111", "CW2288111", "label", "admin1"]);
  assert.deepEqual(db.state.root.style_code_index.CW2288111, { productId: PID, claimedAt: NOW, claimedBy: "admin1" });

  const theirs = { productId: "other", claimedAt: 5, claimedBy: "u9" };
  const db2 = makeFakeDb(world({ style_code_index: { CW2288111: theirs } }));
  const res = await call(db2, payload({ intake }));
  assert.deepEqual(db2.state.root.style_code_index.CW2288111, theirs);
  assert.deepEqual(res.warnings, [{ kind: "style_code_taken", code: "CW2288111", productId: "other" }]);
  assert.equal(db2.state.root.products[PID].styleCodeNormalised, "CW2288111");
});

test("an exemption is stamped with the caller, never a uid from the phone", async () => {
  const db = makeFakeDb(world());
  await call(db, payload({ intake: { exempt: { reason: "no_label", by: "someone-else", at: 123 } } }));
  const p = db.state.root.products[PID];
  assert.deepEqual([p.styleCodeExempt, p.styleCodeExemptReason, p.styleCodeExemptBy, p.styleCodeExemptAt], [true, "no_label", "admin1", NOW]);   // the time is the server's too
});

test("a product id already in use is refused untouched, and the key is free to try another id", async () => {
  const db = makeFakeDb(world({ products: { [PID]: { id: PID, name: "Already here", sku: "0007" } } }));
  await assert.rejects(call(db, payload()), (e) => e.code === "already-exists" && e.details && e.details.kind === "id-taken");
  assert.deepEqual(db.state.root.products[PID], { id: PID, name: "Already here", sku: "0007" });
  assert.equal(db.state.root.product_create_keys, undefined);
  assert.deepEqual(db.state.root.products_meta, { lastSku: 3000, lastBarcode: 50000 });
  const res = await call(db, payload({ productId: "p1796205600001" }));
  assert.equal(res.productId, "p1796205600001");
});

test("bad input is rejected before anything is reserved", async () => {
  const db = makeFakeDb(world());
  const before = JSON.stringify(db.state.root);
  await rejects(call(db, payload({ key: "short" })), "invalid-argument");
  await rejects(call(db, payload({ productId: "../products" })), "invalid-argument");
  await rejects(call(db, payload({ form: { ...payload().form, name: "   " } })), "invalid-argument");
  await rejects(call(db, payload({ recvLoc: "a/b" })), "invalid-argument");
  assert.equal(JSON.stringify(db.state.root), before);
  await rejects(call(db, payload({ form: { ...payload().form, categoryKey: "no-such-category" } })), "failed-precondition");
  assert.deepEqual(db.state.root.products_meta, { lastSku: 3000, lastBarcode: 50000 });
  assert.equal(db.state.root.products, undefined);
  await rejects(call(db, payload({ form: { ...payload().form, sizeRun: [] } })), "failed-precondition");
});

test("exhausted counters refuse the save instead of wrapping", async () => {
  const db = makeFakeDb(world({ products_meta: { lastSku: 9999, lastBarcode: 5 } }));
  await assert.rejects(call(db, payload()), (e) => e.code === "resource-exhausted" && e.details && e.details.kind === "counters-exhausted");
  assert.equal(db.state.root.products, undefined);
  assert.deepEqual(db.state.root.products_meta, { lastSku: 9999, lastBarcode: 5 });
});

test("two phones, two keys, the SAME product id at the same moment: one product, the other is told to pick another id", async () => {
  const db = makeFakeDb(world());
  const KEY2 = "k_zzzzzzzzzzzzzzzzzzzz";
  const [a, b] = await Promise.allSettled([
    call(db, payload({ form: { ...payload().form, name: "First" } })),
    call(db, payload({ key: KEY2, form: { ...payload().form, name: "Second" } }), "admin1"),
  ]);
  const won = [a, b].filter((r) => r.status === "fulfilled");
  const lost = [a, b].filter((r) => r.status === "rejected");
  assert.equal(won.length, 1);
  assert.equal(lost.length, 1);
  assert.equal(lost[0].reason.code, "already-exists");
  assert.equal(lost[0].reason.details.kind, "id-taken");
  // exactly one SKU was taken, and the product standing is the winner's, whole
  assert.equal(db.state.root.products_meta.lastSku, 3001);
  assert.equal(Object.keys(db.state.root.products).length, 1);
  assert.equal(db.state.root.products[PID].sku, won[0].value.sku);
  // the loser's key is free: it lands under a new id as a second product
  const loserKey = a.status === "rejected" ? KEY : KEY2;
  const again = await call(db, payload({ key: loserKey, productId: "p1796205600009" }));
  assert.equal(again.productId, "p1796205600009");
  assert.equal(Object.keys(db.state.root.products).length, 2);
});

test("a label-read time from the future is brought back to now", async () => {
  const db = makeFakeDb(world());
  await call(db, payload({ intake: { styleCode: "AB1234-001", styleCodeSource: "label", styleCodeFetchedAt: NOW + 9e9 } }));
  const p = db.state.root.products[PID];
  assert.equal(p.styleCodeFetchedAt, NOW);
});

test("two products saved in the same moment with the SAME printed barcode: one gets it, the other gets a shop code and is told", async () => {
  const db = makeFakeDb(world());
  const perfume = (name) => ({ name, categoryKey: "perfumes", sizeRun: [], photo: "", hubs: ["hub2"], stockPrice: "", retailPrice: "1200", hasShoeBoxOption: false, printedBarcode: "3348901250146" });
  const PID2 = "p1796205600777";
  const [a, b] = await Promise.all([
    call(db, payload({ form: perfume("Sauvage A"), recvQtys: { _: "1" } })),
    call(db, payload({ key: "k_yyyyyyyyyyyyyyyyyyyy", productId: PID2, form: perfume("Sauvage B"), recvQtys: { _: "1" } })),
  ]);
  const root = db.state.root;
  const owner = root.barcodes["3348901250146"].productId;
  assert.ok(owner === PID || owner === PID2);
  const [win, lose] = owner === PID ? [a, b] : [b, a];
  const loserId = owner === PID ? PID2 : PID;
  assert.equal(win.printedBarcode, "3348901250146");
  assert.equal(root.products[owner].printedBarcode, "3348901250146");
  assert.equal(root.products[loserId].printedBarcode, undefined);
  assert.equal(lose.warnings.some((w) => w.kind === "printed_barcode_not_attached" && w.otherProductId === owner), true);
  const shop = root.products[loserId].barcodes._;
  assert.equal(root.barcodes[shop].productId, loserId);          // and it still has a barcode that scans
});

test("no stockRole: no style-code claim either — the rules would have refused the form's", async () => {
  const db = makeFakeDb(world());
  await call(db, payload({ intake: { styleCode: "CW2288-111", styleCodeSource: "label", styleCodeFetchedAt: NOW - 5 } }), "nostock");
  assert.equal(db.state.root.style_code_index, undefined);
  assert.equal(db.state.root.products[PID].styleCodeNormalised, "CW2288111");
});

test("a quantity typed with leading zeros keeps its value", async () => {
  const db = makeFakeDb(world());
  await call(db, payload({ recvQtys: { 5: "000000005" } }));
  assert.equal(db.state.root.stock.central[PID]["5"].qty, 5);
});

test("no stockRole, and the style code is another product's: no claim is written, but they are told whose it is", async () => {
  const theirs = { productId: "other", claimedAt: 5, claimedBy: "u9" };
  const db = makeFakeDb(world({ style_code_index: { CW2288111: theirs } }));
  const res = await call(db, payload({ intake: { styleCode: "CW2288-111", styleCodeSource: "label", styleCodeFetchedAt: NOW - 5 } }), "nostock");
  assert.deepEqual(db.state.root.style_code_index.CW2288111, theirs);
  assert.equal(res.warnings.some((w) => w.kind === "style_code_taken" && w.productId === "other"), true);
});

test("a quantity too large to be real is refused, never changed to another number", async () => {
  const db = makeFakeDb(world());
  await rejects(call(db, payload({ recvQtys: { 5: "150000000" } })), "invalid-argument");
  await rejects(call(db, payload({ recvQtys: { 5: "0000000000000005000000000" } })), "invalid-argument");
  assert.equal(db.state.root.products, undefined);
  await call(db, payload({ recvQtys: { 5: "0000000000000005" } }));
  assert.equal(db.state.root.stock.central[PID]["5"].qty, 5);
});

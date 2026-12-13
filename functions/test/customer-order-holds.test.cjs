// ─── Store customer orders reserve their unit (S76-WEBSTOCK, Junid 13 Dec 2026) ───
// Run: cd functions && node --test test/customer-order-holds.test.cjs
// Against the fake RTDB that deletes empty children the way the real one does (helpers/fake-rtdb.cjs).

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const L = require("../lib/customer-order-holds.cjs");
const { _syncOrderHold: sync } = require("../customerOrderHolds/index.cjs");

const T0 = Date.parse("2026-12-13T10:00:00Z");
const CREATED = "2026-12-13T09:58:00.000Z";
const KEY = `o042_${Date.parse(CREATED)}`;
const deps = (over = {}) => ({ nowMs: T0, ...over });
const order = (over = {}) => ({
  id: "042", productId: "dunk", size: "9.5", sentSize: null, customerName: "Thandi", customerPhone: "0821234567",
  hub: "hub2", placedAtHub: "hub2", destShop: "trophy", status: "incoming", createdAt: CREATED, ...over,
});
const world = (o = order(), extra = {}) => makeFakeDb({
  orders: { "042": o },
  locations: { hub1: { name: "Hub 1" }, hub2: { name: "Hub 2" }, trophy: { name: "Trophy" }, "marathon-pe": { name: "PE" } },
  products: { dunk: { categoryKey: "sneakers" }, tee: { category: "Clothing" } },
  shopify_publish: { dunk: { state: "live", liveState: "on" }, tee: { state: "live", liveState: "on" } },
  ...extra,
});
const hold = (db, pid = "dunk", sk = "9_5") => readAt(db.state.root, `customer_order_holds/${pid}/${sk}/${KEY}`);
const idx = (db) => readAt(db.state.root, "customer_order_holds_index/042");

test("placed → the unit at the source hub is held, with the website hold's row shape", async () => {
  const db = world();
  const r = await sync(db, "042", deps());
  assert.equal(r.changed, true);
  assert.deepEqual(hold(db), { qty: 1, ref: "#042", locs: { hub2: 1 }, at: T0, kind: "store_order", orderId: "042", createdAt: CREATED, status: "incoming" });
  assert.deepEqual(idx(db), { pid: "dunk", sizeKey: "9_5", holdKey: KEY });
});

test("a second pass with nothing changed writes nothing", async () => {
  const db = world();
  await sync(db, "042", deps());
  const r = await sync(db, "042", deps({ nowMs: T0 + 5000 }));
  assert.equal(r.changed, false);
  assert.equal(hold(db).at, T0);
});

test("sent: a sneaker stays held at its hub (it is booked there until the till sells it)", async () => {
  const db = world(order({ status: "ready", sentSize: "9.5" }));
  await sync(db, "042", deps());
  assert.deepEqual(hold(db).locs, { hub2: 1 });
  assert.equal(hold(db).status, "ready");
});

test("sent: clothing was transferred to the shop on Send, so the hold moves to the shop", async () => {
  const db = world(order({ productId: "tee", size: "M", status: "ready" }));
  await sync(db, "042", deps());
  assert.deepEqual(hold(db, "tee", "M").locs, { trophy: 1 });
});

test("sent but the transfer failed: still held at the hub", async () => {
  const db = world(order({ productId: "tee", size: "M", status: "ready", transferFailed: "no_route" }));
  await sync(db, "042", deps());
  assert.deepEqual(hold(db, "tee", "M").locs, { hub2: 1 });
});

for (const status of ["collected", "out_of_stock", "cancelled"]) {
  test(`${status} → released, and the empty nodes are gone (RTDB deletes empty children)`, async () => {
    const db = world();
    await sync(db, "042", deps());
    await db.ref("orders/042/status").set(status);
    await sync(db, "042", deps());
    assert.equal(hold(db), null);
    assert.equal(idx(db), null);
    assert.equal(readAt(db.state.root, "customer_order_holds"), null);
  });
}

test("rejected by Hub 2, then pointed at Hub 1 again → re-reserved at Hub 1", async () => {
  const db = world();
  await sync(db, "042", deps());
  await db.ref("orders/042").update({ status: "out_of_stock" });
  await sync(db, "042", deps());
  assert.equal(hold(db), null);
  await db.ref("orders/042").update({ status: "incoming", hub: "hub1", placedAtHub: "hub1" });
  await sync(db, "042", deps({ nowMs: T0 + 9e5 }));
  assert.deepEqual(hold(db).locs, { hub1: 1 });
});

test("a recycled id (a new order #042 the next day) replaces the old row, never leaves it behind", async () => {
  const db = world();
  await sync(db, "042", deps());
  const next = order({ productId: "tee", size: "L", createdAt: "2026-12-14T08:00:00.000Z" });
  await db.ref("orders/042").set(next);
  await sync(db, "042", deps());
  assert.equal(hold(db), null);
  const k2 = `o042_${Date.parse(next.createdAt)}`;
  assert.deepEqual(readAt(db.state.root, `customer_order_holds/tee/L/${k2}`).locs, { hub2: 1 });
  assert.equal(readAt(db.state.root, "customer_order_holds/dunk"), null);
});

test("the order deleted → released", async () => {
  const db = world();
  await sync(db, "042", deps());
  await db.ref("orders/042").set(null);
  await sync(db, "042", deps());
  assert.equal(idx(db), null);
  assert.equal(readAt(db.state.root, "customer_order_holds"), null);
});

test("the switch off → released; on again → held again", async () => {
  const db = world();
  await sync(db, "042", deps());
  await db.ref("config/onlineOrders/customerHoldsOff").set(true);
  await sync(db, "042", deps());
  assert.equal(hold(db), null);
  await db.ref("config/onlineOrders/customerHoldsOff").set(null);
  await sync(db, "042", deps());
  assert.ok(hold(db));
});

test("the website listing is left alone: no Shopify dirty mark (S76-RESERVE-SHIP)", async () => {
  const db = world();
  await sync(db, "042", deps());
  assert.ok(hold(db));
  assert.equal(readAt(db.state.root, "shopify_inventory_dirty"), null);
});

test("never held: refill rows, shadow rows, website hub units, display orders, no customer, hubC", async () => {
  const cases = [
    ["R123-1", order()],
    ["RP001-1", order()],          // Pine refill line (architect review, S76)
    ["RC014-2", order()],          // Concrete refill line
    ["048", order({ customerName: "Shop Refill" })],
    ["SHDW-9", order()],
    ["QGZ", order({ channel: "online", onlineOrderId: "o1" })],
    ["043", order({ requestDisplayPartner: true })],
    ["044", order({ displayPairRequest: true })],
    ["045", order({ requestDisplay: true })],
    ["046", order({ customerName: null, customerPhone: null, customerId: null })],
    ["047", order({ hub: "hubC", placedAtHub: "hubC" })],
  ];
  for (const [id, o] of cases) {
    const db = makeFakeDb({ orders: { [id]: o }, locations: { hub2: {} } });
    await sync(db, id, deps());
    assert.equal(readAt(db.state.root, "customer_order_holds"), null, id);
  }
});

test("holdFor: coming tomorrow still holds at the source", () => {
  const h = L.holdFor("042", order({ status: "coming_tomorrow" }), { isStockLocation: () => true });
  assert.deepEqual(h, { pid: "dunk", sizeKey: "9_5", loc: "hub2", qty: 1, status: "coming_tomorrow" });
});

test("holdFingerprint: a write to an unrelated field changes nothing", () => {
  assert.equal(L.holdFingerprint(order()), L.holdFingerprint({ ...order(), updatedAt: "x", note: "y" }));
  assert.notEqual(L.holdFingerprint(order()), L.holdFingerprint(order({ status: "ready" })));
});

test("the footwear rule is the store app's, exactly (src/utils/footwearLine.js)", async () => {
  const { isFootwearLine } = await import("../../src/utils/footwearLine.js");
  const products = [null, { categoryKey: "sneakers" }, { categoryKey: "tees" }, { category: "Footwear" }, { category: "Clothing" }, { categoryKey: " kids-shoes " }];
  const sizes = ["9", "9.5", "9_5", "M", "XXL", "3XL", "_", "", null, 28, "Free Size"];
  for (const p of products) for (const s of sizes) assert.equal(L.isFootwearLine(p, s), isFootwearLine(p, s), JSON.stringify([p, s]));
});

test("stockSizeKey is the store app's", async () => {
  const { stockSizeKey } = await import("../../src/utils/sizeKey.js");
  for (const s of ["9.5", "M", null, "", "Free Size", "one size", 10]) assert.equal(L.stockSizeKey(s), stockSizeKey(s), String(s));
});

test("customer orders with a store prefix still hold (P001 Pine, C001 Concrete)", () => {
  assert.equal(L.orderIdHoldable("P001"), true);
  assert.equal(L.orderIdHoldable("C014"), true);
  assert.equal(L.orderIdHoldable("RP001-1"), false);
});

test("two overlapping syncs of one order never strand an unindexed row (CodeRabbit, #1203)", async () => {
  const db = world();
  // A syncs the order as it was (dunk); before A swaps the index, the order changes to another size and B syncs it.
  const before = JSON.parse(JSON.stringify(readAt(db.state.root, "orders/042")));
  await sync(db, "042", deps());
  const firstIdx = idx(db);
  await db.ref("orders/042").update({ size: "10" });
  await sync(db, "042", deps());
  const secondIdx = idx(db);
  assert.notDeepEqual(secondIdx, firstIdx);
  // Replay A's stale plan on top (its prevIndex was null): the row it writes must be deleted again, not stranded.
  const { _applyPlan } = require("../customerOrderHolds/index.cjs");
  const stalePlan = L.planHold({ orderId: "042", order: before, hold: L.holdFor("042", before, { isStockLocation: () => true }), prevIndex: null, nowMs: 1 });
  await _applyPlan(db, "042", stalePlan.updates);
  // B's plan then runs again (its order still says size 10) and settles it.
  await sync(db, "042", deps());
  const cells = readAt(db.state.root, "customer_order_holds/dunk") || {};
  const rows = Object.values(cells).flatMap((c) => Object.keys(c));
  assert.equal(rows.length, 1, `one row only, got ${JSON.stringify(cells)}`);
});

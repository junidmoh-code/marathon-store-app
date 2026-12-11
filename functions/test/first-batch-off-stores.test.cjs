// ─── firstBatchOffStores (Junid, 5 Dec 2026, S27-HUBMOVE) ───────────────────
// "Marathon PE and Trophy request clothing ONLY from Hub 2 … no first batch
// goes straight to Marathon PE or Trophy any more." With
// /config/refillEngine/firstBatchOffStores/{shop} === true the REAL trigger
// core treats that shop's first-batch row exactly as the path-OFF backstop:
// open + untouched → Hub 2 seeded, row withdrawn with a reason; started rows
// keep their follow-through. A shop not named keeps the path as it is.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const { processFirstBatchRequest, PATH_OFF_REASON, firstBatchOffFor, FIRST_BATCH_OFF_KEY } = require("../lib/first-batch.cjs");

const T1 = "2026-12-05T13:00:00.000Z";
const CONFIG = {
  enabled: true, mode: { hub2: "live", trophy: "live", "marathon-pe": "live" },
  routes: { hub1: "central", hub2: "central", trophy: "hub2", "marathon-pe": "hub2" },
  ruleBasedTargets: true, maxUnitsPerIntent: 20, maxIntentsPerRun: 200, staleIntentHours: 48,
  defaultRunByStore: { hub2: { M: 3 }, trophy: { M: 2 }, "marathon-pe": { M: 2 } },
};
const cell = (qty) => ({ qty, v: 1, mv: "m", lastType: "received" });
const seed = () => ({ qty: 0, v: 0, mv: "seed", lastType: "count", state: "live" });
const shopRow = (store, over = {}) => ({
  productId: "p1", size: "M", qty: 2, requestingLocation: store, status: "open", createdAt: "2026-12-05T12:00:00.000Z",
  createdFrom: { firstBatch: true, solveId: "fb_p1_1", source: "central", store, hub: "hub2" }, ...over,
});
const world = (rr, off) => makeFakeDb({
  config: { refillEngine: { ...CONFIG, ...(off ? { [FIRST_BATCH_OFF_KEY]: off } : {}) } },
  products: { p1: { id: "p1", name: "Tee", productType: "clothing", category: "Clothing", subcategory: "T-Shirts", categoryKey: "t-shirts", sizes: ["M"] } },
  stock: { central: { p1: { M: cell(5) } }, [rr.requestingLocation]: { p1: { M: seed() } } },
  refill_requests: { r1: rr },
});

for (const store of ["marathon-pe", "trophy"]) {
  test(`${store} switched off: an open untouched first-batch row is withdrawn, Hub 2 seeded, nothing requested from Central`, async () => {
    const db = world(shopRow(store), { "marathon-pe": true, trophy: true });
    const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
    assert.equal(res.withdrawn, true);
    const r = db.state.root.refill_requests.r1;
    assert.equal(r.status, "cancelled");
    assert.equal(r.cancelReason, PATH_OFF_REASON);
    assert.equal(db.state.root.stock.hub2.p1.M.qty, 0);
    assert.equal(db.state.root.stock.central.p1.M.qty, 5);
    assert.equal(Object.keys(db.state.root.refill_requests).length, 1);
  });
}

test("a row Central already started on keeps its follow-through even when the shop is switched off", async () => {
  const db = world(shopRow("trophy", { qty: 1, sentQty: 1 }), { trophy: true });
  const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  assert.notEqual(db.state.root.refill_requests.r1.cancelReason, PATH_OFF_REASON);
  assert.notEqual(res.withdrawn, true);
});

test("a shop NOT named keeps the path: no withdrawal", async () => {
  const db = world(shopRow("trophy"), { "marathon-pe": true });
  const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  assert.notEqual(res.withdrawn, true);
  assert.equal(db.state.root.refill_requests.r1.status, "open");
});

test("only the value true counts", () => {
  for (const [off, store, want] of [[{ trophy: true }, "trophy", true], [{ trophy: "true" }, "trophy", false], [null, "trophy", false], [{ trophy: true }, "marathon-pe", false], [{ trophy: true }, "", false]]) {
    assert.equal(firstBatchOffFor(off, store), want);
  }
});

test("a central-fed entry for a switched-off shop does not reopen Central → shop: the row is still withdrawn", async () => {
  const db = makeFakeDb({
    config: { refillEngine: { ...CONFIG, centralFedClothing: { trophy: 4 }, [FIRST_BATCH_OFF_KEY]: { trophy: true } } },
    products: { p1: { id: "p1", name: "Tee", productType: "clothing", category: "Clothing", subcategory: "T-Shirts", categoryKey: "t-shirts", sizes: ["M"] } },
    stock: { central: { p1: { M: cell(5) } }, trophy: { p1: { M: seed() } } },
    refill_requests: { r1: shopRow("trophy") },
  });
  const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  assert.equal(res.withdrawn, true);
  assert.equal(db.state.root.refill_requests.r1.cancelReason, PATH_OFF_REASON);
});

// ─── S66 (Junid 10 Dec 2026 22:29): new stock at intake goes to the shop first ──
const intakeRow = (store, over = {}) => shopRow(store, {
  createdFrom: { firstBatch: true, solveId: "in_p1", source: "central", store, hub: "hub2", via: "missing_products_solve", intake: true },
  ...over,
});
const intakeWorld = (rr, markId, mark = { pid: "p1", loc: rr.requestingLocation }) => {
  const db = world(rr, { "marathon-pe": true, trophy: true });
  // a staff-forgeable /settings record alone proves nothing
  db.state.root.settings = { autosolve: { intake: { p1: { done: { [rr.requestingLocation]: { M: { qty: 2, requestId: "r1" } } } } } } };
  if (markId) db.state.root.refill_engine = { ...(db.state.root.refill_engine || {}), autosolve: { intakeRows: { [markId]: mark } } };
  return db;
};
for (const store of ["marathon-pe", "trophy"]) {
  test(`${store} switched off: the intake auto-solve's own row is NOT withdrawn (shop first, straight from Central)`, async () => {
    const db = intakeWorld(intakeRow(store), "r1");
    const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
    assert.notEqual(res.withdrawn, true);
    assert.equal(db.state.root.refill_requests.r1.status, "open");
    assert.notEqual(db.state.root.refill_requests.r1.cancelReason, PATH_OFF_REASON);
  });
}
test("a row CLAIMING to be intake, with a forged /settings record but no server marker, is still withdrawn", async () => {
  const db = intakeWorld(intakeRow("trophy"), null);
  const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  assert.equal(res.withdrawn, true);
  assert.equal(db.state.root.refill_requests.r1.cancelReason, PATH_OFF_REASON);
});
test("an intake row with the wrong solveId is still withdrawn", async () => {
  const db = intakeWorld(intakeRow("trophy", { createdFrom: { firstBatch: true, solveId: "fb_p1_1", source: "central", store: "trophy", hub: "hub2", intake: true } }), "r1");
  const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  assert.equal(res.withdrawn, true);
});
test("a server marker for another shop does not let the row through", async () => {
  const db = intakeWorld(intakeRow("trophy"), "r1", { pid: "p1", loc: "marathon-pe" });
  const res = await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  assert.equal(res.withdrawn, true);
});

// ─── S66 corrections (Junid 11 Dec 2026 07:19 §1): Hub 2 gets up to ITS OWN policy ──
// After the shop and the Concrete side, Hub 2 takes what is left only up to
// its own policy; anything beyond stays at Central.
const capWorld = ({ centralAfterShop, concreteOpen }) => {
  const rr = intakeRow("marathon-pe", { qty: 10, status: "fulfilled", resolvedAt: T1 });
  const db = makeFakeDb({
    config: { refillEngine: { ...CONFIG, routes: { ...CONFIG.routes, concrete: "central" }, defaultRunByStore: { ...CONFIG.defaultRunByStore, hub2: { M: 10 } }, [FIRST_BATCH_OFF_KEY]: { "marathon-pe": true, trophy: true } } },
    products: { p1: { id: "p1", name: "Tee", productType: "clothing", category: "Clothing", subcategory: "T-Shirts", categoryKey: "t-shirts", sizes: ["M"] } },
    stock: { central: { p1: { M: cell(centralAfterShop) } }, "marathon-pe": { p1: { M: cell(10) } }, concrete: { p1: { M: seed() } } },
    refill_requests: { r1: rr, rc: { productId: "p1", size: "M", qty: concreteOpen, requestingLocation: "concrete", status: "open", createdAt: "2026-12-05T12:00:00.000Z" } },
    refill_engine: { autosolve: { intakeRows: { r1: { pid: "p1", loc: "marathon-pe" } } }, open: { concrete: { p1: { M: { refillId: "rc", qty: concreteOpen, source: "central", runId: "fb_x" } } } } },
  });
  return db;
};
const legOf = (db) => Object.values(db.state.root.refill_requests).filter((r) => r.requestingLocation === "hub2");

test("200 arrive, Marathon 10, Concrete 10, Hub 2 policy 10: Hub 2 gets 10, 170 stay at Central", async () => {
  const db = capWorld({ centralAfterShop: 190, concreteOpen: 10 });
  await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  const legs = legOf(db);
  assert.equal(legs.length, 1);
  assert.equal(legs[0].qty, 10, "never above Hub 2's own policy");
  assert.equal(db.state.root.stock.central.p1.M.qty, 190, "requests reserve, they never move stock");
  assert.equal(190 - 10 - legs[0].qty, 170, "unreserved remainder left at Central");
});

test("25 arrive, Marathon 10, Concrete 10: Hub 2 gets the 5 left (below its policy, so all of it)", async () => {
  const db = capWorld({ centralAfterShop: 15, concreteOpen: 10 });
  await processFirstBatchRequest({ db, requestId: "r1", nowIso: T1 });
  const legs = legOf(db);
  assert.equal(legs.length, 1);
  assert.equal(legs[0].qty, 5, "Concrete's 10 are held back for Concrete");
});

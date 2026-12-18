// ─── Stale website holds release by themselves (S115-RESERVED) ───
// Run: cd functions && FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9 node --test test/online-reservation-release.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const L = require("../lib/online-reservation-release.cjs");
const { _releaseOrder: release } = require("../onlineReservationRelease/index.cjs");

const deps = { timestamp: 1234, increment: (n) => ({ inc: n }) };
const ROW = { at: 1, locs: { hub1: 1 }, qty: 1, ref: "#3678" };
const world = (status = "cancelled", rows = {}) => makeFakeDb({
  online_orders: { "3678": { status, lines: [{ pid: "p1", size: "4", qty: 1 }, { pid: "p1", size: "4", qty: 1 }, { pid: "p2", size: "5.5", qty: 1 }] } },
  online_reservations: { p1: { "4": { "3678": ROW, other: { qty: 1, locs: { hub1: 1 } } } }, p2: { "5_5": { "3678": { ...ROW, ...rows } } } },
});
const at = (db, p) => readAt(db.state.root, p);

test("pure: distinct cells, terminal statuses, ids", () => {
  assert.deepEqual(L.cellsOfOrder({ lines: [{ pid: "p1", size: "4" }, { pid: "p1", size: "4" }, { pid: "p2", size: "5.5" }, { pid: "bad/x", size: "4" }] }),
    [{ pid: "p1", sizeKey: "4" }, { pid: "p2", sizeKey: "5_5" }]);
  assert.deepEqual(L.TERMINAL, ["cancelled", "closed", "fulfilled_elsewhere"]);
  assert.equal(L.isTerminalStatus("packed"), false);
  assert.equal(L.orderIdOk("3678"), true);
  assert.equal(L.orderIdOk("a/b"), false);
  assert.equal(L.orderIdOk(""), false);
});

test("pure: a row with out units is kept", () => {
  const plan = L.planRelease({ status: "closed", lines: [{ pid: "p1", size: "4" }, { pid: "p2", size: "5" }] }, { "p1/4": ROW, "p2/5": { ...ROW, out: 1 } });
  assert.deepEqual(plan.remove.map((r) => r.pid), ["p1"]);
  assert.deepEqual(plan.keep, [{ pid: "p2", sizeKey: "5", why: "out" }]);
  assert.deepEqual(L.planRelease({ status: "packed", lines: [{ pid: "p1", size: "4" }] }, { "p1/4": ROW }), { remove: [], keep: [] });
});

for (const st of ["cancelled", "closed", "fulfilled_elsewhere"]) {
  test(`${st}: rows removed, undo record written, website count bumped, other holds untouched`, async () => {
    const db = world(st);
    const r = await release(db, "3678", deps);
    assert.equal(r.released.length, 2);
    assert.equal(at(db, "online_reservations/p1/4/3678"), null);
    assert.equal(at(db, "online_reservations/p2/5_5/3678"), null);
    assert.ok(at(db, "online_reservations/p1/4/other"));
    assert.deepEqual(at(db, "online_reservations_released/3678/p1__4"), { row: ROW, status: st, releasedAt: 1234, by: "onlineReservationRelease" });
    assert.deepEqual(at(db, "shopify_inventory_dirty/p1"), { inc: 1 });
    assert.deepEqual(at(db, "shopify_inventory_dirty_concrete/p2"), { inc: 1 });
  });
}

test("packed (and any live status) releases nothing", async () => {
  for (const st of ["packed", "new", "picking"]) {
    const db = world(st);
    const r = await release(db, "3678", deps);
    assert.equal(r.released.length, 0);
    assert.ok(at(db, "online_reservations/p1/4/3678"));
    assert.equal(at(db, "online_reservations_released"), null);
  }
});

test("a row with out units stays; the other releases", async () => {
  const db = world("cancelled", { out: 1 });
  const r = await release(db, "3678", deps);
  assert.deepEqual(r.released, [{ pid: "p1", sizeKey: "4" }]);
  assert.deepEqual(r.kept, [{ pid: "p2", sizeKey: "5_5", why: "out" }]);
  assert.ok(at(db, "online_reservations/p2/5_5/3678"));
  assert.equal(at(db, "online_reservations_released/3678/p2__5_5"), null);
  assert.equal(at(db, "shopify_inventory_dirty/p2"), null);
});

test("status flips back before removal: nothing is removed", async () => {
  const db = makeFakeDb({ online_orders: { "3678": { status: "cancelled", lines: [{ pid: "p1", size: "4" }] } }, online_reservations: { p1: { "4": { "3678": ROW } } } },
    { beforeRead: async (path, state) => { if (path === "online_reservations/p1/4/3678") state.root.online_orders["3678"].status = "new"; } });
  const r = await release(db, "3678", deps);
  assert.equal(r.released.length, 0);
  assert.ok(at(db, "online_reservations/p1/4/3678"));
});

test("bad order id and missing rows are no-ops", async () => {
  const db = world();
  assert.equal((await release(db, "../x", deps)).skipped, "bad order id");
  const db2 = makeFakeDb({ online_orders: { "9": { status: "closed", lines: [{ pid: "p1", size: "4" }] } } });
  assert.deepEqual((await release(db2, "9", deps)).released, []);
});

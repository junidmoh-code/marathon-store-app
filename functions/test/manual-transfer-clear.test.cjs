// S66: a manual Central transfer clears the matching open request, size by size.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const mtc = require("../lib/manual-transfer-clear.cjs");

const NOW = "2026-12-11T06:00:00.000Z";
const world = () => makeFakeDb({
  users: { u1: { stockRole: "warehouse" }, u2: { permissions: ["x"] } },
  stock_movements: {
    "T1:p1:8": { type: "transfer_out", from: "central", to: "hub1", productId: "p1", size: "8", qty: 2 },
    "T1:p1:9": { type: "transfer_out", from: "central", to: "hub1", productId: "p1", size: "9", qty: 1 },
    "T1:p1:10": { type: "transfer_out", from: "hub2", to: "hub1", productId: "p1", size: "10", qty: 3 },
  },
  refill_requests: {
    r8: { productId: "p1", size: "8", qty: 2, requestingLocation: "hub1", status: "open", createdAt: "2026-12-10T08:00:00Z", requestSource: "scan", createdFrom: { engine: true } },
    r9: { productId: "p1", size: "9", qty: 3, requestingLocation: "hub1", status: "open", createdAt: "2026-12-10T08:00:00Z", requestSource: "scan", createdFrom: { engine: true } },
    r10: { productId: "p1", size: "10", qty: 1, requestingLocation: "hub1", status: "open", createdAt: "2026-12-10T08:00:00Z" },
    r7: { productId: "p1", size: "7", qty: 1, requestingLocation: "hub1", status: "open", createdAt: "2026-12-10T08:00:00Z" },
    r8b: { productId: "p1", size: "8", qty: 2, requestingLocation: "hub2", status: "open", createdAt: "2026-12-10T08:00:00Z" },
    r8p: { productId: "p1", size: "8", qty: 1, requestingLocation: "hub1", status: "open", createdAt: "2026-12-09T08:00:00Z", picking: { token: "x" } },
  },
  refill_engine: { open: { hub1: { p1: { 9: { qty: 3, refillId: "r9" } } } } },
});

test("planClear: oldest first, fulfil what is covered, lower a part-covered one, skip picking/sent", () => {
  const p = mtc.planClear([
    { id: "a", status: "open", qty: 2, createdAt: "2" }, { id: "b", status: "open", qty: 2, createdAt: "1" },
    { id: "c", status: "open", qty: 2, createdAt: "0", picking: { t: 1 } }, { id: "d", status: "open", qty: 2, createdAt: "0", sentQty: 1 },
  ], 3);
  assert.deepEqual(p, [{ id: "b", op: "fulfil", qty: 2 }, { id: "a", op: "lower", qty: 1, to: 1 }]);
});

test("clearForTransfer: judged from the ledger; size by size; never another hub or a non-Central move", async () => {
  const db = world();
  await assert.rejects(mtc.clearForTransfer({ db, uid: "u2", data: { transferId: "T1", to: "hub1", lines: [] }, nowIso: NOW }), /stock role/);
  const r = await mtc.clearForTransfer({ db, uid: "u1", nowIso: NOW, data: { transferId: "T1", to: "hub1", lines: [
    { productId: "p1", size: "8" }, { productId: "p1", size: "9" }, { productId: "p1", size: "10" }, { productId: "p1", size: "7" }] } });
  assert.equal(r.cleared, 1); assert.equal(r.lowered, 1);
  const rr = (id) => readAt(db.state.root, `refill_requests/${id}`);
  assert.equal(rr("r8").status, "fulfilled"); assert.equal(rr("r8").fulfilledBy.manualTransfer, true);
  assert.equal(rr("r9").status, "open"); assert.equal(rr("r9").qty, 2);   // 1 moved of 3
  assert.equal(readAt(db.state.root, "refill_engine/open/hub1/p1/9/qty"), 2);
  assert.equal(rr("r10").status, "open");   // moved from Hub 2, not Central
  assert.equal(rr("r7").status, "open");    // size not moved stays requested
  assert.equal(rr("r8b").status, "open");   // another destination
  assert.equal(rr("r8p").status, "open");   // being picked
});

test("in transit: the request is only COVERED (stays open, lock kept); a replayed call credits nothing twice", async () => {
  const db = makeFakeDb({
    users: { u1: { stockRole: "warehouse" } },
    transfers: { T2: { to: "hub2" } },
    stock_movements: { "T2:p2:M": { type: "transfer_out", from: "central", to: "in_transit", productId: "p2", size: "M", qty: 2, appliedAt: "2026-12-11T05:00:00.000Z" } },
    refill_requests: {
      a: { productId: "p2", size: "M", qty: 2, requestingLocation: "hub2", status: "open", createdAt: "2026-12-10T08:00:00Z", requestSource: "scan", createdFrom: { engine: true } },
      late: { productId: "p2", size: "M", qty: 1, requestingLocation: "hub2", status: "open", createdAt: "2026-12-11T05:30:00Z" },
    },
    refill_engine: { open: { hub2: { p2: { M: { qty: 2, refillId: "a" } } } } },
  });
  const call = () => mtc.clearForTransfer({ db, uid: "u1", nowIso: NOW, data: { transferId: "T2", to: "hub2", lines: [{ productId: "p2", size: "M" }] } });
  const r = await call();
  assert.equal(r.covered, 2);
  const a = readAt(db.state.root, "refill_requests/a");
  assert.equal(a.status, "open"); assert.equal(a.transferCover.T2, 2);
  assert.equal(readAt(db.state.root, "refill_engine/open/hub2/p2/M/qty"), 2);   // lock untouched
  assert.equal(readAt(db.state.root, "refill_requests/late").transferCover, undefined);   // raised after the move
  await call();
  assert.equal(readAt(db.state.root, "refill_requests/a").transferCover.T2, 2);   // not credited twice
});

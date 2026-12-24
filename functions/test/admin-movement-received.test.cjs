// ─── applyMovementAdmin admits "received" (Jamie stock-in, 2026-12-06) ─────────
// Run: cd functions && node --test test/admin-movement-received.test.cjs
//
// Junid, 6 Dec 2026: new stock he sends Jamie on his own WhatsApp line arrives
// "through a proper stock-in record, not by editing counts". The type is the
// ledger's own `received +to`; these pin the server writer's half of it.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const { applyMovementAdmin } = require("../lib/admin-movement.cjs");

const nowIso = "2026-12-06T10:00:00.000Z";
const base = { type: "received", productId: "p1", size: "_", qty: 3, to: "trophy", reason: "stock-in from Junid's WhatsApp", movementId: "jsi_x_p1__", actor: "system:jamie-stockin" };

test("a received credits ONE cell (to) and writes the ledger row with its reason", async () => {
  const db = makeFakeDb({ stock: { trophy: { p1: { _: { qty: 2, v: 4, mv: "seed", lastType: "sold" } } } } });
  const r = await applyMovementAdmin(db, base, { nowIso });
  assert.equal(r.ok, true);
  assert.equal(readAt(db.state.root, "stock/trophy/p1/_/qty"), 5);
  assert.equal(readAt(db.state.root, "stock/trophy/p1/_/lastType"), "received");
  assert.equal(readAt(db.state.root, "stock/trophy/p1/_/v"), 5);
  const mv = readAt(db.state.root, "stock_movements/jsi_x_p1__");
  assert.deepEqual([mv.type, mv.reason, mv.from, mv.before, mv.after], ["received", "stock-in from Junid's WhatsApp", undefined, { trophy: 2 }, { trophy: 5 }]);
});

test("a fresh cell starts at 0 and v 0", async () => {
  const db = makeFakeDb({});
  await applyMovementAdmin(db, base, { nowIso });
  assert.equal(readAt(db.state.root, "stock/trophy/p1/_/qty"), 3);
  assert.equal(readAt(db.state.root, "stock/trophy/p1/_/v"), 0);
});

test("the same id twice is one stock-in", async () => {
  const db = makeFakeDb({});
  await applyMovementAdmin(db, base, { nowIso });
  const again = await applyMovementAdmin(db, base, { nowIso });
  assert.equal(again.idempotent, true);
  assert.equal(readAt(db.state.root, "stock/trophy/p1/_/qty"), 3);
});

test("a received needs a reason and a destination, and never debits", async () => {
  const db = makeFakeDb({});
  assert.equal((await applyMovementAdmin(db, { ...base, reason: "" }, { nowIso })).reason, "received_requires_reason");
  assert.equal((await applyMovementAdmin(db, { ...base, to: null }, { nowIso })).reason, "missing_location");
  assert.equal((await applyMovementAdmin(db, { ...base, from: "hub2" }, { nowIso })).reason, "missing_location");
  assert.equal(readAt(db.state.root, "stock"), null);
});

test("a negative cell is credited from zero, the debt recorded (the client's rule)", async () => {
  const db = makeFakeDb({ stock: { trophy: { p1: { _: { qty: -1, v: 1, mv: "s", lastType: "sold" } } } } });
  await applyMovementAdmin(db, base, { nowIso });
  assert.equal(readAt(db.state.root, "stock/trophy/p1/_/qty"), 3);
  assert.deepEqual(readAt(db.state.root, "stock_movements/jsi_x_p1__/negativeCleared"), { trophy: -1 });
});

// ─── applyMovementAdmin admits "transfer_out" (Junid, 30 Nov 2026) ──────────
// Run: cd functions && node --test test/admin-movement-transfer-out.test.cjs
// The reversal of a Central → Hub 2 refill for a new bag nobody Solved to Hub 2
// (scripts/reverse-unsolved-hub2-bags.mjs) sends the units back the way they
// came: transfer_out Hub 2 → Central, the client writer's two legs exactly.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const { applyMovementAdmin } = require("../lib/admin-movement.cjs");
const cell = (qty, extra = {}) => ({ qty, v: 1, mv: "m", lastType: "count", ...extra });

const REV = { type: "transfer_out", productId: "bagNew", size: "_", qty: 4, from: "hub2", to: "central",
  reason: "unsolved_new_product_reversal", movementId: "rrfrev_-Pabc", actor: "system:test", link: { refillId: "-Pabc" } };

test("transfer_out (server): Hub 2 −qty, Central +qty, one ledger row linked to the refill", async () => {
  const db = makeFakeDb({ stock: { hub2: { bagNew: { _: cell(4, { mv: "rrf_-Pabc" }) } }, central: { bagNew: { _: cell(2) } } } });
  const r = await applyMovementAdmin(db, REV, { nowIso: "2026-11-30T12:00:00.000Z" });
  assert.equal(r.ok, true);
  assert.equal(readAt(db.state.root, "stock/hub2/bagNew/_/qty"), 0);
  assert.equal(readAt(db.state.root, "stock/central/bagNew/_/qty"), 6);
  const mv = readAt(db.state.root, "stock_movements/rrfrev_-Pabc");
  assert.deepEqual([mv.type, mv.from, mv.to, mv.before, mv.after, mv.link.refillId], ["transfer_out", "hub2", "central", { hub2: 4, central: 2 }, { hub2: 0, central: 6 }, "-Pabc"]);
  const again = await applyMovementAdmin(db, REV, { nowIso: "2026-11-30T12:00:00.000Z" });
  assert.equal(again.idempotent, true);
  assert.equal(readAt(db.state.root, "stock/central/bagNew/_/qty"), 6, "the same id twice moves once");
});

test("transfer_out (server) never overdraws Hub 2 — a unit that sold or moved on refuses the reversal", async () => {
  const db = makeFakeDb({ stock: { hub2: { bagNew: { _: cell(3) } }, central: { bagNew: { _: cell(2) } } } });
  const r = await applyMovementAdmin(db, REV, { nowIso: "2026-11-30T12:00:00.000Z" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "insufficient_stock");
  assert.equal(readAt(db.state.root, "stock/central/bagNew/_/qty"), 2);
  assert.equal(readAt(db.state.root, "stock_movements/rrfrev_-Pabc"), null);
});


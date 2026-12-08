// ─── specialRevertOnReceipt — a special ends when new stock arrives (S32) ────
// Fires on every new /stock_movements row. Only a SUPPLIER RECEIPT into Central
// or a hub (supplierReceipt.cjs — an allow-list) for a product with a
// /specials entry does anything: the entry is CLAIMED in a transaction (so one
// receipt — or a burst of them — ends the special once), then the special_end
// price batch + /price_reverts log land in one atomic update. Transfers, sales,
// returns, counts, merges, refill/display registrations never match.
// Deploy BY NAME (functions are shared with marathon-pos-app):
//   firebase deploy --only functions:specialRevertOnReceipt
"use strict";

const { onValueCreated } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const { isSupplierReceipt } = require("./supplierReceipt.cjs");
const { buildAutoRevert, specialSetAtOf } = require("./revertCore.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");
const { locationOf } = require("../lib/network-registry.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

async function handleMovement(db, movementId, m, { nowMs = Date.now(), registry = null } = {}) {
  if (!m || m.type !== "received") return { skip: "not_received" };
  const reg = registry || await loadNetwork(db);
  if (!isSupplierReceipt(m, (id) => locationOf(reg, id))) return { skip: "not_supplier_receipt" };
  const pid = m.productId;

  // One small read first: almost no receipt is for a product on special.
  const peek = (await db.ref(`specials/${pid}`).once("value")).val();
  if (!peek) return { skip: "not_on_special" };

  const skip = async (why) => {
    await db.ref(`price_reverts/skipped_${movementId}`).set({ kind: "skipped", pid, why, movementId, atMs: nowMs });
    return { skip: why };
  };
  // Only stock received AFTER the special was set ends it (Fable review): a
  // receipt booked seconds before, or an offline device syncing an older one,
  // must not undo a special Junid has just started.
  const setAt = specialSetAtOf(peek);
  const ts = Date.parse(m.ts || m.appliedAt || "");
  if (setAt !== null && Number.isFinite(ts) && ts <= setAt) return skip("receipt_before_special");

  // Decide BEFORE claiming anything — a skip leaves the special exactly as it was.
  const currentRetail = (await db.ref(`products/${pid}/retailPrice`).once("value")).val();
  const plan = buildAutoRevert({ pid, entry: peek, currentRetail, movementId, movement: m, atMs: nowMs });
  if (plan.skip) return skip(plan.skip);

  // CLAIM with a marker (never by deleting the special): one claim per special,
  // keyed by when it was set, so concurrent receipts revert once and a crash
  // before the write leaves the special intact. The atomic update below then
  // removes the /specials entry together with the price change. A null guess
  // returns the claim; if the marker really exists the server re-runs us with
  // it and we abort.
  const claimRef = db.ref(`price_reverts/claims/${pid}_${setAt ?? "unset"}`);
  const tx = await claimRef.transaction((cur) => (cur ? undefined : { movementId, atMs: nowMs }));
  if (!tx.committed) return { skip: "already_ended" };
  try {
    await db.ref().update(plan.updates);
  } catch (e) {
    await claimRef.remove().catch(() => {});
    throw e;
  }
  return { reverted: true, pid, batchId: plan.batchId, from: plan.log.fromPrice, to: plan.log.toPrice };
}

const specialRevertOnReceipt = onValueCreated(
  { ref: "/stock_movements/{mvId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    try {
      const r = await handleMovement(admin.database(), event.params.mvId, event.data.val());
      if (r && r.reverted) console.log(`specialRevertOnReceipt: ${r.pid} R${r.from} → R${r.to} (${r.batchId})`);
    } catch (e) {
      console.error(`specialRevertOnReceipt ${event.params.mvId}: ${String(e?.message || e)}`);
    }
  }
);

module.exports = { specialRevertOnReceipt, handleMovement };

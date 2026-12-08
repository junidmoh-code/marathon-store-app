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
const { buildAutoRevert } = require("./revertCore.cjs");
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

  // CLAIM: whoever removes the entry ends the special. Return null on a null
  // guess too — aborting would end the transaction before the server answers.
  let claimed = null;
  const tx = await db.ref(`specials/${pid}`).transaction((cur) => { claimed = cur || null; return null; });
  if (!tx.committed || !claimed) return { skip: "already_ended" };

  const currentRetail = (await db.ref(`products/${pid}/retailPrice`).once("value")).val();
  const plan = buildAutoRevert({ pid, entry: claimed, currentRetail, movementId, movement: m, atMs: nowMs });
  if (plan.skip) {
    await db.ref(`specials/${pid}`).set(claimed); // nothing to restore to — leave the special as it was
    await db.ref(`price_reverts/skipped_${movementId}`).set({ kind: "skipped", pid, why: plan.skip, movementId, atMs: nowMs });
    return plan;
  }
  try {
    await db.ref().update(plan.updates);
  } catch (e) {
    await db.ref(`specials/${pid}`).set(claimed).catch(() => {});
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

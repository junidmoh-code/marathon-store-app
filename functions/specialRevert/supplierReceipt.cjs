// ─── What counts as NEW STOCK (Junid, 8 Dec 2026) ────────────────────────────
// Goods received from a supplier into Central or a hub — the receiving /
// purchase intake path. In the ledger that is a `received` movement with no
// `from`, landing at a Central or hub location, written by one of the intake
// surfaces:
//   reason null/absent  — Receive Stock on the product page, create-product
//                         initial stock (createProductCore), the new-product form
//   "received"          — Set Quantity → Received ("received — <note>" with a note)
//   "stock-in from …"   — Junid's WhatsApp stock-in (jamie-stockin.cjs)
// Everything else is NOT new stock and must never match: transfers
// (transfer_in/out), returns, sales, adjustments (counts, corrections), opening
// balances, merges, and the `received` rows the app writes as bookkeeping —
// "*_uncounted*" refill/source registrations and "display_registration".
// Allow-list, not deny-list: a new reason string stays out until named here.
"use strict";

function isSupplierReason(reason) {
  if (reason === null || reason === undefined || reason === "") return true;
  if (typeof reason !== "string") return false;
  // Set Quantity → Received writes "received", or "received — <note>" when the
  // operator types a note (SetQuantity.jsx). (Fable review.)
  if (reason === "received" || reason.startsWith("received — ")) return true;
  return /^stock-in from /.test(reason);
}

/**
 * @param m           a /stock_movements row
 * @param locationOf  (id) => registry location { type } | null
 */
function isSupplierReceipt(m, locationOf) {
  if (!m || m.type !== "received") return false;
  if (m.from) return false;
  if (!m.productId || typeof m.to !== "string" || !m.to || m.to === "in_transit") return false;
  if (!(Number(m.qty) > 0)) return false;
  if (!isSupplierReason(m.reason)) return false;
  const loc = locationOf ? locationOf(m.to) : null;
  return !!loc && (loc.type === "central" || loc.type === "hub");
}

module.exports = { isSupplierReceipt, isSupplierReason };

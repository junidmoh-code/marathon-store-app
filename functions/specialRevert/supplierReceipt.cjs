// ─── What counts as NEW STOCK (Junid; S112, 18 Dec 2026: every receive path) ──
// Goods received from a supplier — the receiving / purchase intake path, at
// Central, at a hub or at a shop. In the ledger that is a `received` movement
// with no `from`, written by one of the intake surfaces:
//   reason null/absent  — Receive Stock on the product page, create-product
//                         initial stock (createProductCore), the new-product form
//   "received"          — Set Quantity → Received ("received — <note>" with a note)
//   "stock-in from …"   — Junid's WhatsApp stock-in (jamie-stockin.cjs)
// Everything else is NOT new stock and must never match: transfers
// (transfer_in/out), returns, sales, adjustments (counts, corrections), opening
// balances, merges, and the `received` rows the app writes as bookkeeping —
// "*_uncounted*" refill/source registrations and "display_registration".
// Allow-list, not deny-list: a new reason string stays out until named here.
//
// OPENING-PERIOD GUARD (S112) — replaces the old blanket "no plain receive at a
// shop" exclusion. A hub or shop is loaded with its first stock through the very
// same Receive button (Concrete late Oct, Marathon Pine Nov, Hub 3 6-14 Nov), so
// a PLAIN receive at a hub/shop only counts once that location's opening period
// is over: /special_revert/openingUntilMs/{locationId} = epoch ms; a receipt
// stamped before it is an opening/load count. A location with no node yet is
// new: its first plain receive starts the period (specialRevert.js writes
// receiptMs + OPENING_MS) and does not count itself. Central plain receives
// and WhatsApp "stock-in from …" always count, wherever they land.
// isSupplierReceipt stays pure: the caller supplies openingUntilOf(locId).
// Without it, hubs count and shops do not (the S74 behaviour the scripts rely on).
"use strict";

const OPENING_MS = 30 * 24 * 60 * 60 * 1000;

const isStockIn = (reason) => typeof reason === "string" && /^stock-in from /.test(reason);

function isSupplierReason(reason) {
  if (reason === null || reason === undefined || reason === "") return true;
  if (typeof reason !== "string") return false;
  // Set Quantity → Received writes "received", or "received — <note>" when the
  // operator types a note (SetQuantity.jsx). (Fable review.)
  if (reason === "received" || reason.startsWith("received — ")) return true;
  return isStockIn(reason);
}

/** Registry location for a receipt that passes every check except the location rule, else null. */
function receiptLocation(m, locationOf) {
  if (!m || m.type !== "received") return null;
  if (m.from) return null;
  if (!m.productId || typeof m.to !== "string" || !m.to || m.to === "in_transit") return null;
  if (!(Number(m.qty) > 0)) return null;
  if (!isSupplierReason(m.reason)) return null;
  return (locationOf ? locationOf(m.to) : null) || null;
}

/** A plain (not WhatsApp stock-in) receive at a hub or shop: the one case that needs the opening-period check. */
function isPlainReceiveAtBranch(m, locationOf) {
  const loc = receiptLocation(m, locationOf);
  return !!loc && (loc.type === "hub" || loc.type === "store") && !isStockIn(m.reason);
}

/**
 * @param m              a /stock_movements row
 * @param locationOf     (id) => registry location { type } | null
 * @param openingUntilOf optional (locId) => epoch ms | null | undefined — the location's opening end.
 *                       Number: a plain hub/shop receive counts only when stamped at or after it.
 *                       null/undefined: does not count (the caller starts the period of a new location).
 *                       Not given: hubs count, shops do not.
 */
function isSupplierReceipt(m, locationOf, openingUntilOf) {
  const loc = receiptLocation(m, locationOf);
  if (!loc) return false;
  if (loc.type === "central") return true;
  if (loc.type !== "hub" && loc.type !== "store") return false;
  if (isStockIn(m.reason)) return true; // WhatsApp stock-in: new stock anywhere, opening period or not
  if (typeof openingUntilOf !== "function") return loc.type === "hub";
  const until = openingUntilOf(m.to);
  if (typeof until !== "number" || !Number.isFinite(until)) return false;
  const receiptMs = Date.parse(m.ts || m.appliedAt || "");
  return Number.isFinite(receiptMs) && receiptMs >= until;
}

module.exports = { isSupplierReceipt, isSupplierReason, isPlainReceiveAtBranch, OPENING_MS };

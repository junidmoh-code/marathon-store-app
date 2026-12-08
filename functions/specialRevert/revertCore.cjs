// ─── BACK TO FULL PRICE WHEN NEW STOCK ARRIVES — pure core (Junid, 8 Dec 2026) ──
// "Anything on special goes back to its original price automatically the moment
// NEW stock of it is received." New stock = supplierReceipt.cjs. A special is a
// /specials/{pid} entry (src/utils/specials.js) carrying the price to return to:
// originalPrice (written since S32) or wasPrice (the older name, same value).
//
// The revert is the Specials card's own "End special" write — one atomic
// price_history batch, action special_end, that sets products/{pid}/retailPrice
// back and deletes the /specials entry (aux) — built by the SAME priceBatch core
// the app uses (generated CJS copy). Writing retailPrice fires shopifyPriceDirty,
// so the website follows exactly as for a hand edit. Laybys, open carts and
// completed sales hold their own prices and are never touched.
"use strict";

const { buildPriceBatch, asStoredPrice } = require("./priceBatch.generated.cjs");

/** The price a special returns to, or null when none was stored. */
function originalOf(entry) {
  if (!entry || typeof entry !== "object") return null;
  return asStoredPrice(entry.originalPrice) ?? asStoredPrice(entry.wasPrice);
}

/** Epoch ms the special was set: specialSetAt, else startedAt (ISO). Null if neither. */
function specialSetAtOf(entry) {
  const n = Number(entry && entry.specialSetAt);
  if (Number.isFinite(n) && n > 0) return n;
  const t = Date.parse((entry && entry.startedAt) || "");
  return Number.isFinite(t) ? t : null;
}

/** Key-safe, chronological batch id — same shape as the app's mintBatchId. */
function batchIdFor(atMs, salt) {
  const suffix = String(salt || "").replace(/[^A-Za-z0-9]/g, "").slice(-6).toLowerCase() || "auto";
  return `pb_${String(Math.floor(atMs)).padStart(13, "0")}_${suffix}`;
}

/**
 * The one write that ends a special because stock arrived.
 * @returns {{ updates, record, logKey, log } | { skip: string }}
 */
function buildAutoRevert({ pid, entry, currentRetail, movementId, movement, atMs }) {
  const original = originalOf(entry);
  if (!entry) return { skip: "not_on_special" };
  if (original === null) return { skip: "no_original_price" };
  // The live price must still BE the special price (Fable review): the app's
  // on-special guard is client-side and fails open, so a reprice that got past
  // it must not be overwritten with the old original. Junid ends it by hand.
  const special = asStoredPrice(entry.price);
  if (special !== null && asStoredPrice(currentRetail) !== special) return { skip: "price_changed_since_special" };
  const at = new Date(atMs).toISOString();
  const batchId = batchIdFor(atMs, movementId);
  const from = asStoredPrice(currentRetail);
  const name = entry.name || "";
  const where = movement && movement.to ? ` into ${movement.to}` : "";
  const built = buildPriceBatch({
    batchId, action: "special_end", at, atMs, by: null, byEmail: null,
    label: `Back to full price — new stock received${where}`,
    lines: { [pid]: { name, from: { retailPrice: from }, to: { retailPrice: original } } },
    aux: [{ path: `specials/${pid}`, from: entry, to: null }],
  });
  const logKey = `auto_${movementId}`;
  const log = {
    kind: "auto", pid, name, fromPrice: from, toPrice: original,
    specialPrice: asStoredPrice(entry.price),
    specialSetAt: entry.specialSetAt ?? entry.startedAt ?? null,
    movementId, receivedAt: (movement && movement.ts) || null,
    receivedAt_location: (movement && movement.to) || null,
    receivedQty: movement ? Number(movement.qty) || null : null,
    receivedSize: (movement && movement.size) || null,
    batchId, at, atMs,
  };
  const updates = { ...built.updates, [`price_reverts/${logKey}`]: log };
  return { updates, record: built.record, logKey, log, batchId };
}

/**
 * The one-time S32 revert of a special that was set as an ordinary price cut
 * (no /specials entry): a normal bulk_change batch back to the audited
 * original, so the Price History card can undo it like any other batch.
 */
function buildManualRevertBatch({ rows, runId, atMs, byEmail = null }) {
  const lines = {};
  for (const r of rows) lines[r.pid] = { name: r.name || "", from: { retailPrice: asStoredPrice(r.current) }, to: { retailPrice: asStoredPrice(r.original) } };
  const at = new Date(atMs).toISOString();
  return buildPriceBatch({
    batchId: batchIdFor(atMs, runId), action: "bulk_change", at, atMs, by: null, byEmail,
    label: `[S32] Back to full price — new stock received since the special (${runId})`, lines,
  });
}

module.exports = { specialSetAtOf, originalOf, batchIdFor, buildAutoRevert, buildManualRevertBatch };

// ─── SPECIALS MADE AS PLAIN PRICE CUTS (S74, Junid 13 Dec 2026) ─────────────
// Most specials are not made on the Specials card: staff cut the price on the
// product page or with Bulk Price Change, usually BOTH the stock price (what the
// Marathon Club groups post) and the retail price (the till). Junid's rule of
// 8 Dec — "anything on special goes back to its original price the moment new
// stock comes in" — covers these too, so every such cut is remembered here:
//
//   /special_cuts/{pid}/{stockPrice|retailPrice} = { original, special, setAtMs, batchId }
//
// written by specialCutOnPriceBatch from each new /price_history batch, and
// read by specialRevertOnReceipt, which puts every field whose live price still
// equals `special` back to `original` when new stock arrives.
//
// A CUT is a single_edit or bulk_change that lowers a field by at least 10%,
// on a product that is more than 3 days old at the time (a fresh product
// repriced = fixing a typo) — the same test S32 used on 8 Dec. A further cut
// of a field already on special keeps the first original. ANY other change to
// a tracked field (a raise, a restore, a Specials-card batch, a small change)
// stops tracking that field: the price was set on purpose since.
"use strict";

const PRICE_FIELDS = ["stockPrice", "retailPrice"];
const CUT_ACTIONS = new Set(["single_edit", "bulk_change"]);
const MIN_CUT = 0.10;
const NEW_PRODUCT_MS = 3 * 24 * 60 * 60 * 1000;

const num = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Epoch ms a product was created, from its id (p<ms>); null when the id is not that shape. */
function createdMsOf(pid) {
  const m = /^p(\d{12,14})$/.exec(String(pid || ""));
  return m ? Number(m[1]) : null;
}

/**
 * The next /special_cuts/{pid} value after one price-batch line.
 * @returns {{ changed: boolean, value: object|null }}  value null = remove the node
 */
function nextCuts({ pid, cur, line, action, atMs, batchId }) {
  const next = cur && typeof cur === "object" ? { ...cur } : {};
  let changed = false;
  const created = createdMsOf(pid);
  const fresh = created !== null && Number.isFinite(atMs) && atMs - created < NEW_PRODUCT_MS;
  for (const f of PRICE_FIELDS) {
    if (!line || !line.to || !Object.prototype.hasOwnProperty.call(line.to, f)) continue; // field not touched
    const to = num(line.to[f]);
    const from = num(line.from && line.from[f]);
    const c = next[f] && typeof next[f] === "object" ? next[f] : null;
    if (c && to !== null && to === num(c.special) && from === to) continue; // no change to this field
    if (CUT_ACTIONS.has(action) && from !== null && to !== null && to < from) {
      if (c && num(c.special) === from) {
        // a further cut of a price already on special: same original, same start
        next[f] = { original: num(c.original), special: to, setAtMs: c.setAtMs ?? atMs, batchId };
        changed = true;
        continue;
      }
      if (!fresh && to <= from * (1 - MIN_CUT)) {
        next[f] = { original: from, special: to, setAtMs: atMs, batchId };
        changed = true;
        continue;
      }
    }
    if (c) { delete next[f]; changed = true; }
  }
  if (!changed) return { changed: false, value: cur || null };
  return { changed: true, value: Object.keys(next).length ? next : null };
}

/**
 * Which fields go back when new stock arrives: each tracked field whose live
 * price still equals its special price and whose cut was made before the
 * receipt. → { lines: { from, to }, fields: [...], setAtMs } or { skip }
 */
function planCutRevert({ cuts, live, receiptMs }) {
  if (!cuts || typeof cuts !== "object") return { skip: "not_on_special" };
  const from = {}, to = {}, fields = [];
  let anyTracked = false, before = false, moved = false;
  let setAtMs = null;
  for (const f of PRICE_FIELDS) {
    const c = cuts[f];
    if (!c || typeof c !== "object") continue;
    anyTracked = true;
    const original = num(c.original), special = num(c.special);
    if (original === null || special === null || original <= special) continue;
    if (Number.isFinite(receiptMs) && Number.isFinite(Number(c.setAtMs)) && receiptMs <= Number(c.setAtMs)) { before = true; continue; }
    if (num(live && live[f]) !== special) { moved = true; continue; }
    from[f] = special; to[f] = original; fields.push(f);
    setAtMs = setAtMs === null ? Number(c.setAtMs) || null : Math.min(setAtMs, Number(c.setAtMs) || setAtMs);
  }
  if (!anyTracked) return { skip: "not_on_special" };
  if (!fields.length) return { skip: before ? "receipt_before_special" : moved ? "price_changed_since_special" : "no_original_price" };
  return { from, to, fields, setAtMs };
}

module.exports = { PRICE_FIELDS, CUT_ACTIONS, MIN_CUT, NEW_PRODUCT_MS, createdMsOf, nextCuts, planCutRevert };

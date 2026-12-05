// ─── MISSING PRODUCTS — RESTOCKS AT THE TOP (pure, no firebase, no React) ─────
// Junid, 5 Dec 2026: "When a product is received again at Central and is not
// kept at a location, it appears in Missing Products under that location, at the
// TOP, marked as a restock, with the sizes and quantities now at Central. I decide
// with Solve / Hide; nothing is armed or ordered automatically. If I hide it, it
// stays hidden until the next receive."
//
// WHAT "NOT KEPT" MEANS HERE is exactly what Missing Products already means by
// missing: the two cores (missingProductsCore / missingFootwearCore) and the row
// decision (missingListCore) decide, per division, whether a product is a card —
// a division's shops share one product (Junid, 24 Nov 2026), so a product no shop
// or hub of the division keeps is missing from that division's locations, and the
// card's location buttons are the places it can go. This module changes none of
// that. It only:
//   • puts the cards of products RECEIVED AGAIN in the window first, newest
//     receive first (restockFirst);
//   • marks those rows (row.restock) so the card says so;
//   • lets a restock card through a Hide made BEFORE that receive (isHiddenRow).
//
// The receive records are written by the server (functions/newArrivals/restock.cjs)
// at settings/restocks/t{firstAt}_{pid}, read by key from the window's start, and
// the window is settings/restockWindowDays (default 40) — the one setting both
// lists use.
import { decodedCellKey } from "../../utils/sizeKey";

export const RESTOCK_INDEX = "settings/restocks";
export const RESTOCK_WINDOW = "settings/restockWindowDays";
export const DEFAULT_WINDOW_DAYS = 40;
export const MAX_WINDOW_DAYS = 120;
const DAY_MS = 86_400_000;

/** The window in days from the stored value (mirror of restock.cjs windowDaysOf). Pure. */
export function windowDaysOf(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_WINDOW_DAYS) : DEFAULT_WINDOW_DAYS;
}
/** The first index key of the window (mirror of restock.cjs indexKeyAt). Pure. */
export const windowStartKey = (nowMs, days) => `t${String(Math.floor(Math.max(nowMs - windowDaysOf(days) * DAY_MS, 0))).padStart(13, "0")}`;

/**
 * pid → receive record, for products RECEIVED AGAIN (restock) inside the window,
 * from the index entries the screen read. Pure.
 */
export function restockMap(indexVal, nowMs, days) {
  const start = nowMs - windowDaysOf(days) * DAY_MS;
  const out = new Map();
  for (const rec of Object.values(indexVal || {})) {
    if (!rec || typeof rec !== "object" || rec.restock !== true) continue;
    const at = Number(rec.firstAt);
    if (!(at >= start) || !rec.pid) continue;
    const cur = out.get(rec.pid);
    if (!cur || Number(cur.firstAt) < at) out.set(rec.pid, rec);
  }
  return out;
}

/**
 * Cards in their usual order, with the restocked ones first — newest receive
 * first. Pure; the cards are not changed.
 */
export function restockFirst(cards, restocks) {
  const list = Array.isArray(cards) ? cards : [];
  if (!restocks || !restocks.size) return list;
  const top = list.filter((c) => restocks.has(c.pid));
  if (!top.length) return list;
  const rest = list.filter((c) => !restocks.has(c.pid));
  top.sort((a, b) => Number(restocks.get(b.pid).firstAt) - Number(restocks.get(a.pid).firstAt));
  return [...top, ...rest];
}

/**
 * Is this row hidden? A Hide hides a product for good — except a RESTOCK row,
 * which a Hide made before its receive no longer hides (it stays hidden until
 * the next receive). Pure.
 */
export function isHiddenRow(hiddenMap, pid, restock = null) {
  const h = hiddenMap && hiddenMap[pid];
  if (!h) return false;
  // The receive's SERVER time (seenAt — the trigger's clock, the same clock as the Hide's serverNowMs
  // stamp), the group's last; an older record without it falls back to its own time.
  const seen = Number(restock && (restock.seenAt || restock.at || restock.firstAt));
  if (restock && seen > (Number(h.at) || 0)) return false;
  return true;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sizeRank = (s) => {
  const order = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL"];
  const i = order.indexOf(String(s).toUpperCase());
  if (i >= 0) return 1000 + i;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 5000;
};
const sizeName = (s) => (s === "_" || s === "" ? "One size" : String(s));
/** "7×2, 8×1" — the sizes on hand in one product's cells ({ size: { qty } }), smallest first. Pure. */
export function sizesOnHand(cells) {
  const rows = Object.entries(cells || {})
    .filter(([k]) => k !== "_meta")
    .map(([k, c]) => [decodedCellKey(k), Math.max(Number(c?.qty) || 0, 0)])
    .filter(([, q]) => q > 0)
    .sort((a, b) => sizeRank(a[0]) - sizeRank(b[0]) || String(a[0]).localeCompare(String(b[0])));
  return rows.map(([s, q]) => `${sizeName(s)}×${q}`).join(", ");
}
/** The total units in one product's cells. Pure. */
export function unitsOnHand(cells) {
  return Object.entries(cells || {}).reduce((t, [k, c]) => (k === "_meta" ? t : t + Math.max(Number(c?.qty) || 0, 0)), 0);
}

/**
 * The restock card's one line: "Restock 5 Dec · Central 12: 7×2, 8×1". The
 * sizes and quantities are what Central holds NOW. Pure.
 */
export function restockLine(restock, centralCells) {
  const n = Number(restock && restock.firstAt);
  const d = Number.isFinite(n) && n > 0 ? new Date(n + 2 * 3600_000) : null; // SAST, no DST
  const when = d ? ` ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : "";
  const sizes = sizesOnHand(centralCells);
  return `Restock${when} · Central ${unitsOnHand(centralCells)}${sizes ? `: ${sizes}` : ""}`;
}

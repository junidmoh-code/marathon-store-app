// ─── DISPLAY PAIR SELLING — the pure decisions (Junid, 10 Dec 2026) ─────────
//
// Goal: sell display pairs, about 10 a day, so the walls rotate every two weeks.
//
//   1. A size whose display pair has stood on THIS shop's wall for 14 days or
//      more is offered as the display pair: tapping it opens "Display is the
//      last size X available" with one button, "Order display pair", even when
//      a hub holds the same size. The button adds a display-pair PULL line
//      (displayPairRequest + displayPairStore), the lane #456 built and every
//      order-side reader still serves: warehouse banner, slot clear, checkout
//      pre-flight, out-of-stock reinstate, and the automatic Display Refill
//      task that puts a fresh pair out (the "recycle").
//   2. A small counter: display pairs sold today vs the target of 10.
//
// WHY ONLY THIS SHOP'S OWN WALL. The checkout's one-open-request guard reads
// the store-scoped /orders feed (displaySizeNeverPreselected.test.js). A pull
// naming ANOTHER shop's wall would pass that guard blind. Keeping the pull on
// effectiveShop's wall keeps the guard seeing everything it fences.
//
// WHY HUB 1 ONLY. The pull lane is Hub 1's by construction (availabilityCore
// DISPLAY_PAIR_HUB): charged, verified and netted at hub1. A hub2-booked wall
// (Trophy) gets no prompt until that lane grows a hub term.
//
// "ON DISPLAY SINCE" is the live slot's `at`, the instant of its last
// transition (registration, display refill send, reinstate). A slot that
// changed size restarts its clock, which is right: a different pair went out.
//
// Pure: no firebase, no react.

import { stockSizeKey } from "../../utils/sizeKey";

export const DISPLAY_ROTATE_DAYS = 14;
export const DISPLAY_SELL_TARGET = 10;
export const DISPLAY_SELL_DAILY_ROOT = "settings/displaySellDaily";
export const DISPLAY_PULL_HUB = "hub1";
const DAY_MS = 24 * 60 * 60 * 1000;
const SAFE_SEGMENT = /^[^.#$/[\]\s]+$/;

/**
 * The aged display pair for (store, product, size), or null.
 * → { store, size, days, since }
 */
export function agedDisplayPair(slots, { store, productId, size, nowMs, days = DISPLAY_ROTATE_DAYS, hub = DISPLAY_PULL_HUB } = {}) {
  if (!store || !productId || size == null || !Number.isFinite(nowMs)) return null;
  const slot = slots?.[store]?.[productId];
  if (!slot || typeof slot.sizeKey !== "string" || !slot.sizeKey || slot.sizeKey === "_") return null;
  if (slot.bookedHub !== hub) return null;
  const key = stockSizeKey(String(size).trim());
  if (!key || key === "_" || slot.sizeKey !== key) return null;
  const at = Date.parse(slot.at || "");
  if (!Number.isFinite(at)) return null;
  const age = nowMs - at;
  if (age < days * DAY_MS) return null;
  return { store, size: slot.size || String(size), days: Math.floor(age / DAY_MS), since: slot.at };
}

/** The cart line the "Order display pair" button adds. Quantity is always one:
 *  there is exactly one pair on the wall. */
export function displayPullLine(product, size, store) {
  return {
    product, size, requestDisplay: false, requestDisplayPartner: true,
    displayPairRequest: true, displayPairStore: store,
  };
}

/** SAST calendar day "YYYY-MM-DD" of an instant. */
export function sastDayKey(ms) {
  return new Date(ms + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const displaySellDayPath = (ms) => `${DISPLAY_SELL_DAILY_ROOT}/${sastDayKey(ms)}`;

/** Path of one sale's entry, or null when the id cannot be a path segment
 *  (refuse, never mangle — same rule as displayRowCore). Keyed by the order
 *  so a replay writes the same entry, never a second one. */
export function displaySaleEntryPath(ms, orderId) {
  const id = String(orderId ?? "");
  return SAFE_SEGMENT.test(id) ? `${displaySellDayPath(ms)}/o_${id}` : null;
}

export function displaySaleEntry({ store, productId, size, at }) {
  return { store: store || null, productId: productId || null, size: size == null ? null : String(size), via: "pull", at: at || null };
}

/** Sales counted for a day node: every entry not marked cancelled (a pull
 *  that came back out of stock never left the wall). */
export function countDisplaySales(dayNode) {
  if (!dayNode || typeof dayNode !== "object") return 0;
  return Object.values(dayNode).filter((e) => e && typeof e === "object" && e.cancelled !== true).length;
}

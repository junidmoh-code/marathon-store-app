// ─── THE HOLDS CELL EVERY WEBSITE PICK READS (S76-WEBSTOCK, Junid 13 Dec 2026) ───
// A unit is spoken for when a website order holds it (/online_reservations, S22) or a shop's customer order does
// (/customer_order_holds, functions/customerOrderHolds). Every path that decides where a website line comes from
// (the poller's router, a swap, the order agent's re-pick facts, Jamie's alternatives) reads BOTH, merged into the one
// cell availableAt already counts. Store rows are keyed "store:<holdKey>" so no website order id can ever match one
// (availableAt skips only the asking order's own rows).
import { ONLINE_RESERVATIONS_PATH } from "../../../src/utils/onlineOrders.js";

export const CUSTOMER_ORDER_HOLDS_PATH = "customer_order_holds";
export const STORE_HOLD_PREFIX = "store:";

/** PURE. The website cell with the store rows added under "store:<holdKey>". No store rows → the website cell itself. */
export function mergeStoreHolds(webHolds, storeHolds) {
  if (!storeHolds || typeof storeHolds !== "object") return webHolds;
  const out = { ...(webHolds && typeof webHolds === "object" ? webHolds : {}) };
  for (const [k, row] of Object.entries(storeHolds)) out[`${STORE_HOLD_PREFIX}${k}`] = row;
  return out;
}

/** Both exact cells for pid/sizeKey, side by side, merged. `get(path)` → value. A failed read rejects (callers already handle a failed holds read). */
export async function readHoldsCell(get, pid, sizeKey) {
  const [web, store] = await Promise.all([
    get(`${ONLINE_RESERVATIONS_PATH}/${pid}/${sizeKey}`),
    get(`${CUSTOMER_ORDER_HOLDS_PATH}/${pid}/${sizeKey}`),
  ]);
  return mergeStoreHolds(web, store);
}

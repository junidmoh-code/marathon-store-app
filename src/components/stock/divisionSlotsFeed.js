// S99-DISPLAYSIGN2 (Junid, 17 Dec 2026): Pine and Concrete devices draw the
// display sign too. They have never had a display feed because the only feed
// is the WHOLE /settings/displaySlots node (every division, ~700 KB now).
// This reads ONLY the live slots of the device's own division — one shared
// per-shop listener for each of its two shops — never the whole node.
//
// Both shops, because S94 can store a division send under either shop of the
// division (registerShopFor), whichever shop the device sits in.
//
// Pure: no firebase, no react.
import { DISPLAY_SLOTS_ROOT } from "./displaySlots";

const SAFE = /^[A-Za-z0-9_-]+$/;
export const DIVISION_SLOT_SHOPS_MAX = 2;

/** The shop ids whose slots a device outside Section 2 should read: its own
 *  division's stores, at most two, in a stable order. [] when the device is a
 *  Section 2 device (it has the whole-node feed already) or has no division. */
export function divisionSlotShops(storeIds, { onSection2Hubs = false, ownShop = null } = {}) {
  if (onSection2Hubs || !Array.isArray(storeIds)) return [];
  const ids = [...new Set(storeIds.filter((s) => typeof s === "string" && SAFE.test(s)))].sort();
  // The device's own shop always stays in, even if the registry ever lists more than two.
  const own = ids.includes(ownShop) ? [ownShop] : [];
  return [...own, ...ids.filter((s) => s !== ownShop)].slice(0, DIVISION_SLOT_SHOPS_MAX).sort();
}

/** The path of one shop's slots, or null (hooks take null as "do not read"). */
export const divisionSlotPath = (shop) =>
  (typeof shop === "string" && SAFE.test(shop) ? `${DISPLAY_SLOTS_ROOT}/${shop}` : null);

/** { shop: slots } from the per-shop reads, shaped like the whole node so every
 *  existing reader of displaySlots works unchanged. Not settled until EVERY
 *  shop has answered; an error on any shop settles it as an error. */
export function combineDivisionSlots(shops, states) {
  if (!shops.length) return { value: null, settled: false, error: false };
  const sts = shops.map((_, i) => states[i] || { value: null, settled: false, error: false });
  const error = sts.some((s) => s.error);
  const settled = error || sts.every((s) => s.settled);
  if (!settled || error) return { value: null, settled, error };
  const value = {};
  shops.forEach((shop, i) => { value[shop] = sts[i].value || {}; });
  return { value, settled: true, error: false };
}

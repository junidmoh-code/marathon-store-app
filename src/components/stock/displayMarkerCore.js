// ─── THE DISPLAY MARKER'S OTHER TWO SOURCES, AND THE LAST-PAIR RULE (S70) ────
//
// Junid, 12 Dec 2026 (S70-DISPLAYLAG): a display was requested, sent and
// registered, yet the assistant view drew no display marker on any size. The
// marker read ONE map — live slots booked at the hub that serves the size
// (displayUnitsByCell(slots, servingHub)) — and two real displays fall outside
// it:
//
//   1. A REGISTERED display whose slot names no hub, or a different hub from
//      the one serving the size. The wall-walk "On the wall" registration books
//      the slot at the hub that held the size at that moment, which is null when
//      none did or the stock read had not answered (86 live slots on
//      12 Dec), and a shoe that later moves hub keeps its old booking. The wall
//      still holds the pair, but the serving-hub map never saw it.
//
//   2. A SENT display that no shop has registered yet. The new-stock request
//      (displayOnArrival.js, Junid 9 Dec) names a DIVISION, not a shop, so the
//      warehouse's Send has no shop to write a slot for: it records the size on
//      the ORDER only, and shop devices cannot read that order (the order feed
//      is shop-scoped, and /orders ids recycle daily). Until someone does the
//      wall walk, the pair stands on a wall with no marker anywhere.
//
// Both are now marker sources. They stay MARKER-ONLY: the pull lane, the
// availability gate and the aged-display rule still read the serving hub's
// slots alone, so nothing here can make a size orderable or a pull possible.
//
// Pure module: no firebase. displaySentStore.js is the writer.

import { slotIsLive } from "./displaySlots";
import { stockSizeKey } from "../../utils/sizeKey";

export const DISPLAY_SENT_ROOT = "settings/displaySent";
const SAFE = /^[^.#$/[\]\s]+$/;
export const divisionSentKey = (division) => `division_${division}`;
export function displaySentPath(division, productId) {
  if (division === null || division === undefined || !SAFE.test(String(division))) return null;
  if (!productId || !SAFE.test(String(productId))) return null;
  return `${DISPLAY_SENT_ROOT}/${divisionSentKey(division)}/${productId}`;
}

// A sent-but-unregistered display is trusted for the two-week rotation and no
// longer: past that the pair has rotated, sold or been walked, and a marker
// with nothing behind it is worse than none.
export const DISPLAY_SENT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const keyOf = (pid, sizeKey) => `${pid}::${sizeKey}`;
const bump = (out, key, store) => {
  (out[key] ||= { units: 0, stores: [], unverified: 0 });
  out[key].units += 1;
  if (store) out[key].stores.push(store);
};

/**
 * Live registered displays at THESE stores, whatever hub they are booked at.
 * `stores` is the device's own side of the network (Marathon PE + Trophy for
 * a Section 2 shop) so a Concrete wall never marks a PE size box.
 */
export function sectionMarkerUnits(slots, stores) {
  const out = Object.create(null);
  const allowed = new Set(stores || []);
  for (const [store, byPid] of Object.entries(slots || {})) {
    if (!allowed.has(store)) continue;
    for (const [pid, slot] of Object.entries(byPid || {})) {
      if (!slotIsLive(slot)) continue;
      bump(out, keyOf(pid, slot.sizeKey), store);
    }
  }
  return out;
}

/**
 * S107 (Junid): ONE display per product per division. Among the stores of one
 * section only the NEWEST live slot of a product survives (newest `at`; a tie
 * goes to the greater store id; a slot with no `at` loses to one that has it).
 * Mirrors functions/displayRows/divisionOneDisplay.cjs so the sign is right
 * even before the server has cleared the older slot. Non-live slots pass through,
 * as do stores whose section is unknown. Pure: returns a NEW object, never mutates.
 */
export function oneDisplayPerDivision(slots, sectionOfStore) {
  const out = {};
  const best = new Map(); // `${section}\u0000${pid}` -> { store, at }
  const beats = (a, b) => {
    const ah = typeof a.at === "string" && a.at.length > 0, bh = typeof b.at === "string" && b.at.length > 0;
    if (ah !== bh) return ah;
    if (ah && a.at !== b.at) return a.at > b.at;
    return a.store > b.store;
  };
  for (const [store, byPid] of Object.entries(slots || {})) {
    const sec = sectionOfStore ? sectionOfStore(store) : null;
    if (sec === null || sec === undefined) continue;
    for (const [pid, slot] of Object.entries(byPid || {})) {
      if (!slotIsLive(slot)) continue;
      const k = `${sec}\u0000${pid}`;
      const cand = { store, at: slot.at };
      const cur = best.get(k);
      if (!cur || beats(cand, cur)) best.set(k, cand);
    }
  }
  for (const [store, byPid] of Object.entries(slots || {})) {
    const sec = sectionOfStore ? sectionOfStore(store) : null;
    const next = {};
    for (const [pid, slot] of Object.entries(byPid || {})) {
      if (sec !== null && sec !== undefined && slotIsLive(slot) && best.get(`${sec}\u0000${pid}`)?.store !== store) continue;
      next[pid] = slot;
    }
    out[store] = next;
  }
  return out;
}

/**
 * Sent division displays nobody has registered yet. S107: sends are registered
 * as slots (S94) and a division has ONE display per product, so the entry stops
 * counting the moment ANY shop of its division holds a live slot for that
 * product, at ANY size, registered at or after the send: that slot is the
 * division's current display. An older slot does not hide a newer send. Also stops after DISPLAY_SENT_MAX_AGE_MS.
 */
export function divisionSentUnits(sentNode, { division, slots, divisionStores, nowMs }) {
  const out = Object.create(null);
  if (division === null || division === undefined) return out;
  const byPid = (sentNode || {})[divisionSentKey(division)] || {};
  for (const [pid, e] of Object.entries(byPid)) {
    if (!e || typeof e.sizeKey !== "string" || !e.sizeKey || e.sizeKey === "_") continue;
    const t = Date.parse(e.at);
    if (!Number.isFinite(t) || (Number.isFinite(nowMs) && nowMs - t > DISPLAY_SENT_MAX_AGE_MS)) continue;
    // A live slot at least as new as the send is the division's current display (S94 registers
    // every send as a slot). An OLDER slot does not hide a newer send whose slot write never landed.
    if ((divisionStores || []).some((s) => { const sl = slots?.[s]?.[pid];
      return slotIsLive(sl) && typeof sl.at === "string" && typeof e.at === "string" && sl.at >= e.at; })) continue;
    bump(out, keyOf(pid, e.sizeKey), null);
  }
  return out;
}

/** The glyph's answer for one size: the serving hub's own slots first (the
 *  behaviour before S70), then this side's registered walls, then a sent pair
 *  still waiting for its wall walk. */
export function displayMarkerFor(key, { servingMap, sectionMap, sentMap, outSize = false }) {
  // S95: on an OUT size the sign must come from a LIVE slot only. A sent
  // marker is never cleared when its pair sells, so on a size with no stock it
  // could outlive the display for up to two weeks (S95-DISPLAYSIGN).
  return servingMap?.[key] || sectionMap?.[key] || (outSize ? null : sentMap?.[key]) || null;
}

// ─── THE LAST PAIR IS THE DISPLAY (Junid, 12 Dec 2026) ───────────────────────
// "Last pair" = the hub serving that shop holds qty 1 of that size AND the
// registered display for THAT shop is that size. Displays are hub stock,
// counted in the hub, so the one unit the hub holds IS the pair on the wall:
// ordering it as a normal size sends the warehouse looking for a pair that
// does not exist. Central and the other hubs are deliberately not counted.
//
// `cellQty` is the hub cell's BOOKED quantity (not availability net of
// promises): the rule is about what physically exists. A slot booked at
// another hub is a different hub's stock and never matches; a slot with no
// hub on it (older wall-walk registrations) is taken at the serving hub,
// because that is the hub the registration would have named had it read it.
export function lastPairDisplay({ slots, store, productId, size, hub, cellQty }) {
  if (!store || !productId || !size || !hub) return null;
  if (Number(cellQty) !== 1) return null;
  const slot = slots?.[store]?.[productId];
  if (!slotIsLive(slot)) return null;
  if (slot.sizeKey !== stockSizeKey(String(size))) return null;
  if (slot.bookedHub && slot.bookedHub !== hub) return null;
  return { store, size: String(size), hub };
}

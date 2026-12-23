// ─── THE ORDER LIST STAYS STILL (S145-REDESIGN) ──────────────────────────────
// Shoes with no stock stand last (Junid, 27 Nov 2026) and the popular ones
// first. Both answers land after the screen opens, and a list that re-sorts
// under a finger opens the wrong shoe. So the list waits for them, never longer
// than a second, and once it is on the screen it keeps its order.
// Only the ORDER is held. Which shoes are in the list, and how each row looks
// (sold out, price, name), always follow the engine at once.
import { useEffect, useMemo, useRef, useState } from "react";

export const LONGEST_WAIT = 1000;

/** Is an answer that decides the order still on its way? No hubs yet counts as waiting: the shop's hubs come first, their stock after. */
export function orderWaits(S) {
  const hubs = S.sneakerHubsOfShop;
  if (!hubs.length || hubs.some((h) => { const st = S.sneakerCellsOf(h); return !st.settled && !st.error; })) return true;
  return S.mode === "sneaker" && S.popularItems === null;
}

export function useOrderAnswered(S) {
  const place = `${S.effectiveShop}|${S.mode}`, waiting = orderWaits(S);
  const [shown, setShown] = useState(null);
  useEffect(() => {
    if (shown === place) return undefined;
    if (!waiting) { setShown(place); return undefined; }
    const t = setTimeout(() => setShown(place), LONGEST_WAIT);
    return () => clearTimeout(t);
  }, [shown, place, waiting]);
  return !waiting || shown === place;
}

/** The live list in the order that is on the screen. New products stand at the end until the next fresh order. */
export function keepOrder(list, ids) {
  const at = new Map(ids.map((id, i) => [id, i]));
  if (list.every((p, i) => at.get(p.id) === i)) return list;
  const known = list.filter((p) => at.has(p.id)).sort((a, b) => at.get(a.id) - at.get(b.id));
  return [...known, ...list.filter((p) => !at.has(p.id))];
}

/** A fresh order comes only when nobody can be aiming at a row: another shop, mode or search, an order just placed, or the screen was away. */
export function useHeldOrder(S, answered, active) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const see = () => setAway(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", see);
    return () => document.removeEventListener("visibilitychange", see);
  }, []);
  const held = useRef(null), list = S.photoGrid;
  const free = !answered || !active || away || S.splitOn;
  const key = `${S.effectiveShop}|${S.mode}|${S.deferredSearch}`, placed = S.lastOrders[0]?.id;
  return useMemo(() => {
    const h = held.current;
    if (free || !list.length) { held.current = null; return list; }
    if (!h || h.key !== key || (placed && placed !== h.placed)) { held.current = { key, placed, ids: list.map((p) => p.id) }; return list; }
    const now = keepOrder(list, h.ids);
    held.current = { ...h, ids: now.map((p) => p.id) };
    return now;
  }, [list, free, key, placed]);
}

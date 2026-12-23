// ─── WHAT LIES ABOVE THE WHOLE APP (S145-REDESIGN, newapp/lead-frame) ─────────
// Two things may never be covered and may cover nothing: today's "Working in <other shop>" banner (mounted by AuthGate,
// outside the new app, and in front of it, until backHome has passed) and the warning about a wrong clock. They stand
// at the top, and the app's frame starts below them at their real height, which is two lines on a narrow phone. So the
// top bar with Back, an alert, a sheet and the keyboard all keep clear of them. Nobody away and the clock right: 0.
import { useLayoutEffect, useState } from "react";
import { isAwayFromHome, useActiveStore } from "../../utils/activeStore";

export const BANNER = '[data-testid="store-away-banner"]', CLOCK = "[data-nx-clock]";
/** banner: where today's banner ends (0: not there, or hidden). clock: how tall the warning is. seen: how far the phone
 *  has moved the page up for its keyboard. → where the warning goes, and where the app starts. */
export function placeOver({ banner = 0, clock = 0, seen = 0 }) { const strip = Math.max(banner, seen); return { strip, over: clock ? strip + clock : banner }; }
export function measureOver(seen = 0, typing = false) {
  const b = document.querySelector(BANNER)?.getBoundingClientRect(), c = document.querySelector(CLOCK), banner = b?.height ? b.bottom : 0;
  c?.toggleAttribute("data-under", banner > 0);   // under the banner it needs no room for the phone's own status bar
  c?.toggleAttribute("data-fold", typing);         // with the keyboard up a small phone has no room for five lines: then one
  const { strip, over } = placeOver({ banner, clock: c?.offsetHeight || 0, seen });
  if (c) c.style.top = `${strip}px`;
  return over;
}

const subs = new Set();
/** The warning came or went. */
export const overChanged = () => subs.forEach((f) => f());
/** Calls fit before the screen is painted whenever one of the two comes, goes, or wraps. */
export function useOver(fit) {
  const s = useActiveStore(), away = isAwayFromHome(s), [n, again] = useState(0);
  useLayoutEffect(() => { const f = () => again((x) => x + 1); subs.add(f); return () => subs.delete(f); }, []);
  useLayoutEffect(() => {
    fit(); if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => fit()); for (const q of [BANNER, CLOCK]) { const e = document.querySelector(q); if (e) ro.observe(e); }
    return () => ro.disconnect();
  }, [fit, away, s.activeShop, s.homeShop, n]);
}

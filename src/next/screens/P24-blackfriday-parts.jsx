// ─── P24: PIECES BOTH SALE SCREENS USE (S145-REDESIGN) ───────────────────────
import React, { useEffect } from "react";
import { Warn, cx } from "../kit";
import { useNav, useScreen } from "../nav";

// BUTTONS THAT WRITE (Junid, 23 Dec 2026, 22:55): off, with "Not tested yet", until the action's same-writes job AND
// its review have passed. An action is named here only then. Nothing else in these screens decides it.
// The photo stages sheet asked at Generate is P22's (C320, StageAsk.jsx): Generate stays off here until P22 gives it.
export const TESTED = new Set([]);
export const tested = (action) => TESTED.has(action);
export const NOT_TESTED = "Not tested yet";
/** One line at the top of a screen while any of its saving buttons is off. */
export const NotTestedNote = ({ actions }) => (actions.every(tested) ? null
  : <div className="nx-note" role="note" data-testid="not-tested"><Warn text="Not tested yet. The buttons that save, post or make photos are off until each is checked on made-up data." /></div>);

/** A button that saves: off until tested, and then the old card's own tap. */
export function Act({ act, kind = "grey", red, disabled, onClick, children, ...p }) {
  const ok = tested(act);
  return <button type="button" className={cx("nx-cap", kind === "grey" && "nx-cap--grey", kind === "tint" && "nx-cap--tint", red && "nx-red")} disabled={!ok || disabled} onClick={ok ? onClick : undefined} {...p}>{children}</button>;
}

/**
 * THE OLD ENGINES READ THE WINDOW'S SCROLL (pull to refresh, "has he scrolled yet", the saved place, "load more").
 * In the new app the page scrolls inside its own box, so while the screen is up the window's scroll is that box's.
 * Put back exactly as it was when the screen goes. `ready`: the Page was drawn afresh (another box).
 */
export function useWindowIsPage(ready) {
  const nav = useNav(), scr = useScreen();
  useEffect(() => {
    const el = nav.scrollers.get(scr.id);
    if (!el || typeof window === "undefined") return undefined;
    const had = Object.getOwnPropertyDescriptor(window, "scrollY"), to = window.scrollTo, by = window.scrollBy;
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => el.scrollTop });
    window.scrollTo = (a, b) => (typeof a === "object" ? el.scrollTo(a) : el.scrollTo(a || 0, b || 0));
    window.scrollBy = (a, b) => (typeof a === "object" ? el.scrollBy(a) : el.scrollBy(a || 0, b || 0));
    const tell = () => window.dispatchEvent(new Event("scroll"));
    el.addEventListener("scroll", tell, { passive: true });
    return () => {
      el.removeEventListener("scroll", tell);
      if (had) Object.defineProperty(window, "scrollY", had); else delete window.scrollY;
      window.scrollTo = to; window.scrollBy = by;
    };
  }, [nav.scrollers, scr.id, ready]);
}

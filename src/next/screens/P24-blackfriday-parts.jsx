// ─── P24: PIECES BOTH SALE SCREENS USE (S145-REDESIGN) ───────────────────────
import React, { useEffect } from "react";
import { Warn, cx } from "../kit";
import { useNav, useScreen } from "../nav";

// BUTTONS THAT WRITE (Junid, 23 Dec 2026, 22:55): off, with "Not tested yet", until the action's same-writes job AND
// its review have passed. An action is named here only then. Nothing else in these screens decides it.
// The photo stages sheet asked at Generate is P22's (C320, StageAsk.jsx): Generate stays off here until P22 gives it.
export const TESTED = new Set([]);
// THE SAME-WRITES JOBS (scripts/diag/newapp/writes/P24-blackfriday.mjs) must press them on made-up data: `qa.p24.writes`
// switches them on ONLY where window.__qa exists (the made-up database of the QA build, scripts/diag/signal-studio),
// never on the preview or live. What posts, pays or starts a photo is never switched on this way, not even there:
// Generate, Find online, Repost, Done approving, the posting schedule, a sale price (it queues the WhatsApp post), Replace.
export const NEVER_QA = new Set(["generate", "findOnline", "repost", "postNow", "schedule", "sale", "replace"]);
export const qaWrites = () => { try { return typeof window !== "undefined" && !!window.__qa && window.localStorage.getItem("qa.p24.writes") === "1"; } catch { return false; } };
export const tested = (action) => TESTED.has(action) || (!NEVER_QA.has(action) && qaWrites());
export const NOT_TESTED = "Not tested yet";
/** One line at the top of a screen while any of its saving buttons is off. */
export const NotTestedNote = ({ actions }) => (actions.every(tested) ? null
  : <div className="nx-note" role="note" data-testid="not-tested"><Warn text="Not tested yet. The buttons that save, post or make photos are off until each is checked on made-up data." /></div>);

/** A button that saves: off until tested, and then the old card's own tap. */
export function Act({ act, kind = "grey", red, disabled, onClick, children, ...p }) {
  const ok = tested(act);
  return <button type="button" className={cx("nx-cap", kind === "grey" && "nx-cap--grey", kind === "tint" && "nx-cap--tint", red && "nx-red")} disabled={!ok || disabled} onClick={ok ? onClick : undefined} data-act={act} {...p}>{children}</button>;
}

/**
 * THE OLD ENGINES READ THE WINDOW'S SCROLL (pull to refresh, "has he scrolled yet", the saved place, "load more").
 * In the new app the page scrolls inside its own box, so while the screen is up the window's scroll is that box's.
 * Only while the screen is on top in the tab in front: put back exactly as it was when it goes, when another screen is
 * pushed over it, or when another tab comes in front (the screen stays alive there; every other screen sees the real
 * window). `ready`: the Page was drawn afresh (another box).
 */
export function useWindowIsPage(ready) {
  const nav = useNav(), scr = useScreen();
  const on = scr.active !== false && scr.top !== false;
  useEffect(() => {
    const el = on && nav.scrollers.get(scr.id);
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
  }, [nav.scrollers, scr.id, ready, on]);
}

// ─── P24: PIECES BOTH SALE SCREENS USE (S145-REDESIGN) ───────────────────────
import React, { useEffect } from "react";
import { Page, State, Warn, cx } from "../kit";
import { openOldApp } from "../registry";
import { useNav, useScreen } from "../nav";
import { writeSwitch } from "../writes";

// BUTTONS THAT WRITE (Junid, 23 Dec 2026, 22:55): off, with "Not tested yet", until the job's same-writes test
// (scripts/diag/newapp/writes/P24-blackfriday.mjs) AND its review have passed. One key per write job; a key goes in
// PASSED only with the run and the review that proved it named in the commit. The one switch is src/next/writes.js.
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
// What posts, pays or starts a photo stays off here even in the made-up-data build, where every other write is on:
// Generate (paid photos; it also needs P22's stage sheet), Find online (paid search), Repost, Done approving and the
// posting schedule (WhatsApp posts), a sale price (it queues the WhatsApp post), Replace photo (the phone's picker).
export const KEEP_OFF = new Set(["generate", "findOnline", "repost", "postNow", "schedule", "sale", "replace"]);
/** May this write job's button be pressed? */
// THE SELECTION (bf.select) follows the opening (bf.open): the old card saves the owner's ticks whenever they change,
// also on a tab change and on "Show under 13" (they clear them), so selection writes are allowed exactly when the
// screen may open at all — one key, as today. (S145B review, 24 Dec.)
const keyOf = (job) => (job === "bf.select" ? "bf.open" : job);
export const tested = (job) => !KEEP_OFF.has(job) && mayWrite(keyOf(job));
/** The handler, only when its job may write: `if (!tested(job)) return;` first, always. */
export const guard = (job, fn) => (...a) => { if (!tested(job)) return undefined; return fn(...a); };
export const NOT_TESTED = "Not tested yet";
// A row's photo, whole: fitted inside its frame (contain), never cut by it, as the opened photo is.
export const WHOLE = Object.freeze({ objectFit: "contain" });

/** The card saves things just by opening, and that is not tested yet: nothing runs here, today's app opens instead. */
export function NotOpened({ title, screenKey }) {
  return (
    <Page title={title}>
      <State icon="warning" title={NOT_TESTED} text="This card saves things as soon as it opens. Until that is checked on made-up data, use it in the current app."
        action={{ text: "Open in the Current App", kind: "fill", onClick: () => openOldApp(screenKey) }} />
    </Page>
  );
}
/** One line at the top of a screen while any of its saving buttons is off. */
export const NotTestedNote = ({ actions }) => (actions.every(tested) ? null
  : <div className="nx-note" role="note" data-testid="not-tested"><Warn text="Not tested yet. The buttons that save, post or make photos are off until each is checked on made-up data." /></div>);

/** A button that saves: off until tested, and then the old card's own tap. */
export function Act({ act, kind = "grey", red, disabled, onClick, children, ...p }) {
  const ok = tested(act);
  return <button type="button" className={cx("nx-cap", kind === "grey" && "nx-cap--grey", kind === "tint" && "nx-cap--tint", red && "nx-red")} disabled={!ok || disabled} onClick={ok && onClick ? guard(act, onClick) : undefined} data-act={act} {...p} title={ok ? p.title : NOT_TESTED}>{children}</button>;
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
  const on = !!scr.active;   // the nav says active only for the screen on top in the tab in front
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

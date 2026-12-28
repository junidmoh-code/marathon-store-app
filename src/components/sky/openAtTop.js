// ─── EVERY SCREEN OPENS AT THE TOP (Junid, 25 Dec 2026) ──────────────────────
// "When you open a tab, it doesn't open from the top. It opens from the middle." The page is one scroller shared by
// every screen, so a new screen used to start wherever the last one had been left. One rule for all of them: a new
// screen, a new tab and an opened item all start at 0. Only Back does not: a screen come back to stands where it was left
// (Junid, 26 Dec 2026; wayBack.js). Nothing here runs while a person scrolls.
import { useEffect, useLayoutEffect, useRef } from "react";
import { backInPlace, letGoOfPlace } from "./wayBack.js";

let opens = 0;                       // how many times something was opened since the app loaded
export const opensSoFar = () => opens;
const bootHash = typeof window === "undefined" ? "" : window.location?.hash || "";
/** True when the app itself was started (or reloaded) on this address, and nothing has been opened since. */
export const reloadedOn = (re) => opens === 0 && re.test(bootHash);

/** Put the page, and any big scrolling pane inside it, back to the top now. */
export function toTop() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if ((window.scrollY || 0) !== 0) { try { window.scrollTo(0, 0); } catch { /* no layout (tests) */ } }
  if (typeof document.querySelectorAll !== "function") return;
  const tall = (window.innerHeight || 0) * 0.4;
  for (const el of document.querySelectorAll("#root *") || []) {
    if (el.scrollTop > 0 && el.clientHeight > tall && !el.closest("[data-photo-viewer]")) el.scrollTop = 0;
  }
}

// Two things in iPhone Safari move a screen AFTER it has opened: the rest of a flick (tap Back while the page still
// glides), and Safari's own bottom bar growing back, which shoves the page about 40 px up. So a newly opened screen is
// held at the top for a moment, and let go the instant a finger, a wheel or a key asks for something.
// Safari's bar can do it as late as two seconds after (seen 25 Dec), so on a touch screen the hold lasts until the first
// touch, or 6 seconds. With a mouse it is short: dragging a scroll bar tells the page nothing.
export const HOLD_MS = 1500, HOLD_TOUCH_MS = 6000;
const touchScreen = () => { try { return !!window.matchMedia?.("(any-pointer: coarse)")?.matches; } catch { return false; } };
let release = null;
export function holdAtTop() {
  release?.();
  if (typeof window === "undefined" || !window.addEventListener) return;
  const asks = ["touchstart", "pointerdown", "wheel", "keydown"], bar = window.visualViewport;
  const typing = () => /^(INPUT|TEXTAREA)$/.test((typeof document === "undefined" ? null : document.activeElement)?.tagName || "");   // the phone's keyboard moves the page itself
  const keep = () => { if (typing()) { done(); return; } if ((window.scrollY || 0) !== 0) toTop(); };
  const looks = setInterval(keep, 150);   // the bar can move the page without a scroll event
  const done = () => {
    clearInterval(looks); clearTimeout(end);
    window.removeEventListener("scroll", keep); window.removeEventListener("resize", keep); bar?.removeEventListener?.("resize", keep);
    asks.forEach((a) => window.removeEventListener(a, done, true));
    if (release === done) release = null;
  };
  const end = setTimeout(done, touchScreen() ? HOLD_TOUCH_MS : HOLD_MS);
  release = done;
  window.addEventListener("scroll", keep, { passive: true }); window.addEventListener("resize", keep); bar?.addEventListener?.("resize", keep);
  asks.forEach((a) => window.addEventListener(a, done, { capture: true, passive: true }));
}

/** Something in the app itself wants to scroll the new screen (a notification opening on its order): it may. */
export const letGoOfTop = () => { release?.(); letGoOfPlace(); };

/** Call with what names the screen on view. When it changes, the new screen starts at the top. */
export function useOpenAtTop(key, { first = false } = {}) {
  const seen = useRef(first ? null : { key }), changed = useRef(first);
  const fresh = !seen.current || seen.current.key !== key;
  // Before paint, so the old offset is never seen.
  useLayoutEffect(() => {
    if (!fresh) return;
    const start = seen.current !== null;
    seen.current = { key };
    changed.current = true;
    if (start) opens += 1;
    if (backInPlace()) { release?.(); return; }
    toTop();
    if (start) holdAtTop();
  });
  // Once more on the next two frames: Safari puts its own remembered offset back after a hash change or Back.
  useEffect(() => {
    // Only for the one that changed: a row of tabs that merely appears while someone reads never moves the page.
    if (!changed.current || typeof requestAnimationFrame === "undefined") return undefined;
    changed.current = false;
    const n = opens;
    if (!n) return undefined;
    const top = () => { if (!backInPlace()) toTop(); };
    let id = 0;
    id = requestAnimationFrame(() => { if (n === opens) top(); id = requestAnimationFrame(() => { if (n === opens) top(); }); });
    return () => { if (typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(id); };
  }, [key]);
}

/** Safari and Chrome keep an offset per history entry; this app always opens at the top instead. */
export function ownScroll() {
  try { if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual"; } catch { /* not allowed */ }
}

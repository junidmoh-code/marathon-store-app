// ─── EVERY SCREEN OPENS AT THE TOP (Junid, 25 Dec 2026) ──────────────────────
// "When you open a tab, it doesn't open from the top. It opens from the middle." The page is one scroller shared by
// every screen, so a new screen used to start wherever the last one had been left. One rule for all of them: a new
// screen, a new tab, an opened item and Back all start at 0. Nothing here runs while a person scrolls.
import { useEffect, useLayoutEffect, useRef } from "react";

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

// A flick keeps the page gliding for a moment. Tap Back during that glide and the rest of it used to carry the NEXT
// screen down (seen in iPhone Safari). So a screen opened mid-glide is held at the top until the glide has died, and
// let go the moment a finger, a wheel or a key asks for something.
let moved = 0;
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("scroll", () => { moved = now(); }, { passive: true });
export const HOLD_MS = 900;
let release = null;
export function holdAtTop() {
  release?.();
  if (typeof window === "undefined" || !window.addEventListener) return;
  const asks = ["touchstart", "pointerdown", "wheel", "keydown"];
  const keep = () => { if ((window.scrollY || 0) !== 0) toTop(); };
  const timer = setTimeout(() => release?.(), HOLD_MS);
  const done = () => { clearTimeout(timer); window.removeEventListener("scroll", keep); asks.forEach((a) => window.removeEventListener(a, done, true)); release = null; };
  release = done;
  window.addEventListener("scroll", keep, { passive: true });
  asks.forEach((a) => window.addEventListener(a, done, { capture: true, passive: true }));
}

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
    const gliding = start && now() - moved < 700;   // read before toTop, which scrolls too
    toTop();
    if (gliding) holdAtTop();
  });
  // Once more on the next two frames: Safari puts its own remembered offset back after a hash change or Back.
  useEffect(() => {
    // Only for the one that changed: a row of tabs that merely appears while someone reads never moves the page.
    if (!changed.current || typeof requestAnimationFrame === "undefined") return undefined;
    changed.current = false;
    const n = opens;
    if (!n) return undefined;
    let id = 0;
    id = requestAnimationFrame(() => { if (n === opens) toTop(); id = requestAnimationFrame(() => { if (n === opens) toTop(); }); });
    return () => { if (typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(id); };
  }, [key]);
}

/** Safari and Chrome keep an offset per history entry; this app always opens at the top instead. */
export function ownScroll() {
  try { if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual"; } catch { /* not allowed */ }
}

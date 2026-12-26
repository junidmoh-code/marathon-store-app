// ─── PHOTOS ON SCREEN FIRST, AND ALONE (S161 round three, 26 Dec 2026) ───────
// The order wall builds cards 2.5 screens around the view, about 40 photos. Asked
// for together they share the line, so the six on screen came as slowly as the 34
// that are not. Here an <img> waits without an address until it is its turn:
//   1. what is on screen: all at once, whatever else is going on;
//   2. then, once those are in, the nearest others, a few at a time.
// A flick re-sorts what waits, so the photos under the finger are always next.
// Nothing is ever stuck: with nothing on screen loading, the others go on.
export const AHEAD = 4;                  // off-screen photos on the line together
export const STALE_MS = 8000;            // one that never answers stops holding up the rest
const waiting = new Map();               // <img> → { url, go }
const flying = new Map();                // <img> → when it started
let planned = false, listening = false;

const nearness = (el) => {               // 0 = on screen, else px away; a hidden pane is last
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return Infinity;
  return r.bottom > 0 && r.top < window.innerHeight ? 0 : r.top >= window.innerHeight ? r.top - window.innerHeight + 1 : 1 - r.bottom;
};

function release(el, on, now) {
  const { url, go } = waiting.get(el);
  waiting.delete(el); flying.set(el, now);
  el.fetchPriority = on ? "high" : "low";
  go?.(el);
  el.src = url;
}

export function pump() {
  planned = false;
  const now = performance.now();
  for (const [el, at] of flying) if (now - at > STALE_MS) flying.delete(el);
  if (waiting.size) {
    const order = [...waiting.keys()].map((el) => [nearness(el), el]).sort((a, b) => a[0] - b[0]);
    let first = 0, ahead = 0;
    for (const el of flying.keys()) nearness(el) === 0 ? first++ : ahead++;   // where it is NOW: it may have been scrolled in, or away
    for (const [d, el] of order) {
      if (d === 0) { release(el, true, now); first++; }
      else if (!first && ahead < AHEAD) { release(el, false, now); ahead++; }
      else break;
    }
  }
  listen(waiting.size > 0);
}

let frame = 0, timer = 0;
const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; pump(); }); };
function listen(yes) {
  if (yes === listening) return;
  listening = yes;
  if (yes) { document.addEventListener("scroll", onScroll, { capture: true, passive: true }); timer = setInterval(pump, STALE_MS); }
  else { document.removeEventListener("scroll", onScroll, { capture: true }); clearInterval(timer); }
}
// One look for all the cards of a commit, before the browser paints them.
function plan() { if (!planned) { planned = true; queueMicrotask(pump); } }

export const canQueue = () => typeof IntersectionObserver !== "undefined" && typeof document !== "undefined";
/** `go(el)` runs just before the address is set. */
export function enqueue(el, url, go) { waiting.set(el, { url, go }); plan(); }
/** It loaded or failed. */
export function finished(el) { const had = waiting.delete(el) | flying.delete(el); if (had) plan(); }
/** It left the page. Half-fetched, it stops: the line belongs to what is on screen. */
export function left(el) {
  if (flying.has(el) && !el.complete) el.removeAttribute?.("src");
  finished(el);
}
/** Is any photo on the line right now? */
export function photosLoading() {
  const now = performance.now();
  for (const at of flying.values()) if (now - at <= STALE_MS) return true;
  return false;
}
export function _resetPhotoQueueForTests() { waiting.clear(); flying.clear(); listen(false); planned = false; }

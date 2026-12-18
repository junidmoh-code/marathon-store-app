// S124: page pinch-zoom is locked app-wide (S105: viewport meta + touch-action + gesturestart
// guard). The Warehouse tab alone needs it back, to zoom into product pictures. This module
// owns the lock so the Warehouse view can lift it while it is on screen and put it back,
// at 1x, the instant it leaves. Nothing here is a setting; no reload.
export const LOCKED_VIEWPORT = "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover";
// The viewport as it was before the S105 lock.
export const UNLOCKED_VIEWPORT = "width=device-width, initial-scale=1.0, viewport-fit=cover";
// Forces iOS/Android to snap back to 1x; the plain locked value alone does not re-evaluate.
const SNAP_VIEWPORT = "width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover";

let zoomAllowed = false;
let guardInstalled = false;

function viewportMeta() {
  return typeof document === "undefined" ? null : document.querySelector('meta[name="viewport"]');
}

// iOS Safari starts a pinch with gesturestart; the meta alone is ignored there. Called once from main.jsx.
export function installGestureGuard() {
  if (guardInstalled || typeof document === "undefined") return;
  if (!(navigator.maxTouchPoints > 0 || (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches))) return;
  guardInstalled = true;
  document.addEventListener("gesturestart", (e) => { if (!zoomAllowed) e.preventDefault(); }, { passive: false });
}

export function pageZoomAllowed() { return zoomAllowed; }

let owner = 0;

function snapTo1x(token) {
  const m = viewportMeta();
  if (!m) return;
  m.setAttribute("content", SNAP_VIEWPORT);
  m.setAttribute("content", LOCKED_VIEWPORT);
  // Browsers re-apply the scale on a later frame, and iOS can ignore a single attempt:
  // keep nudging (bounded) until the visual viewport really is back at 1x.
  if (typeof requestAnimationFrame !== "function") return;
  let tries = 0;
  const step = () => {
    if (zoomAllowed || token !== owner) return; // Warehouse was re-entered: leave it alone
    const scale = typeof window !== "undefined" && window.visualViewport ? window.visualViewport.scale : 1;
    if (scale <= 1.001 || tries++ >= 12) { m.setAttribute("content", LOCKED_VIEWPORT); return; }
    m.setAttribute("content", SNAP_VIEWPORT);
    requestAnimationFrame(() => { if (!zoomAllowed && token === owner) m.setAttribute("content", LOCKED_VIEWPORT); requestAnimationFrame(step); });
  };
  requestAnimationFrame(step);
}

// Lift the lock. Returns the function that puts it back (and snaps the page to 1x).
// Only the latest caller's restore acts, so a late stale restore cannot re-lock an open Warehouse.
export function allowPageZoom() {
  const token = ++owner;
  zoomAllowed = true;
  const meta = viewportMeta();
  // touch-action stays "manipulation" (S105): that already allows pinch and keeps double-tap
  // from zooming the page while staff tap quickly.
  if (meta) meta.setAttribute("content", UNLOCKED_VIEWPORT);
  return function restorePageZoomLock() {
    if (token !== owner) return;
    owner++;
    zoomAllowed = false;
    snapTo1x(owner);
  };
}

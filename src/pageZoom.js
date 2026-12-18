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

// Lift the lock. Returns the function that puts it back (and snaps the page to 1x).
export function allowPageZoom() {
  const meta = viewportMeta();
  zoomAllowed = true;
  if (meta) meta.setAttribute("content", UNLOCKED_VIEWPORT);
  document.documentElement.style.touchAction = "auto";
  return function restorePageZoomLock() {
    zoomAllowed = false;
    document.documentElement.style.touchAction = "";
    const m = viewportMeta();
    if (m) {
      m.setAttribute("content", SNAP_VIEWPORT);
      m.setAttribute("content", LOCKED_VIEWPORT);
    }
    // Some browsers only re-apply the scale on the next frame.
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (zoomAllowed) return;
        const mm = viewportMeta();
        if (mm) { mm.setAttribute("content", SNAP_VIEWPORT); requestAnimationFrame(() => { if (!zoomAllowed) mm.setAttribute("content", LOCKED_VIEWPORT); }); }
      });
    }
  };
}

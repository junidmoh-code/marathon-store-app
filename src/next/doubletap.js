// One double tap is one tap. When the first tap opens or closes something (a sheet, an alert, a message, a screen), or takes a row
// out of a list, the second lands on whatever is under the finger then: it could mark ANOTHER order as sent. So a tap at the same
// spot, straight after one that hit a different window, screen or moving row, does nothing. A quick tap anywhere else, or twice on
// the same thing, works as always.
const MS = 450, NEAR = 40;   // the queue's own pause between two buttons is 450 ms too (screens/hub.jsx)
/** A page's own Back. The Close of a full-screen window looks the same and lies on the same spot, but is not one. */
const isBack = (t) => !!t?.closest?.(".nx-back") && !t.closest(".nx-hold");
const placeOf = (t) => t?.closest?.("[data-glide], .nx-hold, .nx-screen") || null;

/** Decides for each tap whether it is the second half of a double tap on something that has since moved away. */
export function doubleTap() {
  let last = null;
  return (e) => {
    if (!e.detail) return false;                                  // a key, or a click made by the code: not a finger
    // The moment of the tap itself, not of now: a busy tablet hears the second one late.
    const at = placeOf(e.target), t = e.timeStamp, back = isBack(e.target);
    const same = last && t - last.t < MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < NEAR;
    if (same && at !== last.at && !(back && last.back)) return true;   // Back twice is two steps back
    last = { at, t, back, x: e.clientX, y: e.clientY };
    return false;
  };
}

export function watchDoubleTap() {
  const second = doubleTap(); const on = (e) => { if (second(e)) { e.preventDefault(); e.stopImmediatePropagation(); } };
  window.addEventListener("click", on, true);
  return () => window.removeEventListener("click", on, true);
}

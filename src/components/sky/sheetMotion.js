// ─── WHAT MOVES A SHEET, WITHOUT WRITING A STYLE (Junid, 26 Dec 2026) ────────
// This app's CSS has hundreds of [style*="…"] rules, so writing an element's style makes the browser match a large part of
// the page again: about 8 ms a frame on a slowed phone (measured by r3-glass). An animation that stands paused is moved by
// its clock instead, and matches nothing. So while a finger is down the sheet and its dimming are two paused animations,
// px for ms; a release is one ordinary animation from there to the end, which the browser runs without us.
//
//   at(y)          put it there (finger down)          hold(y)   take it over where it is
//   to(…, done)    let it go, then `done` once         stay(y)   at rest: one style, no animation
//   shown()        where it stands on the screen now, or null when it is simply at rest
// Where an element cannot animate, the same calls write the transform.
const UP = 400, DOWN = 4000;                         // the paused animation's reach, px above and below its place

const place = (y) => `translate3d(0,${Number(y.toFixed(2))}px,0)`;
/** How much of the dimming is left with the sheet at y. Pure. */
export const dimAt = (y, rest, height) => (y > rest ? Math.max(0, Math.min(1, 1 - (y - rest) / Math.max(1, height - rest))) : 1);
const shift = (el) => { const m = /matrix(3d)?\((.+)\)/.exec(getComputedStyle(el).transform); if (!m) return 0; const n = m[2].split(","); return Number(m[1] ? n[13] : n[5]) || 0; };

export function mover(panel, dimOf) {
  const can = typeof panel.animate === "function";
  let held = null, dimHeld = null, dim = null, run = null, dimRun = null, timer = null, air = false, entered = false;
  // Without animations the release is a CSS transition; the finger never has one.
  const ease = (t) => { if (can) return; panel.style.transition = t ? `transform ${t}` : ""; if (dim) dim.style.transition = t ? `opacity ${t}` : ""; };
  const drop = (a) => { try { a?.cancel(); } catch { /* already gone */ } };
  const clearRun = () => { clearTimeout(timer); timer = null; drop(run); drop(dimRun); run = dimRun = null; air = false; ease(""); };
  const clearHeld = () => { drop(held); drop(dimHeld); held = dimHeld = null; };
  const write = (y, rest, height) => { panel.style.transform = y ? place(y) : ""; if (dim) dim.style.opacity = y > rest ? String(dimAt(y, rest, height)) : ""; };
  // The opening movement is over the moment anything of ours moves it.
  const enter = () => { if (entered) return; entered = true; panel.style.animation = "none"; if (dim) dim.style.animation = "none"; };
  const at = (y, rest, height) => {
    if (!held) { write(y, rest, height); return; }
    held.currentTime = y + UP; if (dimHeld) dimHeld.currentTime = (1 - dimAt(y, rest, height)) * 1000;
  };
  const hold = (y, rest, height) => {
    dim = dimOf();
    if (can && !held) {
      held = panel.animate([{ transform: place(-UP) }, { transform: place(DOWN) }], { duration: UP + DOWN, fill: "both", easing: "linear" }); held.pause();
      if (dim?.animate) { dimHeld = dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1000, fill: "both", easing: "linear" }); dimHeld.pause(); }
    }
    at(y, rest, height); clearRun(); enter();        // the new place is set before the old movement is let go: no jump between
  };
  const stay = (y, rest, height) => { dim = dimOf(); write(y, rest, height); clearRun(); clearHeld(); };
  const to = (from, end, g, rest, height, done) => {
    dim = dimOf(); enter();
    const over = () => { if (!air) return; air = false; clearTimeout(timer); done(); };
    if (can) {
      const o = { duration: g.ms, easing: g.ease, fill: "both" }, a = panel.animate([{ transform: place(from) }, { transform: place(end) }], o);
      const b = dim?.animate ? dim.animate([{ opacity: dimAt(from, rest, height) }, { opacity: dimAt(end, rest, height) }], o) : null;
      clearRun(); clearHeld(); run = a; dimRun = b; air = true; a.onfinish = over;
    } else { clearRun(); ease(`${g.ms}ms ${g.ease}`); air = true; write(end, rest, height); }
    timer = setTimeout(over, g.ms + 60);             // a page put away mid-movement may never say it finished
  };
  return {
    at, hold, stay, to, moving: () => air,
    shown: () => (air || !entered ? shift(panel) : null),
    off: () => { clearRun(); clearHeld(); panel.style.transform = ""; if (dim) dim.style.opacity = ""; },
  };
}

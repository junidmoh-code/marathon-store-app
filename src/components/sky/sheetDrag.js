// ─── EVERY SHEET FOLLOWS THE FINGER (Junid, 25 Dec 2026; made cheap 26 Dec) ──
// "Swiping down … should have smooth motion, same like iPhone." One drag part for every bottom sheet in the app
// (SkySheet, SkyOverlay's sheet, DragSheet). While a finger drags, the sheet moves with it exactly, and the dimming
// fades in step; on release it carries the finger's speed (the speed AT release) to where it belongs.
//
//   • CHEAP BY CONSTRUCTION. The size and the scrolling are read once, when the finger goes down. While it is down the
//     only thing that happens, once a frame, is that two paused animations are set to a place (sheetMotion.js): no style
//     is written (this app's CSS has hundreds of [style*=…] rules: one style write re-matches hundreds of elements), no
//     layout is read, nothing in React runs. The release is one animation handed to the browser's compositor.
//   • The sheet moves only when its own content is at the top; otherwise the content scrolls as always, and once it has
//     been scrolled no listener of ours can hold that scrolling up (`arm`).
//   • Closing calls the sheet's own onClose, once: the same function as its X. `canClose` false (busy): it gives a
//     little, and comes back.
//   • A list taller than its first height opens to the full height on a drag up (`rest`).
//   • A drag never ends as a tap on whatever was under the finger.
//   • With reduced motion it follows the finger, and then simply is where it belongs.
import { useEffect, useRef } from "react";
import { attachSheetKeyboard } from "./sheetKeyboard.js";
import { mover } from "./sheetMotion.js";
import "../../styles/r3-sheets.css";

export const CLOSE_PX = 120, FLICK = 0.5;         // px, px per ms
const SLOP = 6, AHEAD_MS = 250, SAMPLE_MS = 90;
export const calm = () => { try { return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; } };

/** Past an end, the sheet gives less and less, as on an iPhone. */
export const give = (over, room = 240) => (over <= 0 ? 0 : (over * room * 0.55) / (room + over * 0.55));

/** The speed of the last moments of the drag (px per ms), not of the whole of it. */
export function speedOf(samples, now) {
  const last = samples[samples.length - 1];
  if (!last || now - last.t > SAMPLE_MS) return 0;               // held still before letting go: no speed
  const first = samples.find((s) => last.t - s.t <= SAMPLE_MS) || last;
  return last.t === first.t ? 0 : (last.y - first.y) / (last.t - first.t);
}

/** Where a released sheet goes. `rest` is its first height (0 = there is only one), `height` = off the screen. */
export function landing({ y, v, rest = 0, height, canClose = true }) {
  const stops = rest > 0 ? [0, rest] : [0];
  // Where it is heading counts, as on an iPhone: a gentle flick from low down closes, a finger already going back up does not.
  if (canClose && y > rest && (v > FLICK || y + v * AHEAD_MS - rest > Math.min(CLOSE_PX, height * 0.35))) return height;
  if (v > FLICK) return stops.find((s) => s > y) ?? stops[stops.length - 1];
  if (v < -FLICK) return [...stops].reverse().find((s) => s < y) ?? 0;
  return stops.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));
}

/** The one curve from the finger to the end: it starts at the finger's own speed and never stops short. Pure. */
export function glide(from, to, v, closing = false) {
  const far = to - from, way = Math.abs(far); if (way < 0.5) return null;
  const ms = Math.round(closing ? Math.min(300, Math.max(140, way / Math.max(1.9, Math.abs(v) * 0.9))) : 340);
  const slope = (v * ms) / far;                                    // the finger's speed, as this curve counts speed
  const x1 = Math.min(0.18, 1 / Math.max(1, Math.abs(slope))), y1 = Math.max(-0.5, Math.min(1, slope * x1));
  const n = (x) => Number(x.toFixed(3));
  return { ms, ease: `cubic-bezier(${n(x1)}, ${n(y1)}, ${closing ? "0.6, 0.9" : "0.3, 1"})` };
}

const overflows = (e) => e.scrollHeight > e.clientHeight + 1, scrolls = (e) => /auto|scroll/.test(getComputedStyle(e).overflowY);
const scrollers = (el, panel) => {
  const out = [];
  for (let e = el; e; e = e.parentElement) {
    if (overflows(e) && scrolls(e)) out.push(e);
    if (e === panel) break;
  }
  return out;
};

/** Attach the drag to a panel. Returns how to take it off again. `opts()` is read afresh at each drag. */
export function attachSheetDrag(panel, dimOf, opts) {
  let d = null, y = 0, rest = 0, height = 1, closed = false, dragged = 0, paint = 0, late = false, keys = null, gone = null;
  let opening = false, home = 0;   // grabbed before it had finished coming in, and the height it is on its way to
  const now = () => performance.now(), go = mover(panel, dimOf);
  const draw = () => { paint = 0; go.at(y, rest, height); };
  const soon = () => { if (!paint) paint = requestAnimationFrame(draw); };
  const measure = () => { height = panel.offsetHeight || 1; rest = Math.min(Number(opts().rest?.() || 0), height - 80); if (rest < 60 || keys?.room()) rest = 0; /* too little more to show to stop on the way */ };
  const finish = (to) => {
    y = to;
    if (to < height) { opening = false; go.stay(y, rest, height); if (late) { late = false; resize(); } keys?.check(); return; }
    if (closed) return; closed = true;
    opts().onClose?.();
    // Still here a moment later: the caller said no (a question first, a save running). It comes back up.
    gone = setTimeout(() => { if (panel.isConnected && closed) { closed = false; settle(rest); } }, 260);
  };
  const settle = (to, v = 0) => {
    cancelAnimationFrame(paint); paint = 0;
    const closing = to >= height, end = closing ? height + 24 : to, g = calm() ? null : glide(y, end, v, closing);
    if (!g) { finish(to); return; }
    if (!closing) home = to;
    go.to(y, end, g, rest, height, () => finish(to));
  };
  // Nothing in it to scroll: the browser is told so (data-fits, r3-sheets.css). Else it begins a scroll of its own under every
  // pull, though we refuse it, and works each frame twice: Checkout lost 18 to 26 pictures a drag, 0 with this. Nothing may
  // ever be left that cannot scroll, so it is looked at again whenever the size, the keyboard or anything inside changes (rows or a
  // photo that arrive, a list or a text box that fills up), at most ten times a second and never under a finger; and at each touch.
  let fits = false;
  const setFits = (on) => { if (on === fits) return; fits = on; if (on) panel.setAttribute("data-fits", ""); else panel.removeAttribute("data-fits"); };
  const fit = () => { if (panel.querySelectorAll) setFits(opts().enabled?.() !== false && !overflows(panel) && ![...panel.querySelectorAll("*")].some((e) => overflows(e) && scrolls(e))); };
  let looking = null; const look = () => { if (!looking) looking = setTimeout(() => { looking = null; if (d || go.moving()) { late = true; return; } fit(); }, 100); };
  const inside = typeof MutationObserver === "function" && panel.querySelectorAll ? new MutationObserver(look) : null;
  // Everything that has to be read is read here, once, before anything moves.
  const start = (x, cy, target, touch, at) => {
    d = null;
    if (closed || opts().enabled?.() === false) return;
    if (target.closest?.("input[type=range],[data-nodrag],canvas,video") || (target === document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    const caught = go.moving(), shown = go.shown();                // in the air, or still coming in: it stops under the finger
    measure(); const from = shown === null ? y : shown;            // y itself changes only when it is really taken hold of
    if (caught) { y = from; go.hold(y, rest, height); }
    const boxes = scrollers(target, panel); if (boxes.length) setFits(false);
    d = { x, cy, at: from, from: cy, mode: caught ? "caught" : "wait", atRest: rest > 0 && y >= rest - 1,
      grab: !!target.closest?.(".sky-sheet__handle,.sky-ovl__handle,.sky-dsheet__handle"), scrolled: boxes.some((e) => e.scrollTop > 0), samples: [{ y: cy, t: at || now() }] };
  };
  // → true when this move is the sheet's (the browser must not scroll with it)
  const move = (x, cy, at) => {
    if (!d || d.mode === "other") return false;
    d.samples.push({ y: cy, t: at || now() }); if (d.samples.length > 12) d.samples.shift();
    if (d.mode !== "drag") {
      const dy = cy - d.cy, dx = x - d.x;
      if (!dy && !dx) return false;
      if (d.mode === "wait") {
        if (Math.abs(dx) > Math.abs(dy)) { d.mode = "other"; return false; }
        if (!d.grab && (dy < 0 ? !d.atRest : d.scrolled)) { d.mode = "other"; return false; }
        d.mode = "near";
      }
      if (Math.abs(dy) < SLOP) return true;
      d.mode = "drag"; d.from = cy;                                    // no jump: it counts from here
      // Still coming in: from where it is NOW, not where it was at touch-down. What is left of its way up is not a pull down
      // (`low`): only the finger's own movement since the grab can close it, so opening a sheet never closes it by itself.
      const live = go.shown(); if (live !== null) { d.at = live; if (live > y + 1) { opening = true; home = y; } }
      d.low = opening ? Math.max(0, d.at - home) : 0;
      y = d.at; go.hold(y, rest, height);
    }
    const to = d.at + (cy - d.from), can = opts().canClose?.() !== false;
    const floor = d.low ? Math.max(rest, d.at) : rest;
    y = to < 0 ? -give(-to) : !can && to > floor ? floor + give(to - floor) : to;
    dragged = now(); soon(); return true;
  };
  // `at` is when the finger moved, not when a busy phone got round to it: a flick on a slow phone is still a flick.
  const end = (at) => {
    if (!d) return; const was = d; d = null;
    if (was.mode === "caught") dragged = now();
    if (was.mode === "caught") { settle(landing({ y, v: 0, rest, height, canClose: false })); return; }
    if (was.mode !== "drag") { if (late) { late = false; resize(); } keys?.check(); return; }   // a keyboard that came up meanwhile was left waiting
    const v = was.lost ? 0 : speedOf(was.samples, at || now()); dragged = now();
    settle(landing({ y: y - was.low, v, rest, height, canClose: opts().canClose?.() !== false && !was.lost }), v);
  };
  const lost = () => { if (d) d.lost = true; end(); };

  const ts = (e) => { dragged = 0; if (e.touches.length > 1) { lost(); return; } const t = e.touches[0]; start(t.clientX, t.clientY, e.target, true, e.timeStamp); };
  const tm = (e) => { if (!d || e.touches.length > 1) return; if (d.mode === "wait" && !e.cancelable) { d.mode = "other"; return; } const t = e.touches[0]; if (move(t.clientX, t.clientY, e.timeStamp) && e.cancelable) e.preventDefault(); };
  const te = (e) => { if (!e.touches.length) end(e.timeStamp); };
  // A listener that may say "do not scroll" makes the browser wait for it before it scrolls. Ours stands only while a pull
  // down could be the sheet's: with the content at its top. Scrolled away from there it is passive, and holds nothing up.
  let armed = null; const down = new Set();
  const arm = (on) => { if (armed === on) return; if (armed !== null) panel.removeEventListener("touchmove", tm); armed = on; panel.addEventListener("touchmove", tm, { passive: !on }); };
  // A mouse drags by the handle and the header only: elsewhere it selects text and scrolls.
  let letGo = null;   // the mouse listeners of a drag under way
  const md = (e) => {
    if (e.pointerType === "touch" || e.button !== 0) return; const g = e.target.closest?.("[data-sheet-grab]");
    if (!g || e.target.closest?.("button,a,input,select,textarea")) return;
    start(e.clientX, e.clientY, e.target, false);
    const mm = (m) => { if (m.pointerId === e.pointerId) move(m.clientX, m.clientY); };
    const mu = (m) => { if (m.pointerId !== e.pointerId) return; letGo?.(); if (m.type === "pointercancel") lost(); else end(); };
    letGo?.(); letGo = () => { letGo = null; window.removeEventListener("pointermove", mm); window.removeEventListener("pointerup", mu); window.removeEventListener("pointercancel", mu); };
    window.addEventListener("pointermove", mm, { passive: true }); window.addEventListener("pointerup", mu); window.addEventListener("pointercancel", mu);
  };
  // …and while it stands at its first height, anything that scrolls it (a wheel, the Tab key, the phone keyboard) opens it fully.
  const scrolled = (e) => {
    const t = e?.target; if (t && "scrollTop" in t) { if (t.scrollTop > 0) down.add(t); else down.delete(t); for (const x of down) if (x.isConnected === false) down.delete(x); arm(!down.size); }
    if (rest && !d && !go.moving() && y >= rest - 1) settle(0);
  };
  const resize = () => { if (d || go.moving()) { late = true; return; } if (closed) return; const was = y; measure(); fit(); if (was > rest) { y = rest; go.stay(y, rest, height); } };
  const resized = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  const click = (e) => { if (dragged && now() - dragged < 350) { e.stopPropagation(); e.preventDefault(); } };
  panel.addEventListener("touchstart", ts, { passive: true }); arm(true);
  panel.addEventListener("touchend", te, { passive: true }); panel.addEventListener("touchcancel", lost, { passive: true });
  panel.addEventListener("pointerdown", md); window.addEventListener("click", click, true); panel.addEventListener("scroll", scrolled, { capture: true, passive: true }); resized?.observe(panel);
  inside?.observe(panel, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "style", "open", "hidden"] }); for (const t of ["load", "input"]) panel.addEventListener(t, look, { capture: true, passive: true });
  // A list taller than its first height opens at that height, already in place for the entrance.
  measure(); fit(); if (rest) { y = rest; go.stay(y, rest, height); }
  // The phone keyboard needs the whole sheet: it opens fully, with its content above the keys.
  keys = attachSheetKeyboard(panel, { busy: () => !!d || go.moving(), onRoom: () => { measure(); fit(); if (y) settle(rest); } });
  return () => {
    cancelAnimationFrame(paint); clearTimeout(gone); letGo?.(); keys.off(); d = null;
    setFits(false); go.off();   // the same panel may stand elsewhere next (a turned phone): it takes no offset along
    panel.removeEventListener("touchstart", ts); panel.removeEventListener("touchmove", tm); panel.removeEventListener("touchend", te); panel.removeEventListener("touchcancel", lost);
    panel.removeEventListener("pointerdown", md); window.removeEventListener("click", click, true); panel.removeEventListener("scroll", scrolled, { capture: true }); resized?.disconnect();
    clearTimeout(looking); inside?.disconnect(); for (const t of ["load", "input"]) panel.removeEventListener(t, look, { capture: true });
  };
}

/** `panelRef` moves, `dimRef` fades. Everything else is read when it is needed, so a render never restarts a drag. */
export function useSheetDrag(panelRef, dimRef, { open = true, enabled = true, canClose = true, onClose, rest = null }) {
  const now = useRef({}); now.current = { enabled, canClose, onClose, rest };
  useEffect(() => {
    const el = panelRef.current;
    if (!open || !el?.addEventListener || typeof document === "undefined" || typeof requestAnimationFrame !== "function") return undefined;
    return attachSheetDrag(el, () => dimRef?.current || null, () => ({
      onClose: () => now.current.onClose?.(), enabled: () => now.current.enabled, canClose: () => now.current.canClose, rest: () => now.current.rest?.(el) || 0,
    }));
  }, [open, panelRef, dimRef]);
}

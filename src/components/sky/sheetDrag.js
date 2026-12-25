// ─── EVERY SHEET FOLLOWS THE FINGER (Junid, 25 Dec 2026) ─────────────────────
// "Swiping down … should have smooth motion, same like iPhone." One drag part for every bottom sheet in the app
// (SkySheet, SkyOverlay's sheet, SheetRoot). While a finger drags, the sheet moves with it exactly, and the dimming
// fades in step; on release it carries the finger's speed (the speed AT release) and settles with a spring.
//
//   • Only transform and opacity are written, once a frame, straight on the elements: no React render, no layout.
//   • The sheet moves only when its own content is at the top; otherwise the content scrolls as always.
//   • Closing calls the sheet's own onClose, once: the same function as its X. `canClose` false (busy, or a sheet that a
//     tap outside does not close either): it gives a little, and comes back.
//   • A list taller than its first height opens to the full height on a drag up (`expand`).
//   • A drag never ends as a tap on whatever was under the finger.
//   • With reduced motion it follows the finger, and then simply is where it belongs.
import { useEffect, useRef } from "react";
import { attachSheetKeyboard } from "./sheetKeyboard.js";
import "../../styles/r3-sheets.css";

export const CLOSE_PX = 120, FLICK = 0.5;         // px, px per ms
const SLOP = 6, AHEAD_MS = 250, SAMPLE_MS = 90, STIFF = 420, DAMP = 38;   // a spring that settles in about a third of a second, hardly past its end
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

/** One frame of the spring (px, px per ms, ms). */
export function spring(y, v, to, dt) {
  let p = y - to, w = v * 1000; const n = Math.max(1, Math.ceil(dt / 4)), h = Math.min(dt, 64) / 1000 / n;
  for (let i = 0; i < n; i++) { w += (-STIFF * p - DAMP * w) * h; p += w * h; }
  return { y: p + to, v: w / 1000 };
}

const scrollers = (el, panel) => {
  const out = [];
  for (let e = el; e; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) out.push(e);
    if (e === panel) break;
  }
  return out;
};
const shiftOf = (el) => { const m = /matrix(3d)?\((.+)\)/.exec(getComputedStyle(el).transform); if (!m) return 0; const n = m[2].split(","); return Number(m[1] ? n[13] : n[5]) || 0; };

/** Attach the drag to a panel. Returns how to take it off again. `opts()` is read afresh at each drag. */
export function attachSheetDrag(panel, dimOf, opts) {
  let d = null, y = 0, v = 0, raf = 0, rest = 0, height = 1, closed = false, dragged = 0, paint = 0, dim = null, keys = null;
  const now = () => performance.now();
  const draw = () => {
    paint = 0;
    panel.style.transform = y ? `translate3d(0,${y.toFixed(2)}px,0)` : "";
    if (dim) dim.style.opacity = y > rest ? String(Math.max(0, Math.min(1, 1 - (y - rest) / Math.max(1, height - rest)))) : "";
  };
  const soon = () => { if (!paint) paint = requestAnimationFrame(draw); };
  const measure = () => { height = panel.offsetHeight || 1; rest = Math.min(Number(opts().rest?.() || 0), height - 80); if (rest < 60 || keys?.room()) rest = 0; /* too little more to show to stop on the way */ dim = dimOf(); };
  const still = () => { cancelAnimationFrame(raf); raf = 0; };
  const finish = (to) => {
    raf = 0;                                                           // at rest: the next touch is not "caught in mid-air", so content scrolls again
    y = to; v = 0; draw(); panel.style.willChange = ""; if (dim) dim.style.willChange = "";
    if (to < height) { keys?.check(); return; }
    if (closed) return; closed = true;
    opts().onClose?.();
    // Still here a moment later: the caller said no (a question first, a save running). It comes back up.
    setTimeout(() => { if (panel.isConnected && closed) { closed = false; settle(rest); } }, 260);
  };
  const settle = (to) => {
    still(); if (calm()) { finish(to); return; }
    let last = now(); const aim = to >= height ? to + 60 : to;       // leaves the screen at speed, not creeping
    const step = (t) => {
      const dt = Math.max(1, Math.min(64, t - last)); last = t;
      ({ y, v } = spring(y, v, aim, dt));
      if (to >= height ? y >= height - 1 : Math.abs(y - to) < 0.4 && Math.abs(v) < 0.02) { finish(to); return; }
      draw(); raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  const start = (x, cy, target, touch, at) => {
    if (closed || opts().enabled?.() === false) { d = null; return; }
    if (target.closest?.("input[type=range],[data-nodrag],canvas,video") || (target === document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) { d = null; return; }
    d = { x, cy, target, touch, mode: raf ? "caught" : "wait", samples: [{ y: cy, t: at || now() }] };
    if (raf) { still(); d.at = y; d.from = cy; }                       // caught in mid-air: it stops under the finger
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
        measure();
        const lists = scrollers(d.target, panel), up = dy < 0;
        const atRest = rest > 0 && y >= rest - 1;
        const grab = !!d.target.closest?.(".sky-sheet__handle,.sky-ovl__handle,.sky-dsheet__handle");
        if (!grab && (up ? !atRest : lists.some((e) => e.scrollTop > 0))) { d.mode = "other"; return false; }
        // The entrance may still be running: start from where the sheet IS.
        const shown = shiftOf(panel); if (Math.abs(shown - y) > 1) y = shown;
        panel.style.animation = "none"; panel.style.transition = "none"; if (dim) dim.style.animation = "none";
        d.mode = "near"; d.at = y;
      }
      if (Math.abs(dy) < SLOP) { if (d.at) soon(); return true; }
      d.mode = "drag"; d.from = cy;                                    // no jump: it counts from here
      if (!dim) measure();
      panel.style.willChange = "transform"; if (dim) dim.style.willChange = "opacity";
      opts().onDrag?.();
    }
    const to = d.at + (cy - d.from), can = opts().canClose?.() !== false;
    y = to < 0 ? -give(-to) : !can && to > rest ? rest + give(to - rest) : to;
    dragged = now(); soon(); return true;
  };
  // `at` is when the finger moved, not when a busy phone got round to it: a flick on a slow phone is still a flick.
  const end = (at) => {
    if (!d) return; const was = d; d = null;
    if (was.mode === "caught") dragged = now();
    if (was.mode === "caught" || was.mode === "near") { settle(landing({ y, v: 0, rest, height, canClose: false })); return; }
    if (was.mode !== "drag") return;
    if (paint) { cancelAnimationFrame(paint); draw(); }
    v = was.lost ? 0 : speedOf(was.samples, at || now()); dragged = now();
    settle(landing({ y, v, rest, height, canClose: opts().canClose?.() !== false && !was.lost }));
  };
  const lost = () => { if (d) d.lost = true; end(); };

  const ts = (e) => { dragged = 0; if (e.touches.length > 1) { lost(); return; } const t = e.touches[0]; start(t.clientX, t.clientY, e.target, true, e.timeStamp); };
  const tm = (e) => { if (!d || e.touches.length > 1) return; if (d.mode === "wait" && !e.cancelable) { d.mode = "other"; return; } const t = e.touches[0]; if (move(t.clientX, t.clientY, e.timeStamp) && e.cancelable) e.preventDefault(); };
  const te = (e) => { if (!e.touches.length) end(e.timeStamp); };
  // A mouse drags by the handle and the header only: elsewhere it selects text and scrolls.
  let letGo = null;   // the mouse listeners of a drag under way
  const md = (e) => {
    if (e.pointerType === "touch" || e.button !== 0) return; const g = e.target.closest?.("[data-sheet-grab]");
    if (!g || e.target.closest?.("button,a,input,select,textarea")) return;
    start(e.clientX, e.clientY, e.target, false);
    const mm = (m) => { if (m.pointerId === e.pointerId) move(m.clientX, m.clientY); };
    const mu = (m) => { if (m.pointerId !== e.pointerId) return; letGo?.(); if (m.type === "pointercancel") lost(); else end(); };
    letGo?.(); letGo = () => { letGo = null; window.removeEventListener("pointermove", mm); window.removeEventListener("pointerup", mu); window.removeEventListener("pointercancel", mu); };
    window.addEventListener("pointermove", mm); window.addEventListener("pointerup", mu); window.addEventListener("pointercancel", mu);
  };
  // …and while it stands at its first height, anything that scrolls it (a wheel, the Tab key, the phone keyboard) opens it fully.
  const scrolled = () => { if (rest && !d && !raf && y >= rest - 1) settle(0); };
  const resized = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (d || raf || closed) return; const was = y; measure(); if (was > rest) { y = rest; draw(); } }) : null;
  const click = (e) => { if (dragged && now() - dragged < 350) { e.stopPropagation(); e.preventDefault(); } };
  panel.addEventListener("touchstart", ts, { passive: true }); panel.addEventListener("touchmove", tm, { passive: false });
  panel.addEventListener("touchend", te, { passive: true }); panel.addEventListener("touchcancel", lost, { passive: true });
  panel.addEventListener("pointerdown", md); window.addEventListener("click", click, true); panel.addEventListener("scroll", scrolled, true); resized?.observe(panel);
  // A list taller than its first height opens at that height, already in place for the entrance.
  measure(); if (rest) { y = rest; draw(); }
  // The phone keyboard needs the whole sheet: it opens fully, with its content above the keys.
  keys = attachSheetKeyboard(panel, { busy: () => !!d || !!raf, onRoom: () => { measure(); if (y) settle(rest); } });
  return () => {
    still(); cancelAnimationFrame(paint); letGo?.(); keys.off();
    panel.style.transform = "";   // the same panel may stand elsewhere next (a turned phone): it takes no offset along
    panel.removeEventListener("touchstart", ts); panel.removeEventListener("touchmove", tm); panel.removeEventListener("touchend", te); panel.removeEventListener("touchcancel", lost);
    panel.removeEventListener("pointerdown", md); window.removeEventListener("click", click, true); panel.removeEventListener("scroll", scrolled, true); resized?.disconnect();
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

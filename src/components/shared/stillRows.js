// ─── A LONG LIST THAT NEVER MOVES BY ITSELF (Junid, 27 Dec 2026) ─────────────
// "Look at these, the photos checking, it's a big bug." A list that draws only the rows near the screen has to guess the
// height of the rows it has not drawn. When a guess was wrong it moved the PAGE by the difference, in the middle of a flick:
// an iPhone then loses the place, and other products stand where he was looking.
// Now the difference is taken up by the empty room above the rows ("debt"), so what is on the screen stays exactly where it is.
// The page itself is put right only when it stands still, by the same amount in the same frame: nothing is seen to move.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const NEAR = 1000;            // drawn behind the way he scrolls
const FAR = 2400;             // and ahead of it (5000 was filmed on 27 Dec 2026: no fewer bare moments, more long frames)
const SEEN = 200;             // the screen and this much around it is drawn at once, whatever it takes
const TRICKLE = 4;            // everything else: this many rows a frame, never a burst (a phone then paints late, seen on film)
const STILL_MS = 180;         // no scroll and no finger for this long: the page stands still

// ── does the page move? one set of listeners for all lists ──
const motion = { at: 0, finger: false, on: false, waiting: new Set(), timer: 0 };
const nowMs = () => Date.now();
export const pageMoves = () => motion.finger || nowMs() - motion.at < STILL_MS;
function whenStill() {
  clearTimeout(motion.timer);
  motion.timer = setTimeout(() => { if (pageMoves()) { if (!motion.finger) whenStill(); return; } for (const f of [...motion.waiting]) f(); }, STILL_MS + 20);
}
function watchMotion() {
  if (motion.on || typeof window === "undefined" || !window.addEventListener) return;
  motion.on = true;
  const o = { passive: true, capture: true };
  window.addEventListener("scroll", () => { motion.at = nowMs(); whenStill(); }, o);
  const finger = (e) => { motion.finger = !!(e.touches && e.touches.length); motion.at = nowMs(); whenStill(); };
  for (const n of ["touchstart", "touchend", "touchcancel"]) window.addEventListener(n, finger, o);
}

// The page is put somewhere else by the screen itself (the kept place): every list draws the rows that belong there now, in the same
// frame, instead of after the next scroll event. Just after opening, an iPhone still reports the old place for some frames: until it
// reports the new one (or TOLD_MS are over) the lists reckon with the place it was told.
const looks = new Set(), TOLD_MS = 500;
let told = null; // { y, at }
const notYet = () => {
  if (!told) return 0;
  const by = told.y - (window.scrollY || 0);
  if (Math.abs(by) < 2 || Date.now() - told.at > TOLD_MS) { told = null; return 0; }
  return by;
};
export const goTo = (y) => { window.scrollTo(0, y); told = { y, at: Date.now() }; for (const f of [...looks]) f(); };
/** What a list still owes the page (rows above whose real height came later) is given now: for a page nobody sees yet. */
export const settleNow = () => { for (const f of [...motion.waiting]) f(); };
const moveBy = (by) => { if (!told) { window.scrollBy(0, by); return; } told.y += by; window.scrollTo(0, told.y); };
export const handCame = () => { told = null; };

/** Which rows to draw: those between two heights, by their offsets. Pure. → [start, end) */
export function visibleRange(offsets, n, from, to) {
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid + 1] <= from) lo = mid + 1; else hi = mid; }
  let e = lo;
  while (e < n && offsets[e] < to) e++;
  return [lo, Math.max(e, Math.min(n, lo + 1))];
}

/**
 * The next rows to draw: towards `want`, at most `step` new rows at each end, but always all of `seen`. Pure.
 * p: drawn now, or null. → [start, end, more to come]
 */
export function trickle(p, want, seen, step) {
  if (!p || p[1] <= want[0] || p[0] >= want[1]) return [seen[0], seen[1], seen[0] > want[0] || seen[1] < want[1]];
  const s = Math.min(seen[0], Math.max(want[0], p[0] - step)), e = Math.max(seen[1], Math.min(want[1], p[1] + step));
  return [s, e, s > want[0] || e < want[1]];
}

/**
 * How far the drawn rows stand above their sums, so that the row he looks at keeps its place. Pure.
 * was: { keys, offsets, debt, pin } as last drawn; pin: the index of the first row on the screen (the number of rows
 * when the whole list is above it, 0 when it begins on the screen or below it).
 */
export function debtAfter(was, keys, offsets) {
  if (!was || !was.pin) return was ? was.debt : 0;
  if (was.pin >= was.keys.length) return offsets[keys.length] - (was.offsets[was.keys.length] - was.debt);
  const at = new Map(keys.map((k, i) => [k, i]));
  for (let i = was.pin; i < was.keys.length; i++) {
    const j = at.get(was.keys[i]);
    if (j !== undefined) return offsets[j] - (was.offsets[i] - was.debt);
  }
  return was.debt;
}

/**
 * The first row that may be drawn: those before it have no room on the page yet (it is still owed to them), and drawn all the
 * same they pushed every card on the screen down by their height, in the middle of a flick (27 Dec 2026, after Refresh). Pure.
 */
export function firstWithRoom(offsets, s, e, debt) {
  while (s < e - 1 && offsets[s] < debt - 0.5) s++;
  return s;
}

/**
 * rows, keyOf; heights: Map key → measured height (kept by the screen); learner: heightLearner(), shared by the lists of one screen.
 * → { box: ref for the element holding only the rows, s, e, above, below }. Each drawn row's element carries data-still.
 */
export function useStillRows({ rows, keyOf, heights, learner, first = 30 }) {
  const box = useRef(null);
  const was = useRef(null);                 // the list as it was last drawn, for the place
  const move = useRef(0);                   // to be scrolled in this very frame
  const seenY = useRef(0), down = useRef(true);
  const [ver, setVer] = useState(0);
  // Not a state: with another update still waiting, React works a state out again from its older value, the same range is then
  // a new one each time, and the screen never comes to rest (error 185, found by tapping "N new" after a flick).
  const range = useRef(null);               // null until the page can be measured
  const keys = useMemo(() => rows.map(keyOf), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const offsets = useMemo(() => { const o = [0]; for (let i = 0; i < rows.length; i++) o.push(o[i] + ((heights && heights.get(keys[i])) || learner.guess(rows[i]))); return o; }, [rows, keys, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const w = was.current;
  const debt = w && (w.offsets !== offsets || w.keys !== keys) ? debtAfter(w, keys, offsets) : w ? w.debt : 0;
  const n = rows.length;
  const now = useRef(null);
  const later = useRef(() => {});           // look again in the next frame
  now.current = { rows, keys, offsets, debt, n };

  /** The page put right: the room above gets its true height and the page moves by the same amount. */
  const settle = useCallback(() => {
    const c = was.current;
    if (!c || Math.abs(c.debt) < 1) return;
    move.current += c.debt;
    was.current = { ...c, debt: 0, pin: 0 };
    setVer((v) => v + 1);
  }, []);

  const look = useCallback((again = false) => {
    const el = box.current, c = now.current;
    if (!el || typeof el.getBoundingClientRect !== "function" || typeof window === "undefined") return;
    // The page is about to be put right with the next drawing: looked at now, the old sums came back and it was put right again and
    // again (27 Dec 2026: 53 px in every frame for a second).
    if (move.current) { later.current(); return; }
    const top = el.getBoundingClientRect().top - notYet(), vh = window.innerHeight || 800;
    const y = -top + c.debt;                 // the top of the screen, in the list's own sums
    if (y !== seenY.current) { down.current = y > seenY.current; seenY.current = y; }
    const pin = y <= 0 ? 0 : y >= c.offsets[c.n] ? c.n : visibleRange(c.offsets, c.n, y, y + 1)[0];
    was.current = { keys: c.keys, offsets: c.offsets, debt: c.debt, pin };
    const p = range.current, ahead = down.current;
    const want = visibleRange(c.offsets, c.n, y - (ahead ? NEAR : FAR), y + vh + (ahead ? FAR : NEAR));
    const seen = visibleRange(c.offsets, c.n, y - SEEN, y + vh + SEEN);
    // Right after a drawing only what is on the screen may be added; the rest waits for the next frame.
    const next = trickle(p, want, seen, again ? 0 : TRICKLE);
    if (!p || p[0] !== next[0] || p[1] !== next[1]) { range.current = [next[0], next[1]]; setVer((v) => v + 1); }
    if (next[2]) later.current();
    // At the very start of the list the room above cannot take the difference any more (too little of it, or a gap to be seen).
    if (Math.abs(c.debt) >= 1 && ((c.debt > 0 && y - NEAR < c.debt && top > -NEAR / 2) || (c.debt < 0 && top - c.debt > 0))) settle();
  }, [settle]);

  /** The drawn rows' real heights; true when one was new. Read before the frame is shown. */
  const measure = useCallback(() => {
    const el = box.current;
    if (!heights || !el || !el.querySelectorAll) return false;
    let changed = false;
    for (const c of el.children) {
      const k = c.getAttribute("data-still");
      if (!k) continue;
      const h = c.getBoundingClientRect().height;
      if (h > 0 && Math.abs(h - (heights.get(k) || 0)) > 0.5) { if (!heights.has(k)) { const row = now.current.rows[now.current.keys.indexOf(k)]; if (row) learner.add(row, h); } heights.set(k, h); changed = true; }
    }
    if (changed) setVer((v) => v + 1);
    return changed;
  }, [heights, learner]);

  useLayoutEffect(() => {
    if (measure()) return;                   // drawn once more with the true heights, before anything is shown
    if (move.current && typeof window !== "undefined" && window.scrollBy) { const by = move.current; move.current = 0; moveBy(by); }
    look(true);
    // Rows that came in above while the page stands still (Refresh far down): their room is given now, not in the next flick.
    if (was.current && Math.abs(was.current.debt) >= 1 && !pageMoves()) whenStill();
  });
  useLayoutEffect(() => { const f = () => look(true); looks.add(f); return () => { looks.delete(f); }; }, [look]);
  useEffect(() => {
    if (typeof window === "undefined" || !window.addEventListener) return undefined;
    watchMotion();
    motion.waiting.add(settle);
    let raf = 0;
    const on = () => { if (!raf && typeof requestAnimationFrame === "function") raf = requestAnimationFrame(() => { raf = 0; look(); }); };
    later.current = on; on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { later.current = () => {}; motion.waiting.delete(settle); window.removeEventListener("scroll", on); window.removeEventListener("resize", on); if (raf) cancelAnimationFrame(raf); };
  }, [look, settle]);
  // A list above this one grew or shrank, a row opened: looked at again without waiting for the next scroll.
  useEffect(() => {
    const el = box.current;
    if (typeof ResizeObserver === "undefined" || !el) return undefined;
    const ro = new ResizeObserver(() => { if (!measure()) look(true); });
    ro.observe(el); if (document.body) ro.observe(document.body);
    return () => ro.disconnect();
  }, [measure, look, n > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const [from, e] = range.current ? [Math.min(range.current[0], n), Math.min(range.current[1], n)] : [0, Math.min(n, first)];
  const s = firstWithRoom(offsets, from, e, debt);
  return { box, s, e, above: Math.max(0, offsets[s] - debt), below: Math.max(0, offsets[n] - offsets[e]) };
}

/**
 * The height a row not drawn yet will have: the average of the drawn rows that look like it (shapeOf), else of all.
 * After ENOUGH rows of a kind its average stands still, so the sums below do not keep changing.
 */
const ENOUGH = 12;
export function heightLearner(shapeOf, fallback) {
  const kinds = new Map(), all = [0, 0];
  const add = (c, h) => { if (c[1] < ENOUGH) { c[0] += h; c[1] += 1; } };
  return {
    add(row, h) { const k = shapeOf(row); if (!kinds.has(k)) kinds.set(k, [0, 0]); add(kinds.get(k), h); add(all, h); },
    guess(row) { const c = kinds.get(shapeOf(row)) || all; return c[1] ? Math.round(c[0] / c[1]) : fallback; },
  };
}

// ─── ONLY THE ROWS NEAR THE SCREEN ARE BUILT (Junid, 26 Dec 2026) ────────────
// "Make it as fast as possible … like the Photos app." One part for every long list. The list is cut into small groups;
// a group within a screen and a half of what is on view holds its real rows, any other is one empty box of the same
// height. So a list of 1,500 costs a phone about thirty rows, and the page is still its full length.
//
//   <NearRows items={list} keyOf={(p) => p.id} estimate={74} render={(p, i) => <Row p={p} />} />
//     items     the whole list, already filtered and sorted. Counts, ticks and "select all" work on it, never on rows drawn.
//     keyOf     an item's own key.
//     estimate  a row's height in px, margin included: only for rows not seen yet (the real height is learned).
//     render    (item, index) → the row, with no key needed. Keep it stable (useCallback) and rows memo: an unchanged group is skipped.
//     scroller  a ref to the box that scrolls; leave it out when the page itself does.
//     columns   cards side by side; give `className` (the grid) with it.
//     group     rows per group (8).    first: groups built before the first look (2).
//     margin    how far beyond the screen rows are built (rootMargin); a photo wall that is flicked fast wants more.
//     always    the key of an item that must exist (something is about to scroll to it).
//
// An empty box knows how many rows it stands for (--rows) and is aria-hidden: a screen's CSS can draw their shapes in it.
// A row's own state (half-typed text, an open menu) goes when it is scrolled far away: keep that in the screen. The group
// that holds the keyboard focus stays until the focus leaves it. A hidden pane keeps its rows. Printing draws everything. With no
// IntersectionObserver (tests, very old browsers) everything is drawn, as before.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

const MARGIN = "150% 0px";                               // a screen and a half above and below

/** The list cut into groups of `size`. Pure. */
export function groupsOf(items, size) { const out = []; for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size)); return out; }

const same = (a, b) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));

const scrollBoxOf = (el) => { for (let p = el?.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null; };

export default function NearRows({ items, keyOf, estimate, render, scroller = null, columns = 1, group = 8, first = 2, always = null, margin = MARGIN, className, style = null }) {
  const size = Math.max(1, group * columns);
  const old = useRef([]);
  // An unchanged group keeps its own array, so adding one item to a long list redraws one group.
  const groups = useMemo(() => { const g = groupsOf(items, size).map((x, i) => (old.current[i] && same(old.current[i], x) ? old.current[i] : x)); old.current = g; return g; }, [items, size]);
  const [unit, setUnit] = useState(estimate);              // a row's height, learned from the first real group
  const [all, setAll] = useState(() => typeof IntersectionObserver === "undefined");
  const watch = useRef(null), learned = useRef(false);
  if (!watch.current && !all) watch.current = { io: null, on: new Map() };

  useLayoutEffect(() => {
    const w = watch.current; if (!w) return undefined;
    const io = new IntersectionObserver((seen) => {
      for (const e of seen) {
        const r = e.boundingClientRect;
        if (!r.width && !r.height) continue;                // its pane is hidden: nothing was scrolled
        w.on.get(e.target)?.(e.isIntersecting, r.height);
      }
    }, { root: scroller?.current || scrollBoxOf(w.on.keys().next().value) || null, rootMargin: margin });
    w.io = io; for (const el of w.on.keys()) io.observe(el);
    return () => { io.disconnect(); w.io = null; };
  }, [scroller, all, margin]);

  useEffect(() => {
    if (!watch.current || typeof window === "undefined" || !window.addEventListener) return undefined;
    const before = () => flushSync(() => setAll(true)), after = () => setAll(false);
    window.addEventListener("beforeprint", before); window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); };
  }, []);

  const learn = useRef((h, rows) => { if (learned.current || !h || !rows) return; learned.current = true; setUnit(h / rows); }).current;
  return groups.map((g, i) => (
    <Group key={i} items={g} start={i * size} unit={unit} rows={Math.ceil(g.length / columns)} full={g.length === size} early={i < first}
      must={all || (always !== null && g.some((x) => keyOf(x) === always))} render={render} keyOf={keyOf} watch={watch.current} learn={learn} className={className} style={style} />
  ));
}

const Group = memo(function Group({ items, start, unit, rows, full, early, must, render, keyOf, watch, learn, className, style }) {
  const [near, setNear] = useState(early || !watch);
  const box = useRef(null), height = useRef(0), shown = useRef(near), what = useRef(items), inView = useRef(true);
  // Rows read again, or moved along by a new one, keep the height this box really had: an estimate put back in its place
  // would move every card below it, under the finger (27 Dec 2026). Another number of rows: the known height is not theirs.
  if (what.current !== items) { if (what.current.length !== items.length) height.current = 0; what.current = items; }
  const on = near || must; shown.current = on;
  useLayoutEffect(() => {
    const el = box.current; if (!watch || !el) return undefined;
    watch.on.set(el, (inside, h) => {
      if (shown.current && h) { height.current = h; if (full) learn(h, rows); }
      inView.current = inside;
      if (inside || !el.contains(document.activeElement)) setNear(inside);
    });
    watch.io?.observe(el);
    return () => { watch.on.delete(el); watch.io?.unobserve(el); };
  }, [watch, full, rows, learn]);
  // Kept off screen only for the focus: when that goes elsewhere, so do its rows. (Another app opened over
  // this one is a blur too, but the box still has the focus: it stays.)
  const left = (e) => { const el = e.currentTarget; if (!inView.current && el.contains(e.target) && !el.contains(e.relatedTarget) && !el.contains(document.activeElement)) setNear(false); };
  // flow-root: the last row's margin is inside the box, so the empty box is exactly as tall as the full one.
  const look = className ? style : { display: "flow-root", ...style };
  return (
    <div ref={box} className={className} onBlur={left} data-near={on ? "" : undefined} aria-hidden={on ? undefined : "true"}
      style={on ? look : { ...look, boxSizing: "border-box", height: height.current || Math.round(unit * rows), "--rows": rows }}>
      {on ? items.map((x, i) => <Row key={keyOf(x)} item={x} index={start + i} render={render} />) : null}
    </div>
  );
});

const Row = memo(function Row({ item, index, render }) { return render(item, index); });

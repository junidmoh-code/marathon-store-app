// ─── A LIST OF THOUSANDS (S145-REDESIGN) ─────────────────────────────────────
// Only the rows near the glass exist. Rows may have any height: each is measured
// before it is painted, and what the person is looking at stays where it is. While
// a finger or its momentum moves the list, corrections are held in a margin and
// put into the scroll position when it rests: iPhones stop dead when a script
// scrolls during momentum.
import React, { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import "./parts.css";
import { DayHeader } from "../kit";
import { anchorAt, drift, keepAnchor, layoutList, rowAt, visibleRange } from "./listmath";

const places = new Map();                 // list id → where it was
const HEAD = 44, REST = 160;
const now = () => performance.now();

/** Handlers that never change identity, so a memoised row is not drawn again because its parent was. */
export function useStable(on) {
  const last = useRef(on); last.current = on; const names = Object.keys(on || {}).join(",");
  return useMemo(() => Object.fromEntries(names.split(",").filter(Boolean).map((n) => [n, (...a) => last.current?.[n]?.(...a)])), [names]);
}

/** items (or sections: [{ key, label, count, note, items, open, onToggle }]), keyOf(item), Row (a component), props(item) → plain
 *  values for it. The row also gets rowKey and `on` (the handlers given here: on.open(rowKey)).
 *  estimate: a usual height. id: remembers the place when the list is taken away and comes back. showKey: scroll to this row.
 *  reset: back to the top when it changes (a new search, another segment). grouped: rounded blocks instead of plain rows. */
export function LongList({ items, sections, keyOf = (x) => x.id, Row, props = (x) => x, on, estimate = 60, id, showKey, reset, grouped, inset, api, label }) {
  const box = useRef(null), sc = useRef(null), sizes = useRef(new Map()), ro = useRef(null), seen = useRef(new WeakSet());
  const view = useRef({ from: 0, to: 1600 }), drawn = useRef([0, 0]), wanted = useRef(null), was = useRef(null);
  const shift = useRef(0), busy = useRef({ touch: false, at: -1e9, ours: null, timer: 0 }), keep = useRef(null), shown = useRef(null), top = useRef(0);
  const [version, measured] = useReducer((x) => x + 1, 0), [, draw] = useReducer((x) => x + 1, 0);
  const how = useRef({}); how.current = { keyOf, estimate };
  const secs = useMemo(() => sections || [{ key: "all", items }], [sections, items]);
  const m = useMemo(() => layoutList(secs, how.current.keyOf, sizes.current, how.current.estimate, HEAD, grouped ? 24 : 0), [secs, version, grouped]);
  const Cell = useMemo(() => memo(Row), [Row]), acts = useStable(on);

  const range = visibleRange(m, view.current.from, view.current.to); drawn.current = range;
  const rowIndexes = []; for (let i = range[0]; i < range[1]; i++) rowIndexes.push(i);
  const kept = keep.current != null ? m.at.get(keep.current) : null;       // the row being typed in stays, or its keyboard would close
  if (kept != null && (kept < range[0] || kept >= range[1])) rowIndexes.push(kept);

  const live = useRef({}); live.current.m = m;
  const fn = useMemo(() => {
    const glass = () => sc.current.getBoundingClientRect().top - box.current.getBoundingClientRect().top;   // top of the glass in list coordinates
    const scrollBy = (d) => { sc.current.scrollTop += d; busy.current.ours = sc.current.scrollTop; };
    const moving = () => busy.current.touch || now() - busy.current.at < REST - 20;
    const settle = () => { if (!shift.current || !box.current) return; const s = shift.current; shift.current = 0; box.current.style.marginTop = ""; scrollBy(-s); };
    const measure = () => {
      if (!box.current) return false; let changed = false;
      for (const n of box.current.querySelectorAll(".nx-ll__row")) {
        const k = n.dataset.key, h = n.getBoundingClientRect().height;
        if (!seen.current.has(n)) { seen.current.add(n); ro.current?.observe(n); }
        if (h > 0 && Math.abs(h - (sizes.current.get(k) ?? -1)) > 0.4) { changed ||= live.current.m.heights[live.current.m.at.get(k)] !== h; sizes.current.set(k, h); }
      }
      if (changed) measured(); return changed;
    };
    /** Is what is drawn enough for where we are? If not, draw. */
    const look = () => {
      const { m: q } = live.current; const y = glass(), h = sc.current.clientHeight, over = Math.max(600, h);
      const [a, b] = visibleRange(q, y - over * 0.45, y + h + over * 0.45);
      if (a < drawn.current[0] || b > drawn.current[1] || Math.abs(y - over - view.current.from) > over) { view.current = { from: y - over, to: y + h + over }; draw(); return true; }
      return false;
    };
    /** The list changed from `old` to m: what is on the glass now must stay there. Only the two layouts are compared, never a position
     *  noted earlier, because the glass may have moved since. */
    const hold = (old) => {
      const { m: q } = live.current, y = glass(); if (!old || y + top.current <= 0) return;                   // the top of the list is in sight: new rows simply come in
      const d = drift(q, keepAnchor(q, old, anchorAt(old, y + top.current, y)), y); if (Math.abs(d) < 0.5) return;
      if (moving() && sc.current.scrollTop > 600) { shift.current -= d; box.current.style.marginTop = `${shift.current}px`; } else { settle(); scrollBy(d); }
    };
    const aim = () => { settle(); const d = drift(live.current.m, wanted.current, glass()); if (Math.abs(d) >= 1) scrollBy(d); };
    const save = () => { if (!live.current.id || !box.current) return; const y = glass(), a = y + top.current > 0 && anchorAt(live.current.m, y + top.current, y); if (a) places.set(live.current.id, a); else places.delete(live.current.id); };
    const go = (key, offset) => { if (!live.current.m.at.has(String(key))) return false; wanted.current = { key: String(key), offset: offset ?? top.current + (live.current.heads ? HEAD : 0) + 8 }; aim(); if (!look()) wanted.current = null; return true; };
    return { glass, scrollBy, settle, measure, look, hold, aim, save, go };
  }, []);
  live.current.id = id; live.current.heads = secs.some((s) => s.label != null);

  // Once: the box that scrolls, and what the finger does.
  useLayoutEffect(() => {
    const el = box.current, s = el.closest(".nx-scroll, .nx-sheet__b, [data-scroll]"); sc.current = s; top.current = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    ro.current = new ResizeObserver(() => { top.current = parseFloat(getComputedStyle(el).scrollMarginTop) || 0; if (!fn.measure()) fn.look(); }); ro.current.observe(s);
    const b = busy.current;
    const rest = () => { clearTimeout(b.timer); b.timer = setTimeout(() => { if (b.touch) return; fn.settle(); fn.look(); fn.save(); }, REST); };
    const scroll = () => { if (b.ours != null && Math.abs(s.scrollTop - b.ours) < 1) b.ours = null; else { b.ours = null; b.at = now(); wanted.current = null; } if (shift.current && s.scrollTop < 600) fn.settle(); fn.look(); rest(); };
    const down = () => { b.touch = true; wanted.current = null; }, up = (e) => { if (!e.touches?.length) { b.touch = false; rest(); } };
    s.addEventListener("scroll", scroll, { passive: true }); s.addEventListener("touchstart", down, { passive: true }); s.addEventListener("touchend", up); s.addEventListener("touchcancel", up);
    const old = id && places.get(id); if (old) wanted.current = old;
    return () => { fn.save(); clearTimeout(b.timer); ro.current.disconnect(); s.removeEventListener("scroll", scroll); s.removeEventListener("touchstart", down); s.removeEventListener("touchend", up); s.removeEventListener("touchcancel", up); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    wanted.current = null; was.current = null; fn.settle(); const y = fn.glass() + top.current; if (y > 0) fn.scrollBy(-y); fn.look();
  }, [reset]);   // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (was.current !== m) { if (!wanted.current) fn.hold(was.current); was.current = m; }
    if (fn.measure()) return;                                              // drawn again at once, with the real heights
    if (wanted.current) { if (!m.at.has(wanted.current.key)) return; fn.aim(); }
    if (!fn.look()) wanted.current = null;
  });
  useLayoutEffect(() => {
    if (showKey == null) { shown.current = null; return; }
    if (shown.current !== showKey && fn.go(showKey)) shown.current = showKey;
  }, [showKey, m, fn]);
  useEffect(() => { if (!api) return undefined; api.current = { scrollTo: fn.go, top: () => { fn.settle(); sc.current.scrollTo({ top: 0, behavior: "smooth" }); } }; return () => { api.current = null; }; }, [api, fn]);

  const bySec = new Map(); for (const i of rowIndexes) { const s = m.secs.findIndex((x) => i >= x.first && i < x.end); if (!bySec.has(s)) bySec.set(s, []); bySec.get(s).push(i); }
  m.secs.forEach((s, n) => { if (s.head && s.bottom > view.current.from && s.top < view.current.to && !bySec.has(n)) bySec.set(n, []); });
  return (
    <div ref={box} className="nx-ll" role="list" aria-label={label} data-grouped={grouped ? "" : undefined} style={{ height: m.total, "--nx-inset": inset ? `${inset}px` : undefined }}
      onFocus={(e) => { keep.current = e.target.closest(".nx-ll__row")?.dataset.key ?? null; }} onBlur={() => { keep.current = null; }}>
      {[...bySec.entries()].sort((a, b) => a[0] - b[0]).map(([n, rows]) => {
        const sec = m.secs[n], { s } = sec;
        return (
          <div key={sec.key} className="nx-ll__s" style={{ top: sec.top, height: sec.bottom - sec.top }}>
            {sec.head > 0 && (s.onToggle ? <DayHeader label={s.label} count={s.count} note={s.note} open={s.open !== false} onToggle={s.onToggle} />
              : <div className="nx-day" role="heading" aria-level={2}><span className="nx-clip">{s.label}</span>{s.count != null && <span className="nx-l2 nx-num" style={{ fontWeight: 400 }}>{s.count}</span>}{s.note && <span className="nx-l2 nx-t-fn nx-clip">{s.note}</span>}</div>)}
            {rows.map((i) => <div key={m.keys[i]} className="nx-ll__row" role="listitem" aria-setsize={m.keys.length} aria-posinset={i + 1} data-key={m.keys[i]} data-first={i === sec.first ? "" : undefined} data-last={i === sec.end - 1 ? "" : undefined} style={{ top: m.tops[i] - sec.top }}>
              <Cell {...props(m.items[i])} rowKey={m.keys[i]} on={acts} /></div>)}
          </div>
        );
      })}
    </div>
  );
}
export { rowAt };

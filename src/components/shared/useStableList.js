// ─── useStableList — a list that does not move under the finger ──────────────
// Junid (6 Dec 2026). The rules are in stableListCore.js; this is the React
// side: the frozen order lives in a ref, per `resetKey` (a tab, a filter, the
// pane being shown). A new resetKey — he left the tab — starts the list again
// from the data.
//
//   const list = useStableList(items, { getKey: (x) => x.id, resetKey: tab, ready: items != null });
//   list.rows       [{ key, item, gone, done }] in the frozen order. `gone`: no
//                   longer in the data (draw it greyed). `done`: the short label
//                   given by markDone ("Approved ✓"), or null.
//   list.newCount   rows waiting behind the "N new, tap to show" bar
//   list.showNew()  merge them (greyed rows go; scroll position kept)
//   list.refresh()  the data's own order now, nothing greyed or done
//   list.markDone(key, label) / list.clearDone(key)
//
// THE FUNCTIONS BELONG TO ONE LIST. markDone / clearDone / showNew / refresh
// are bound to the list as it was when they were read: a tap that captured
// them, and whose write lands after he switched tab, labels nothing in the new
// tab. Capture `list` (or its functions) at the tap, not when the write ends.
//
// `ready: false` (the data is still loading — e.g. null): nothing is frozen;
// the first ready snapshot is taken as it comes.
//
// Each drawn row should carry data-stable-key={row.key} (StableRow does):
// that is how the scroll position is kept across a merge. A sticky header
// marked data-sticky-header is allowed for when choosing the row to keep.
import { useLayoutEffect, useMemo, useReducer, useRef } from "react";
import { createStable, foldStable, mergeStable, resetStable } from "./stableListCore";

const defaultKey = (x) => (x && (x.key ?? x.id ?? x.pid)) ?? null;

// The element that scrolls `el` (or the window).
function scrollerOf(el) {
  for (let p = el && el.parentElement; p; p = p.parentElement) {
    const s = typeof getComputedStyle === "function" ? getComputedStyle(p) : null;
    if (s && /(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}
function findRow(key) {
  if (typeof document === "undefined") return null;
  for (const el of document.querySelectorAll("[data-stable-key]")) if (el.getAttribute("data-stable-key") === String(key)) return el;
  return null;
}
// Where the visible list starts: below any sticky header that marks itself.
function visibleTop() {
  if (typeof document === "undefined") return 0;
  let top = 0;
  for (const h of document.querySelectorAll("[data-sticky-header]")) {
    if (typeof h.getBoundingClientRect !== "function") continue;
    const r = h.getBoundingClientRect();
    if (r.top <= 1 && r.bottom > top) top = r.bottom;
  }
  return top;
}
/** The row he is looking at that will still be there after the merge (pure: rows + a rect lookup). */
export function pickAnchor(rows, rectOf, top = 0) {
  for (const r of rows) {
    if (r.gone || r.done) continue;   // greyed rows go in the merge: never the anchor
    const rect = rectOf(r.key);
    if (!rect) continue;
    if (rect.bottom > top) return { key: r.key, top: rect.top };
  }
  return null;
}

// The card to keep in its place. None at the very top: there the newest rows are what he should see (as New Arrivals).
function anchorOf(box) {
  const a = pickAnchor(box.rows, (k) => { const el = findRow(k); return el && typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null; }, visibleTop());
  if (!a) return null;
  const sc = scrollerOf(findRow(a.key));
  const y = sc ? sc.scrollTop : typeof window !== "undefined" ? window.scrollY : undefined;
  return y !== undefined && y < 50 ? null : a;
}

function makeBox(resetKey) {
  return { resetKey, st: createStable(), done: new Map(), anchor: null, items: [], getKey: defaultKey, rows: [], bump: null };
}

export function useStableList(items, { getKey = defaultKey, resetKey = null, ready = true } = {}) {
  const ref = useRef(null);
  const held = useRef(null); // the card kept in its place when the list starts afresh (hold)
  const [, bump] = useReducer((n) => n + 1, 0);
  if (!ref.current || ref.current.resetKey !== resetKey) { ref.current = makeBox(resetKey); ref.current.anchor = held.current; held.current = null; }
  const box = ref.current;
  if (!ready) box.st = createStable();          // still loading: nothing frozen yet
  const data = ready ? items || [] : [];
  const { rows, fresh } = foldStable(box.st, data, getKey);
  box.items = data; box.getKey = getKey; box.bump = bump;
  const out = rows.map((r) => ({ ...r, done: box.done.get(r.key) ?? null }));
  box.rows = out;

  // After a merge: the row he was looking at goes back to where it was on the screen.
  useLayoutEffect(() => {
    const a = box.anchor;
    if (!a) return;
    box.anchor = null;
    const el = findRow(a.key);
    if (!el || typeof el.getBoundingClientRect !== "function") return;
    const dy = el.getBoundingClientRect().top - a.top;
    if (!dy) return;
    const sc = scrollerOf(el);
    if (sc) sc.scrollTop += dy;
    else if (typeof window !== "undefined" && typeof window.scrollBy === "function") window.scrollBy(0, dy);
  });

  // Bound to THIS box: a stale capture acts on its own (old) list only.
  const api = useMemo(() => ({
    showNew: () => {
      box.anchor = anchorOf(box);
      mergeStable(box.st, box.items, box.getKey);
      box.done = new Map();
      if (ref.current === box) box.bump();
    },
    /** Just before the list is started afresh (a new resetKey, the same list): the card he sees stays where it is. */
    hold: () => { if (ref.current === box) held.current = anchorOf(box); },
    refresh: () => {
      resetStable(box.st, box.items, box.getKey);
      box.done = new Map();
      if (ref.current === box) box.bump();
    },
    markDone: (key, label) => {
      if (ref.current !== box || box.done.get(key) === label) return;
      box.done = new Map(box.done).set(key, label);
      box.bump();
    },
    clearDone: (key) => {
      if (ref.current !== box || !box.done.has(key)) return;
      const n = new Map(box.done);
      n.delete(key);
      box.done = n;
      box.bump();
    },
  }), [box]);

  return { rows: out, newCount: fresh.length, token: resetKey, ...api };
}

export default useStableList;

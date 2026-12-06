// ─── useStableList — a list that does not move under the finger ──────────────
// Junid (6 Dec 2026). The rules are in stableListCore.js; this is the React
// side: the frozen order lives in a ref, per `resetKey` (a tab, a filter). A
// new resetKey — he left the tab — starts the list again from the data.
//
//   const list = useStableList(items, { getKey: (x) => x.id, resetKey: tab });
//   list.rows       [{ key, item, gone, done }] in the frozen order. `gone`: no
//                   longer in the data (draw it greyed). `done`: the short label
//                   given by markDone ("Approved ✓"), or null.
//   list.newCount   rows waiting behind the "N new, tap to show" bar
//   list.showNew()  merge them (greyed rows go; scroll position kept)
//   list.refresh()  the data's own order now, nothing greyed or done
//   list.markDone(key, label) / list.clearDone(key)
//
// Each drawn row should carry data-stable-key={row.key} (StableRow does):
// that is how the scroll position is kept across a merge.
import { useCallback, useLayoutEffect, useReducer, useRef } from "react";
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
// The first row whose bottom is below the top of the screen: the one he is looking at.
function anchorOf(keys) {
  if (typeof document === "undefined") return null;
  for (const k of keys) {
    const el = findRow(k);
    if (!el || typeof el.getBoundingClientRect !== "function") continue;
    const r = el.getBoundingClientRect();
    if (r.bottom > 0) return { key: k, top: r.top };
  }
  return null;
}

export function useStableList(items, { getKey = defaultKey, resetKey = null } = {}) {
  const ref = useRef(null);
  const [, bump] = useReducer((n) => n + 1, 0);
  if (!ref.current || ref.current.resetKey !== resetKey) {
    ref.current = { resetKey, st: createStable(), done: new Map(), anchor: null };
  }
  const box = ref.current;
  const { rows, fresh } = foldStable(box.st, items, getKey);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const keyRef = useRef(getKey);
  keyRef.current = getKey;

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

  const showNew = useCallback(() => {
    const b = ref.current;
    b.anchor = anchorOf(b.st.order);
    mergeStable(b.st, itemsRef.current, keyRef.current);
    b.done = new Map();
    bump();
  }, []);
  const refresh = useCallback(() => {
    const b = ref.current;
    resetStable(b.st, itemsRef.current, keyRef.current);
    b.done = new Map();
    bump();
  }, []);
  const markDone = useCallback((key, label) => {
    const b = ref.current;
    if (b.done.get(key) === label) return;
    b.done = new Map(b.done).set(key, label);
    bump();
  }, []);
  const clearDone = useCallback((key) => {
    const b = ref.current;
    if (!b.done.has(key)) return;
    const n = new Map(b.done);
    n.delete(key);
    b.done = n;
    bump();
  }, []);

  return {
    rows: rows.map((r) => ({ ...r, done: box.done.get(r.key) ?? null })),
    newCount: fresh.length,
    showNew, refresh, markDone, clearDone,
  };
}

export default useStableList;

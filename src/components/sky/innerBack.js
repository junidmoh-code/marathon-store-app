import { takePlace, returnTo, holdKept, keptValue } from "./wayBack.js";
import { useEffect, useRef, useSyncExternalStore } from "react";

// WHAT BACK CLOSES FIRST (S161). A page opened INSIDE a screen, and every sheet and pop-up, stands here while it is
// open. Back (the round button, the edge swipe, Android's own) closes the top one; the next Back leaves the screen
// (wayBack.js). A sheet that is busy (`can` false) stays, and so does the screen under it.
let stack = [], born = 0;
const subs = new Set();
const tell = () => subs.forEach((f) => f());
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
const last = (list) => list.reduce((a, b) => (!a || b.seq > a.seq ? b : a), null);
/** The top page inside the screen (not a sheet): the header's button is named after it. */
export const top = () => last(stack.filter((e) => !e.sheet));

/** → true when Back is used up here: something was closed, or a busy sheet stays. */
export function closeFirst() {
  const e = last(stack.filter((x) => x.sheet)) || top();
  if (!e) return false;
  if (e.can() !== false) { e.run(); if (!e.sheet) returnTo(e.place.current); }
  return true;
}

export function useInnerBack(onBack, label = "", { sheet = false, can = true } = {}) {
  const now = useRef({}); now.current = { onBack, can };
  const on = typeof onBack === "function", seq = useRef(0), place = useRef(null), name = `inner|${label}`;
  // Counted while drawing: a page is drawn before the page inside it, though its effect runs after. And the screen it is
  // opened over is still there then, so its place is read now.
  if (!on) seq.current = 0;
  else if (!seq.current) { seq.current = ++born; if (!sheet) place.current = keptValue(name) || takePlace(); }
  useEffect(() => (on && !sheet ? holdKept(name, place) : undefined), [on, sheet, name]);
  useEffect(() => {
    if (!on) return undefined;
    const entry = { label, sheet, place, seq: seq.current, run: () => now.current.onBack?.(), can: () => (typeof now.current.can === "function" ? now.current.can() : now.current.can) };
    stack = [...stack, entry]; tell();
    return () => { stack = stack.filter((e) => e !== entry); tell(); };
  }, [on, label, sheet]);
}

/** A sheet or pop-up: `onClose` is its own X. Pass null while it is shut. `can` false = busy, it stays. */
export const useSheetBack = (onClose, can = true) => useInnerBack(onClose, "", { sheet: true, can });

/** The same, for a pop-up drawn inside a larger component: <SheetBack onClose={…} /> beside it. */
export function SheetBack({ onClose, can = true }) { useSheetBack(onClose, can); return null; }

export const useTopInnerBack = () => useSyncExternalStore(subscribe, top, () => null);

import { useEffect, useRef, useSyncExternalStore } from "react";

// ONE BACK BUTTON (S161 round two). A page opened INSIDE a screen used to draw
// its own back arrow right under the header's. While such a page is open the
// header's round Back closes it first; the next tap leaves the screen.
let stack = [];
const subs = new Set();
const tell = () => subs.forEach((f) => f());
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const top = () => stack[stack.length - 1] || null;

export function useInnerBack(onBack, label = "") {
  const fn = useRef(onBack);
  fn.current = onBack;
  const on = typeof onBack === "function";
  useEffect(() => {
    if (!on) return undefined;
    const entry = { label, run: () => fn.current?.() };
    stack = [...stack, entry]; tell();
    return () => { stack = stack.filter((e) => e !== entry); tell(); };
  }, [on, label]);
}

export const useTopInnerBack = () => useSyncExternalStore(subscribe, top, () => null);

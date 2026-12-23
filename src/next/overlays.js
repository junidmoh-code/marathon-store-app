// What is open on top of the screens, newest last: the back button closes these first.
import { useEffect, useRef, useSyncExternalStore } from "react";
let list = []; const subs = new Set(); const tell = () => subs.forEach((f) => f());
export const topOverlay = () => list[list.length - 1] || null;
export const overlaysOpen = () => list.length;
export const useOverlayCount = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, overlaysOpen);
/** While `open`, the phone's back button calls onClose instead of leaving the screen. */
export function useOverlay(open, onClose) {
  const fn = useRef(onClose); fn.current = onClose;
  useEffect(() => { if (!open) return undefined; const me = { close: () => fn.current?.() }; list = [...list, me]; tell(); return () => { list = list.filter((x) => x !== me); tell(); }; }, [open]);
}

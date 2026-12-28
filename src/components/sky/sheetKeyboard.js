// ─── THE PHONE KEYBOARD AND A SHEET (Junid, 26 Dec 2026) ─────────────────────
// An iPhone does not shrink the page for its keyboard: it lays it over the bottom of the sheet. So the sheet's own safe
// gap (--sheet-kb, see r3-sheets.css) becomes as tall as the keyboard, its fill stays down at the screen's edge behind it,
// and its content is moved once so the box being typed in shows, with as much under it (the main button) as fits.
// Nothing is written while a finger drags the sheet: `busy()` says so, and the drag calls `check` again when it ends.
import { useEffect } from "react";

const KEYBOARD = 120;                              // less than this is an address bar, not a keyboard
const HEAD = 60;                                   // the handle and the box's own label stay above it

/** How much of the page's foot the keyboard covers. Pure. */
export function keyboardRoom({ inner, height, top = 0, typing }) { const r = inner - height - top; return typing && r > KEYBOARD ? Math.round(r) : 0; }
/** How far to scroll: as far down as there is more to show, but never past the box being typed in. Pure. */
export const revealBy = ({ field, top, left }) => Math.min(field - top - HEAD, left);

/** For a bar that is no sheet but stands at the bottom edge with a box in it: its CSS adds var(--sheet-kb) to its foot. */
export function useKeyboardRoom(ref, on = true) {
  useEffect(() => (on && ref.current?.addEventListener ? attachSheetKeyboard(ref.current).off : undefined), [ref, on]);
}

const isField = (e) => !!e && (/^(TEXTAREA|SELECT)$/.test(e.tagName) || (e.tagName === "INPUT" && !/^(checkbox|radio|range|button|submit|file|color)$/.test(e.type)));

export function attachSheetKeyboard(panel, { busy = () => false, onRoom } = {}) {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  if (!vv?.addEventListener) return { check() {}, room: () => 0, off() {} };
  let raf = 0, room = 0, seen = null;
  const run = () => {
    raf = 0; if (busy()) return;
    const el = document.activeElement, typing = isField(el) && panel.contains(el);
    const next = keyboardRoom({ inner: window.innerHeight, height: vv.height, top: vv.offsetTop, typing });
    if (next !== room) { room = next; if (room) panel.style.setProperty("--sheet-kb", `${room}px`); else panel.style.removeProperty("--sheet-kb"); onRoom?.(room); seen = null; }
    if (!room) { seen = null; return; }
    if (seen === el) return; seen = el;
    let box = el.parentElement; while (box && box !== panel && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!box) return;
    box.scrollTop += revealBy({ field: el.getBoundingClientRect().top, top: Math.max(box.getBoundingClientRect().top, vv.offsetTop), left: box.scrollHeight - box.clientHeight - box.scrollTop });
  };
  const check = () => { if (!raf) raf = requestAnimationFrame(run); };
  vv.addEventListener("resize", check); vv.addEventListener("scroll", check); panel.addEventListener("focusin", check); panel.addEventListener("focusout", check);
  return { check, room: () => room, off() { cancelAnimationFrame(raf); panel.style.removeProperty("--sheet-kb"); vv.removeEventListener("resize", check); vv.removeEventListener("scroll", check); panel.removeEventListener("focusin", check); panel.removeEventListener("focusout", check); } };
}

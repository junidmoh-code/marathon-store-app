// ─── ENGINE of CheckSheet.jsx ───
// Moved out of CheckSheet.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCheckSheetEngine: completing one display check or website pick
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { FONT } from "./tokens";
import { formatSaTime, isOnlinePick } from "./feedModel";

/*@lift core1*/

const completeDisplayCheck = httpsCallable(functions, "completeDisplayCheck");
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Desktop centres the dialog; phone keeps the thumb-reachable bottom sheet.
function useIsWide(px = 1024) {
  const [w, setW] = useState(() => typeof window !== "undefined" && window.matchMedia(`(min-width:${px}px)`).matches);
  useEffect(() => {
    const mq = window.matchMedia(`(min-width:${px}px)`);
    const on = (e) => setW(e.matches);
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => (mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on));
  }, [px]);
  return w;
}/*@end core1*/

export {
  completeDisplayCheck, FOCUSABLE, useIsWide,
};

export function useCheckSheetEngine({ store, check, onClose, styleCodeProgress, product }) {/*@lift useCheckSheetEngine*/
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [override, setOverride] = useState(null); // { stockQty } when soft-blocked
  const wide = useIsWide();

  // Real modal semantics (a11y): trap Tab inside the sheet, close on Escape, and
  // restore focus to the trigger on unmount — otherwise keyboard users can reach
  // and activate the background feed while the sheet is open (CodeRabbit).
  const sheetRef = useRef(null);
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  // Sync latest values into refs in a layout effect, NOT during render — a render
  // that React aborts/restarts must not leave the handler reading a stale value.
  useLayoutEffect(() => { busyRef.current = busy; onCloseRef.current = onClose; });
  useEffect(() => {
    const prev = typeof document !== "undefined" ? document.activeElement : null;
    const el = sheetRef.current;
    // DOCUMENT-level capture, not element-level: if focus ever leaves the sheet
    // (e.g. a mouse click on the inert backdrop while busy drops it to <body>),
    // an element listener would never see the next Tab. Here any Tab whose focus
    // is outside the sheet is pulled back in (Kimi P2).
    function onKey(e) {
      if (!el) return;
      if (e.key === "Escape") { e.stopPropagation(); if (!busyRef.current) onCloseRef.current(); return; }
      if (e.key !== "Tab") return;
      const f = Array.from(el.querySelectorAll(FOCUSABLE));
      const first = f[0], last = f[f.length - 1];
      const active = document.activeElement;
      if (!el.contains(active)) { e.preventDefault(); (first || el).focus(); return; } // focus escaped → reclaim
      if (!f.length) { e.preventDefault(); el.focus(); return; }
      if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); prev && prev.focus && prev.focus(); };
  }, []);
  // Pull focus into the sheet on open, when the panel swaps (two buttons ↔ the
  // override warning), AND when it goes busy — mid-submit every button is disabled
  // (removed from the tab order), so focus falls back to the dialog container
  // (tabIndex -1) rather than escaping to the background feed.
  useEffect(() => {
    const el = sheetRef.current;
    const target = (el && el.querySelector(FOCUSABLE)) || el;
    target && target.focus && target.focus();
  }, [override, busy]);

  const name = check.productName || "Unknown";
  const size = check.size && check.size !== "_" ? String(check.size) : null;
  const soldAt = formatSaTime(check.lastSoldAt || check.firstSoldAt || check.createdAt);
  const online = isOnlinePick(check);

  async function complete(result, force) {
    setBusy(true); setError(null);
    try {
      const res = await completeDisplayCheck({
        store, key: check.key, checkId: check.checkId, result, override: force === true,
      });
      const data = res && res.data;
      if (data && data.needsOverride) {
        // Server contradicted the no-stock claim — surface it, don't close.
        setOverride({ stockQty: Number(data.stockQty) || 0 });
        setBusy(false);
        return;
      }
      onClose(); // committed — the live feed will reflect it
    } catch (err) {
      setError((err && (err.message || err.code)) || "Couldn't save. Try again.");
      setBusy(false);
    }
  }

  const btn = (bg, color) => ({
    fontFamily: FONT, fontSize: 16, fontWeight: 750, width: "100%", padding: "16px 14px",
    borderRadius: 14, minHeight: 56, cursor: busy ? "default" : "pointer",
    opacity: busy ? 0.6 : 1, color, background: bg, border: "none",
  });/*@end useCheckSheetEngine*/
  return {
    busy, setBusy, error, setError, override, setOverride, wide, sheetRef, busyRef, onCloseRef, name, size, soldAt, online, complete, btn,
  };
}

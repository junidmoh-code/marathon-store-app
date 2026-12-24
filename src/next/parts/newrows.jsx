// ─── "N NEW, TAP TO SHOW" (S145-REDESIGN, line C319) ─────────────────────────
// Today's NewRowsBar (components/shared/StableRow.jsx): it floats over the bottom of the list and pushes nothing, and
// taps in its first 700 ms are ignored, so a bar that appears under a finger already on its way down is not tapped.
import React, { useRef } from "react";
import { createPortal } from "react-dom";
import { useScreen } from "../nav";

export const GUARD_MS = 700;

/** The guarded tap alone, for a screen that draws its own button. */
export function useNewRowsTap(count, onShow) {
  const at = useRef(0), was = useRef(0);
  if (count > 0 && !(was.current > 0)) at.current = Date.now();
  was.current = count;
  return () => { if (count > 0 && Date.now() - at.current >= GUARD_MS) onShow?.(); };
}

/** The bar, above the tabs, only while its screen is in front. */
export function NewRows({ count, onShow, ...p }) {
  const tap = useNewRowsTap(count, onShow), scr = useScreen();
  const el = typeof document === "undefined" ? null : document.getElementById("nx-float");
  if (!el || !(count > 0) || !scr.top || !scr.active) return null;
  return createPortal(<div className="nx-float"><button type="button" className="nx-cart" data-testid="new-rows-bar" style={{ justifyContent: "center" }} {...p} onClick={tap}>{count} new, tap to show</button></div>, el);
}

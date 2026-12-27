// ─── The two pieces drawn with useStableList (Junid, 6 Dec 2026) ─────────────
//   <NewRowsBar>  "N new, tap to show" — floats over the list, fixed at the BOTTOM of the screen by default (never
//                 over a header), and never pushes a card. Taps in its first 700 ms are ignored: a bar that appears
//                 under a finger already on its way down is not tapped by accident.
//   <StableRow>   one row of the list. Acted on or gone, it stays in its place, the same height, greyed, its
//                 controls switched off, with the short done label (and Undo, when that action has one) laid OVER
//                 it. The row's tree is the SAME live or settled (only `disabled` and the overlay change), so the
//                 card inside is never remounted at the moment of the tap and keeps its state.
import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
let GUARD_MS = 700;
/** Tests only: the bar's tap guard (ms). */
export const _setBarGuardMsForTests = (ms) => { GUARD_MS = ms; };

// THE PLACE IN THE APP'S HEADER (27 Dec 2026: "the pills cover cards' buttons"). Where the screen stands under the app's
// own header, the bar stands in it, between the title and the profile button: over no card, and nothing moves for it. A
// page laid over the app, and a screen without that header, keep the bar at the bottom. `here` is an empty box in the
// list's place, taking no room: when its pane is hidden it has no width, and the bar goes with it.
function useHeaderPlace(wanted) {
  const here = useRef(null);
  const [place, setPlace] = useState(null);
  useLayoutEffect(() => {
    const el = here.current;
    if (!wanted || !el || typeof document === "undefined" || typeof document.querySelector !== "function" || typeof ResizeObserver === "undefined") return undefined;
    const look = () => {
      if (!(el.getBoundingClientRect().width > 0)) { setPlace("hidden"); return; }
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).position === "fixed") { setPlace(null); return; }
      setPlace(document.querySelector('.sky-shellbar[data-sticky="true"] > .sky-header'));
    };
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wanted]);
  return [here, place];
}

export function NewRowsBar({ count, onShow, style = null, testid = "new-rows-bar" }) {
  const shownAt = useRef(0);
  const was = useRef(0);
  if (count > 0 && !(was.current > 0)) shownAt.current = Date.now();
  was.current = count;
  const [here, place] = useHeaderPlace(count > 0 && style?.position !== "static");
  const inHead = !!place && place !== "hidden";
  // A long title is not cut to one word beside the bar: it goes on two smaller lines while the bar is there.
  useLayoutEffect(() => {
    if (!inHead || !(count > 0)) return undefined;
    const t = place.querySelector(".id-head__title > span");
    if (!t || !(t.scrollWidth > t.clientWidth + 1)) return undefined;
    place.setAttribute("data-pill", "");
    return () => place.removeAttribute("data-pill");
  }, [inHead, place, count > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!(count > 0)) return null;
  const tap = (e) => {
    if (Date.now() - shownAt.current < GUARD_MS) return;
    onShow?.(e);
  };
  const bar = (
    <button type="button" data-testid={testid} onClick={tap} className={inHead ? "sky-newpill" : undefined}
      style={{
        position: "fixed", bottom: "calc(env(safe-area-inset-bottom, 0px) + 90px)", left: "50%", transform: "translateX(-50%)",
        zIndex: 70, minHeight: 40, padding: "0 18px", borderRadius: 999, border: "1px solid rgba(60,110,255,.6)",
        background: "rgba(20,32,70,.96)", color: "#cfe0ff", fontFamily: FONT, fontWeight: 700, fontSize: 13,
        boxShadow: "0 6px 20px rgba(0,0,0,.5)", cursor: "pointer", whiteSpace: "nowrap",
        ...(style || {}),
        ...(inHead ? { position: "static", bottom: "auto", transform: "none", minHeight: 40, padding: "0 12px", boxShadow: "none", fontSize: 12, lineHeight: 1.2 } : null),
      }}>
      {inHead ? <>{count} new,<span style={{ display: "block" }}>tap to show</span></> : <>{count} new, tap to show</>}
    </button>
  );
  if (style?.position === "static") return bar;
  return <><div ref={here} aria-hidden="true" style={{ position: "absolute", width: 1, height: 0 }} />{place === "hidden" ? null : inHead ? createPortal(bar, place) : bar}</>;
}

const LIVE_FS = { border: 0, margin: 0, padding: 0, minWidth: 0 };
const SETTLED_FS = { ...LIVE_FS, opacity: 0.35, pointerEvents: "none", filter: "grayscale(1)" };

/**
 * row      { key, gone, done } from useStableList
 * goneText what a row that left the data by itself says (default "Gone")
 * undo     { label?, onClick, busy? } | a React node — shown on a done row only
 */
export function StableRow({ row, children, goneText = "Gone", undo = null, style = null, as: Tag = "div" }) {
  const label = row.done || (row.gone ? goneText : null);
  const settled = !!label;
  const undoEl = !undo || !row.done ? null : React.isValidElement(undo) ? undo : (
    <button type="button" data-testid="stable-row-undo" disabled={!!undo.busy} onClick={undo.busy ? undefined : undo.onClick}
      style={{ minHeight: 36, padding: "0 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,.25)", background: "rgba(255,255,255,.1)", color: "#fff", fontWeight: 700, fontSize: 12, fontFamily: FONT, cursor: undo.busy ? "wait" : "pointer", opacity: undo.busy ? 0.6 : 1 }}>
      {undo.busy ? "Undoing…" : undo.label || "Undo"}
    </button>
  );
  return (
    <Tag data-stable-key={row.key} data-stable-done={settled ? (row.done ? "done" : "gone") : undefined} style={{ position: "relative", ...(style || {}) }}>
      {/* Always this fieldset: live it is a plain box; settled it switches every control inside off. */}
      {/* inert too: nothing in a settled row takes focus or a tap, links included (the attribute is kept in the DOM
          as "" — React 18 passes it through unchanged). */}
      <fieldset disabled={settled} inert={settled ? "" : undefined} aria-hidden={settled ? "true" : undefined} style={settled ? SETTLED_FS : LIVE_FS}>
        {children}
      </fieldset>
      {settled && (
        <div style={{ position: "absolute", top: 8, right: 8, display: "flex", alignItems: "center", gap: 8, zIndex: 2 }}>
          <span data-testid="stable-row-label" role="status"
            style={{ padding: "6px 12px", borderRadius: 999, background: "var(--r3-box, rgba(10,14,24,.92))", border: "1px solid rgba(255,255,255,.2)", color: "#fff", fontWeight: 800, fontSize: 12, fontFamily: FONT }}>
            {label}
          </span>
          {undoEl}
        </div>
      )}
    </Tag>
  );
}

/**
 * <KeepHeight> — ONLY GROWS. A box that never gets shorter while it is mounted: it keeps the tallest height its content has
 * had. Something late-loading above a list (a strip that refreshes every minute) can then grow, but when it shrinks
 * or empties, the list below does not jump up under the finger. It shrinks back only when it is unmounted (the
 * screen is left). Its FIRST appearance still pushes what is below it once: it reserves nothing before content has
 * been seen. Without ResizeObserver it is a plain box.
 */
export function KeepHeight({ children, testid = "keep-height" }) {
  const inner = React.useRef(null);
  const [h, setH] = React.useState(0);
  React.useEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => {
      const now = Math.ceil(el.getBoundingClientRect().height);
      setH((cur) => (now > cur ? now : cur));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div data-testid={testid} style={{ minHeight: h || undefined }}>
      <div ref={inner} style={{ display: "flow-root" }}>{children}</div>
    </div>
  );
}

export default StableRow;

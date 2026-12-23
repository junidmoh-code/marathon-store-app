// ─── The two pieces drawn with useStableList (Junid, 6 Dec 2026) ─────────────
//   <NewRowsBar>  "N new, tap to show" — floats over the list, fixed at the BOTTOM of the screen by default (never
//                 over a header), and never pushes a card. Taps in its first 700 ms are ignored: a bar that appears
//                 under a finger already on its way down is not tapped by accident.
//   <StableRow>   one row of the list. Acted on or gone, it stays in its place, the same height, greyed, its
//                 controls switched off, with the short done label (and Undo, when that action has one) laid OVER
//                 it. The row's tree is the SAME live or settled (only `disabled` and the overlay change), so the
//                 card inside is never remounted at the moment of the tap and keeps its state.
import React, { useRef } from "react";

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
let GUARD_MS = 700;
/** Tests only: the bar's tap guard (ms). */
export const _setBarGuardMsForTests = (ms) => { GUARD_MS = ms; };

export function NewRowsBar({ count, onShow, style = null, testid = "new-rows-bar" }) {
  const shownAt = useRef(0);
  const was = useRef(0);
  if (count > 0 && !(was.current > 0)) shownAt.current = Date.now();
  was.current = count;
  if (!(count > 0)) return null;
  const tap = (e) => {
    if (Date.now() - shownAt.current < GUARD_MS) return;
    onShow?.(e);
  };
  return (
    <button type="button" data-testid={testid} onClick={tap}
      style={{
        position: "fixed", bottom: "calc(env(safe-area-inset-bottom, 0px) + 90px)", left: "50%", transform: "translateX(-50%)",
        zIndex: 70, minHeight: 40, padding: "0 18px", borderRadius: 999, border: "1px solid rgba(232,115,10,.6)",
        background: "rgba(26,30,39,.96)", color: "#F0F2F7", fontFamily: FONT, fontWeight: 700, fontSize: 13,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.1), 0 10px 30px rgba(0,0,0,.6)", cursor: "pointer", whiteSpace: "nowrap",
        ...(style || {}),
      }}>
      {count} new, tap to show
    </button>
  );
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
            style={{ padding: "6px 12px", borderRadius: 999, background: "rgba(10,12,16,.92)", border: "1px solid rgba(255,255,255,.2)", color: "#fff", fontWeight: 800, fontSize: 12, fontFamily: FONT }}>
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

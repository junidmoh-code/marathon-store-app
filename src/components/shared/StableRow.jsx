// ─── The two pieces drawn with useStableList (Junid, 6 Dec 2026) ─────────────
//   <NewRowsBar>  "N new, tap to show" — floats over the list (position fixed by
//                 default, or absolute under a sticky header): it never pushes a
//                 card down.
//   <StableRow>   one row of the list. Acted on or gone, it stays in its place,
//                 the same height, greyed, its buttons switched off, with the
//                 short done label (and Undo, when that action has one) laid
//                 OVER it.
import React from "react";

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

export function NewRowsBar({ count, onShow, style = null, testid = "new-rows-bar" }) {
  if (!(count > 0)) return null;
  return (
    <button type="button" data-testid={testid} onClick={onShow}
      style={{
        position: "fixed", top: "calc(env(safe-area-inset-top, 0px) + 10px)", left: "50%", transform: "translateX(-50%)",
        zIndex: 70, minHeight: 36, padding: "0 16px", borderRadius: 999, border: "1px solid rgba(60,110,255,.6)",
        background: "rgba(20,32,70,.96)", color: "#cfe0ff", fontFamily: FONT, fontWeight: 700, fontSize: 13,
        boxShadow: "0 6px 20px rgba(0,0,0,.5)", cursor: "pointer", whiteSpace: "nowrap",
        ...(style || {}),
      }}>
      {count} new, tap to show
    </button>
  );
}

/**
 * row      { key, gone, done } from useStableList
 * goneText what a row that left the data by itself says (default "Gone")
 * undo     { label?, onClick, busy? } | a React node — shown on a done row only
 */
export function StableRow({ row, children, goneText = "Gone", undo = null, style = null, as: Tag = "div" }) {
  const label = row.done || (row.gone ? goneText : null);
  if (!label) return <Tag data-stable-key={row.key} style={style || undefined}>{children}</Tag>;
  const undoEl = !undo ? null : React.isValidElement(undo) ? undo : (
    <button type="button" data-testid="stable-row-undo" disabled={!!undo.busy} onClick={undo.onClick}
      style={{ minHeight: 36, padding: "0 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,.25)", background: "rgba(255,255,255,.1)", color: "#fff", fontWeight: 700, fontSize: 12, fontFamily: FONT, cursor: "pointer" }}>
      {undo.busy ? "Undoing…" : undo.label || "Undo"}
    </button>
  );
  return (
    <Tag data-stable-key={row.key} data-stable-done={row.done ? "done" : "gone"} style={{ position: "relative", ...(style || {}) }}>
      {/* The card as it was, same size, switched off: nothing under it moves and nothing on it can be hit. */}
      <fieldset disabled aria-hidden="true" style={{ border: 0, margin: 0, padding: 0, minWidth: 0, opacity: 0.35, pointerEvents: "none", filter: "grayscale(1)" }}>
        {children}
      </fieldset>
      <div style={{ position: "absolute", top: 8, right: 8, display: "flex", alignItems: "center", gap: 8, zIndex: 2 }}>
        <span data-testid="stable-row-label" role="status"
          style={{ padding: "6px 12px", borderRadius: 999, background: "rgba(10,14,24,.92)", border: "1px solid rgba(255,255,255,.2)", color: "#fff", fontWeight: 800, fontSize: 12, fontFamily: FONT }}>
          {label}
        </span>
        {row.done && undoEl}
      </div>
    </Tag>
  );
}

export default StableRow;

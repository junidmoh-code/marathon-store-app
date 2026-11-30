// The Marathon | Concrete chooser (src/utils/genLook.js) — one small segmented control, the same everywhere.
import React from "react";
import { LOOKS, LOOK_LABEL, LOOK_HINT, useGenLook } from "../../utils/genLook";

export default function LookChooser({ compact = false, disabled = false, style = null }) {
  const [look, setLook] = useGenLook();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", ...(style || {}) }} data-testid="look-chooser">
      {!compact && <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".08em", color: "rgba(255,255,255,.55)" }}>LOOK</span>}
      <div role="radiogroup" aria-label="Photo look" style={{ display: "inline-flex", border: "1px solid rgba(255,255,255,.16)", borderRadius: 9, overflow: "hidden" }}>
        {LOOKS.map((l) => (
          <button key={l} type="button" role="radio" aria-checked={look === l} disabled={disabled} data-testid={`look-${l}`}
            onClick={() => setLook(l)} title={LOOK_HINT[l]}
            style={{ padding: compact ? "4px 9px" : "6px 12px", fontSize: compact ? 11 : 12, fontWeight: 800, border: 0, cursor: disabled ? "default" : "pointer",
              background: look === l ? (l === "concrete" ? "#E5E5E5" : "#4A7FFF") : "transparent",
              color: look === l ? (l === "concrete" ? "#000" : "#fff") : "rgba(255,255,255,.65)" }}>
            {LOOK_LABEL[l]}
          </button>
        ))}
      </div>
      {!compact && <span style={{ fontSize: 10.5, color: "rgba(255,255,255,.45)" }}>{LOOK_HINT[look]}</span>}
    </div>
  );
}

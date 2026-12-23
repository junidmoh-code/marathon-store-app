// ─── FILTER PICKER ────────────────────────────────────────────────────────────
// A collapsible filter card: the header shows "LABEL · Current ▾"; tap to expand
// the options, pick one, and it collapses back. Used for the Location / Category
// pickers on Barcodes + Transfer so they're compact (one line each) instead of a
// wall of chips. The current selection (default "All") is always visible.

import React, { useState } from "react";
import { GRAY, BLUE_L, BORDER, FONT } from "./ui";
import { T, sg } from "../../theme/tokens";

export default function FilterPicker({ label, value, options, onChange, placeholder, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const match = options.find((o) => o.id === value)?.label;
  // No match + a placeholder + no value → show the placeholder (dimmed) so a
  // required, un-defaulted picker reads "Choose …" instead of blank.
  const isPlaceholder = match == null && !value && !!placeholder;
  const current = match ?? (value || placeholder || "");
  return (
    <div style={{ borderRadius: 14, border: BORDER, background: T.card, marginBottom: 12, overflow: "hidden" }}>
      <button onClick={() => setOpen((o) => !o)}
        style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                 background: "none", border: "none", padding: "13px 14px", minHeight: 48, cursor: "pointer", fontFamily: FONT }}>
        <span style={{ fontSize: 11, color: GRAY, textTransform: "uppercase", letterSpacing: ".08em", fontWeight: 700, whiteSpace: "nowrap" }}>{label}</span>
        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 800, color: isPlaceholder ? GRAY : "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{current}</span>
          <span style={{ color: BLUE_L, fontSize: 11, transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }}>▾</span>
        </span>
      </button>
      {open && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "2px 12px 12px" }}>
          {options.map((o) => {
            const on = o.id === value;
            return (
              <button key={o.id} onClick={() => { onChange(o.id); setOpen(false); }}
                style={{ padding: "10px 16px", minHeight: 40, borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 700, fontFamily: FONT, whiteSpace: "nowrap",
                         border: on ? sg.tinted.border : sg.quiet.border,
                         background: on ? T.accentSoft : T.fill2, color: on ? T.accentText : T.label2 }}>
                {o.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

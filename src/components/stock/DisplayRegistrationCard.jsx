// ─── DISPLAY REGISTRATION — THE HOME CARD ────────────────────────────────────
// (Owner ask, 2026-08-26.) The daily lane for the display walls: when new
// stock arrives, staff register which size went on display; the same view
// corrects a wrongly-registered size after a display recheck. It records the
// FACT only (register row + slot) — never a stock movement: new-stock display
// pairs were already booked by receiving (unlike HubCleanup's found-on-wall
// registrar, which books the unit first).
//
// One tiny one-shot read for the stat line, same discipline as every card.

// No reads at all: HubCleanupCard on the same home screen already pulls the
// whole ~172 KB register node for its stat — a second identical read for a
// cosmetic count doubled that bill on every admin home mount.
import React from "react";
import { T, R, TYPE, sg } from "../../theme/tokens";

export default function DisplayRegistrationCard({ onOpen }) {
  return (
    // One tap target: the whole card opens it (S145-REDESIGN).
    <button type="button" onClick={onOpen} style={{ ...sg.card, width: "100%", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 13, minHeight: 74, padding: "12px 14px", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}>
      {/* Title only — owner asked for no description line (2026-08-26). */}
      <span style={{ width: 46, height: 46, borderRadius: 15, flexShrink: 0, display: "grid", placeItems: "center", background: T.accentSoft, boxShadow: `inset 0 0 0 1px ${T.accentLine}` }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={T.accentText} strokeWidth="1.9" strokeLinecap="round"><rect x="3" y="5" width="18" height="12" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>
      </span>
      <span style={{ ...TYPE.headline, color: T.label, flex: 1, minWidth: 0 }}>Display Registration</span>
      <span style={{ ...sg.tinted, borderRadius: R.pill, padding: "8px 14px", fontSize: 14, whiteSpace: "nowrap" }}>Open →</span>
    </button>
  );
}

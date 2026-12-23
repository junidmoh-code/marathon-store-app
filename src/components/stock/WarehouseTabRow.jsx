// ─── WAREHOUSE TAB ROW, PHONE (moved out of App.jsx, 5 Dec 2026) ─────────────
// Same tabs, same taps, same colours as before. What changed (Junid, 17:50):
// Hub 3's five tabs did not fit a phone — five flex:1 tabs could not shrink
// below their text, so Marathon ran off the right edge with its badge half
// hidden. Up to four tabs: the old single flex row, untouched. Five or more:
// a two-row grid (utils/tabGrid.js; 3 over 2 for Hub 3), the count as a small
// bubble on the tab's top-right corner so a long name never pushes it out.
//
// tabs: [[key, label, badge]] — App.jsx's tabDefs, the single source of truth.
import React from "react";
import { tabGrid } from "../../utils/tabGrid";
import { T, sg } from "../../theme/tokens";

const ICON = {
  // Marathon (Hub 3 → Hub 1 / Hub 2): a send arrow.
  marathon: <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>,
  // Concrete (Hub 1 / Hub 2 → Hub 3, Pine designer move): a shoe box going out.
  concrete: <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>,
  "queue": <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>,
  "clothing": <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4"/></svg>,
  "refills": <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>,
  "layby": <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-14L4 7m8 4v10m0-10L4 7v10l8 4"/></svg>,
};

export default function WarehouseTabRow({ tabs, active, onPick }) {
  const { cols, spans, rows } = tabGrid(tabs.length);
  const corner = rows > 1;
  const four = !corner && tabs.length > 3;   // four in a row: the count sits on the corner so the last tab stays on screen
  return (
    <div data-testid="warehouse-tab-row" style={corner
      ? { display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 6, padding: "6px 13px 10px" }
      : { display: "flex", gap: 6, padding: four ? "6px 13px 10px" : "0 13px 10px" }}>
      {tabs.map(([key, label, badge], i) => {
        const on = active === key;
        const showBadge = badge != null && badge > 0;
        return (
          <div key={key} role="tab" aria-selected={on} data-testid={`wh-tab-${key}`} onClick={() => onPick(key)}
            style={{ ...(corner ? { gridColumn: `span ${spans[i]}`, position: "relative", minWidth: 0 } : { flex: 1, ...(four ? { position: "relative", minWidth: 0 } : null) }), padding: "10px 6px", minHeight: 44, boxSizing: "border-box", borderRadius: 12, fontSize: 12, fontWeight: 700, textAlign: "center", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
              background: on ? "#2A1705" : T.elev2,
              border: on ? sg.tinted.border : sg.quiet.border,
              color: on ? T.accentText : T.label2 }}>
            {ICON[key] && (corner ? <span style={{ display: "inline-flex", flexShrink: 0 }}>{ICON[key]}</span> : ICON[key])}
            {corner ? <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span> : <span>{label}</span>}
            {showBadge && (
              <span style={{ background: on ? "#F59E0B" : "rgba(245,158,11,.85)", color: "#000", fontSize: 11, fontWeight: 800, fontVariantNumeric: "tabular-nums", minWidth: 18, height: 18, padding: "0 5px",
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                ...(corner || four ? { borderRadius: 999, flexShrink: 0, position: "absolute", top: -7, right: -4, boxShadow: "0 0 0 2px #04060A" } : { borderRadius: "50%" }) }}>{badge}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

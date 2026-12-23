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
import { Icon } from "../../shell/kit";

const ICON = { queue: "list", clothing: "dress", refills: "screen", layby: "handbox", marathon: "send", concrete: "box" };

// S145-REDESIGN: one strip of icon tabs, equal shares, the name may take two lines,
// the count sits on the icon, and a light slides to the chosen one. Five tabs fit a
// 320px phone because the name is under the icon, so the two-row grid is not needed.
export default function WarehouseTabRow({ tabs, active, onPick }) {
  const i = tabs.findIndex(([key]) => key === active);
  return (
    <div data-testid="warehouse-tab-row" role="tablist" className="sh-areas sh-glass" style={{ marginBottom: 14 }}>
      <span aria-hidden="true" className="sh-areas__mark" style={{ width: `${100 / tabs.length}%`, transform: `translateX(${Math.max(0, i) * 100}%)`, opacity: i < 0 ? 0 : 1 }} />
      {tabs.map(([key, label, badge]) => (
        <div key={key} role="tab" aria-selected={active === key} data-testid={`wh-tab-${key}`} className="sh-area" onClick={() => onPick(key)}>
          <Icon name={ICON[key] || "box"} />
          <span className="sh-area__l">{label}</span>
          {badge != null && badge > 0 && <span className="sh-area__b">{badge}</span>}
        </div>
      ))}
    </div>
  );
}

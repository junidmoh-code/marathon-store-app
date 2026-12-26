// Day / Night / Automatic (Junid, 25 Dec 2026: "available for everyone"). It sits on Settings and in every account
// menu (the round button, top right), so no role is without it. This device only; nothing is read or saved elsewhere.
import React, { useEffect, useState } from "react";
import { skinChoice, setSkin, onSkinChange } from "../../theme/skin.js";

// Three tiles of their own (Junid, 26 Dec 2026: not three small buttons in one box); the look in use is filled and ticked.
const ICON = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
const LOOKS = [
  ["day", "Day", <><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" /></>],
  ["night", "Night", <path d="M20 14.6A8.5 8.5 0 0 1 9.4 4a8.5 8.5 0 1 0 10.6 10.6z" />],
  // half a sun on the left, half a moon on the right
  ["auto", "Automatic", <><path d="M12 7.6a4.4 4.4 0 0 0 0 8.8zM12 2.8v2M12 19.2v2M2.8 12h2.3M5.6 5.6l1.6 1.6M5.6 18.4l1.6-1.6" /><path d="M13 3.6a8.5 8.5 0 0 1 0 16.8c2.7-2.1 4.2-5.1 4.2-8.4S15.7 5.7 13 3.6z" fill="currentColor" /></>],
];
export default function LookSwitch() {
  const [choice, setChoice] = useState(skinChoice);
  useEffect(() => onSkinChange(setChoice), []);
  return (
    <div className="id-set__look" data-testid="look-switch">
      <div className="lk-row" role="radiogroup" aria-label="Look">
        {LOOKS.map(([v, l, icon]) => (
          <button key={v} type="button" className="lk-tile" role="radio" aria-checked={choice === v} onClick={() => setSkin(v)}>
            <svg className="lk-tile__ic" {...ICON}>{icon}</svg>
            <span>{l}</span>
            {choice === v && <svg className="lk-tile__tick" {...ICON} strokeWidth="3"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
          </button>
        ))}
      </div>
      <p className="id-quiet">Automatic follows this phone. Kept on this device only.</p>
    </div>
  );
}

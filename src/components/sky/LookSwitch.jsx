// Day / Night / Automatic (Junid, 25 Dec 2026: "available for everyone"). It sits on Settings and in every account
// menu (the round button, top right), so no role is without it. This device only; nothing is read or saved elsewhere.
import React, { useEffect, useState } from "react";
import { skinChoice, setSkin, onSkinChange } from "../../theme/skin.js";

const LOOKS = [["day", "Day"], ["night", "Night"], ["auto", "Automatic"]];
export default function LookSwitch() {
  const [choice, setChoice] = useState(skinChoice);
  useEffect(() => onSkinChange(setChoice), []);
  return (
    <div className="id-set__look" data-testid="look-switch">
      <div className="id-join" role="radiogroup" aria-label="Look">
        {LOOKS.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={choice === v} onClick={() => setSkin(v)}>{l}</button>)}
      </div>
      <p className="id-quiet">Automatic follows this phone. Kept on this device only.</p>
    </div>
  );
}

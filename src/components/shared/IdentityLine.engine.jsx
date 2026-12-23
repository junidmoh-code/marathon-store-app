// ─── ENGINE of IdentityLine.jsx ───
// Moved out of IdentityLine.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useIdentityChipEngine: one style code or alias, tapped to copy
import { useEffect, useRef, useState } from "react";


export function useIdentityChipEngine({ text, label, tone = "code", disabled }) {/*@lift useIdentityChipEngine*/
  const [state, setState] = useState(null); // "copied" | "failed"
  // The flash timer is owned, not fired and forgotten: a second tap must reset
  // it (otherwise tap 2's "✓ copied" is cleared early by tap 1's timer), and an
  // unmount must cancel it. These chips sit inside rows that unmount the moment
  // the operator picks the product.
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const tones = {
    code:  { bg: "rgba(74,127,255,.14)", border: "1px solid rgba(74,127,255,.42)", color: "#CFE0FF" },
    alias: { bg: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.16)", color: "rgba(233,238,255,.72)" },
  };
  const t = tones[tone] || tones.code;/*@end useIdentityChipEngine*/
  return {
    state, setState, timer, tones, t,
  };
}

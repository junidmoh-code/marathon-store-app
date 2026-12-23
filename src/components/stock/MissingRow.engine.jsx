// ─── ENGINE of MissingRow.jsx ───
// Moved out of MissingRow.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useMissingRowEngine: the two-tap division button of one card
import { useEffect, useRef, useState } from "react";

/*@lift core1*/
// THE DIVISION BUTTON TAKES TWO TAPS (Junid, 24 Nov 2026): the first arms it
// ("Tap again to move to Concrete"), a second on the same button within this
// window marks the product. Anything else — the window running out — and the
// first tap did nothing.
export const DIVISION_CONFIRM_MS = 4000;/*@end core1*/
/*@lift core2*/
const NO_PICK = Object.freeze([]);/*@end core2*/

export {
  NO_PICK,
};

export function useMissingRowEngine({ row, product, twinProduct, selected = NO_PICK, busy = false, canAct = true, onPick, onSolve, divisionLabel = null, onDivision, onPhoto, onHide = null, settled = null, onUndo = null, undoBusy = false, chips = null }) {/*@lift useMissingRowEngine*/
  const live = product || { id: row.pid, photoUrl: row.photo };
  const ready = canAct && !busy && !settled && selected.length > 0;
  // Armed = the first tap landed; a second within DIVISION_CONFIRM_MS marks.
  const [armed, setArmed] = useState(false);
  const armTimer = useRef(null);
  useEffect(() => () => clearTimeout(armTimer.current), []);
  const disarm = () => { clearTimeout(armTimer.current); setArmed(false); };
  // A card that settles while armed is not armed any more.
  useEffect(() => { if (settled) disarm(); }, [settled]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tapDivision = () => {
    if (busy) return;
    if (!armed) {
      setArmed(true);
      clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArmed(false), DIVISION_CONFIRM_MS);
      return;
    }
    disarm();
    onDivision?.(row);
  };/*@end useMissingRowEngine*/
  return {
    live, ready, armed, setArmed, armTimer, disarm, tapDivision,
  };
}

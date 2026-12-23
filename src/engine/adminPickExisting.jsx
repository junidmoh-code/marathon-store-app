// ─── ENGINE: Add Product: the product chosen from the look-alikes, with what was typed taken along ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { serverNowMs } from "../utils/serverTime";

export function makePickExisting({ setReceivePrefill, recvLoc, recvQtys, setShowAdd, setIntake, setCategoryChosen }) {
  return /*@lift makePickExisting*/(p) => {
                if (!p?.id) return;
                // Everything already typed travels with them. Sizes are filtered
                // against the TARGET product on arrival (splitPrefillSizes), and
                // anything it cannot hold is named on screen rather than dropped.
                setReceivePrefill({ productId: p.id, loc: recvLoc, qtys: recvQtys, at: serverNowMs() });
                setShowAdd(false); setIntake(null); setCategoryChosen(false);
                window.location.hash = "product/" + p.id;
              }/*@end makePickExisting*/;
}

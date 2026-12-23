// ─── ENGINE of NotListed.jsx ───
// Moved out of NotListed.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useNotListedRowEngine: which button a Not Listed row gets, and whether this person may press it

/*@lift core1*/

// What can be done about a reason from this screen, if anything.
//   unhide       Hidden → Unhide (the hidden tab's own write)
//   unmark       Marked for the other division → Unmark (the division button's write)
//   policy       needs Junid's numbers or seats → open the Engine Policy card
export function actionFor(reason) {
  if (reason === "hidden") return "unhide";
  if (reason === "markedConcrete" || reason === "markedMarathon") return "unmark";
  if (reason === "noPolicy" || reason === "noSize" || reason === "emptyRows" || reason === "bothShops") return "policy";
  return null;
}/*@end core1*/

export function useNotListedRowEngine({ row, product, can, busy, onAct }) {/*@lift useNotListedRowEngine*/
  const act = actionFor(row.reason);
  const allowed = act && can[act];/*@end useNotListedRowEngine*/
  return {
    act, allowed,
  };
}

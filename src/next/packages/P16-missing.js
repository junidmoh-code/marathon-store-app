// P16-missing: Missing Products and Send to Shops (S145-REDESIGN).
// The list, its choices, Solve, Hide, the division mark and every Undo run on today's own code:
// MissingProductsScreen.jsx, MissingRow.jsx, HiddenProducts.jsx and AutoSolveHistory.jsx lifted word for word
// (lift/P16-missing.json), and the two guarded solve hooks (useProductSolve, useSneakerRequest) called through
// the lifted Engine exactly as today. Nothing here decides stock.
import { createElement } from "react";
import { screen } from "../lazy";

import { writeSwitch } from "../writes";

/** THE ONE WRITE SWITCH (S145-ANSWERS 1): a job is true here only with a named passed same-writes test AND review.
 *  One key per write job:
 *    solve         Solve (takes and gives back the solve claim, then the hook's writes)   [list card and Send to Shops]
 *    division      the division mark (second tap of the division button)
 *    hide          Hide a restock until it is received again
 *    undoSolve, undoDivision, undoHide, undoUnmark   the Undo of each of those (card or message)
 *    unhide        Unhide, in Hidden and in Not Listed (the same update)
 *    unmark        Unmark, in Not Listed
 *    historyUndo   Undo of an auto-solve in History */
const PASSED = {
  // unhide: same-writes jobs "P16-missing/unhide from Hidden", "P16-missing/a warehouse account unhides",
  // "P16-missing/unhide from Not Listed" and S145T's four -s/-t unhide jobs; run 51461979195 (batch 3, LOOK,
  // provisional: must pass again on batch 4 version B); review R1 keys-P11-P16.md PASS. Writes only today's Unhide
  // ({ settings/missingProductsHidden/<pid>: null }, hiddenProductsCore unhideUpdate). hide and undoHide stay off.
  unhide: true,
};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";
// Which Undo a settled card or a message carries, by today's own done label (MissingProductsScreen.jsx: settle()).
export const undoJob = (label) => (label == null ? "undoUnmark" : /^Sent /.test(label) ? "undoSolve" : /^Hidden /.test(label) ? "undoHide" : / only ✓$/.test(label) ? "undoDivision" : "undoUnknown");   // undoUnknown is never passed

const file = () => import("../screens/P16-missing.jsx");
export default {
  screens: {
    "stock.missing": screen(file, "Missing"),
    "stock.missing.solve": screen(file, "MissingSolve"),
  },
  more: {
    "stock.missing.solve": { title: "Send to Shops", job: "Choose who gets which size.", card: "missing_products", role: "missing_products" },
  },
  hosts: [{ for: /^stock\.missing/, Host: screen(() => import("../hosts/P16-missing.jsx"), "MissingHost") }],
  // Refresh the list (today ↻): two arrows round, on the 24 grid like icons.jsx. ("refresh" is P15's name.)
  icons: { reload: createElement("path", { d: "M19.200 12a7.200 7.200 0 1 1-2.100-5.100M19.300 4.600v4h-4" }) },
};

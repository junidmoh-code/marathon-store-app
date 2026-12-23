// P16-missing: Missing Products and Send to Shops (S145-REDESIGN).
// The list, its choices, Solve, Hide, the division mark and every Undo run on today's own code:
// MissingProductsScreen.jsx, MissingRow.jsx, HiddenProducts.jsx and AutoSolveHistory.jsx lifted word for word
// (lift/P16-missing.json), and the two guarded solve hooks (useProductSolve, useSneakerRequest) called through
// the lifted Engine exactly as today. Nothing here decides stock.
import { createElement } from "react";
import { screen } from "../lazy";

/** Buttons that write stay off on the preview (live data) until their same-writes test AND review have passed
 *  (Junid, 22:55, S145-LANES). The test build runs on made-up data (window.__qa is its fake database), so the
 *  buttons work there and writes/P16-missing.mjs can prove them. Set a job to true only after both have passed. */
export const TESTED = { solve: false, division: false, hide: false, undo: false, unhide: false, unmark: false, history: false };
export const writesOn = (job) => TESTED[job] === true || (typeof window !== "undefined" && !!window.__qa);
export const NOT_TESTED = "Not tested yet";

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

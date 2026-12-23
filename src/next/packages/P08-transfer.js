// P08-transfer: stock.transfer and stock.setqty (Set Qty and Adjust).
import { screen } from "../lazy";

/** Who may do what inside stock.setqty: the checks of today's Stock screen, as they are written there
 *  (components/stock/StockView.jsx, lines 96-104). The registry card is only `stock`. */
export function stockWho(app) {
  const actorRole = app?.isSuperAdmin ? "admin" : (app?.permRecord?.stockRole || null);
  const isAdmin = actorRole === "admin";
  const canStock = isAdmin || actorRole === "warehouse" || !!app?.hasPermission?.("stock_add");
  return { actorRole, isAdmin, canStock };
}

/** Buttons that write stock stay off on the preview (live data) until their same-writes test and review pass
 *  (Junid's all-out brief, 23 Dec). Only the test build on made-up data has the build-time constant "qa.0"
 *  (scripts/diag/signal-studio/vite.config.mjs; the real build stamps a git hash), so the buttons work there and the
 *  tests can prove them. A runtime check (a window global) could be switched on from the page; this cannot.
 *  Set a job to true only after both have passed. */
export const TESTED = { setqty: false, adjust: false, transfer: false };
/* global __BUILD_VERSION__ -- compile-time constant injected by vite define */
const QA_BUILD = typeof __BUILD_VERSION__ !== "undefined" && __BUILD_VERSION__ === "qa.0";
export const writesOn = (job) => TESTED[job] === true || QA_BUILD;
export const NOT_TESTED = "Not tested yet";

export default {
  screens: {
    "stock.transfer": screen(() => import("../screens/P08-transfer.jsx"), "StockTransfer"),
    "stock.setqty": screen(() => import("../screens/P08-transfer-setqty.jsx"), "StockSetQty"),
  },
  hosts: [
    { for: /^stock\.setqty$/, Host: screen(() => import("../hosts/P08-transfer.jsx"), "SetQtyHost") },
    { for: /^stock\.transfer$/, Host: screen(() => import("../hosts/P08-transfer-transfer.jsx"), "TransferHost") },
  ],
};

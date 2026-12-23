// P08-transfer: stock.transfer and stock.setqty (Set Qty and Adjust).
import { screen } from "../lazy";
import { writeSwitch } from "../writes";

/** Who may do what inside stock.setqty: the checks of today's Stock screen, as they are written there
 *  (components/stock/StockView.jsx, lines 96-104). The registry card is only `stock`. */
export function stockWho(app) {
  const actorRole = app?.isSuperAdmin ? "admin" : (app?.permRecord?.stockRole || null);
  const isAdmin = actorRole === "admin";
  const canStock = isAdmin || actorRole === "warehouse" || !!app?.hasPermission?.("stock_add");
  return { actorRole, isAdmin, canStock };
}

/** The one write switch (src/next/writes.js). One key per write job of this package:
 *    setqty-save, adjust-apply, transfer-confirm, transfer-retry, print-barcodes (opening the print sheet reserves codes).
 *  A key goes into PASSED only with a named passed same-writes test and review. */
// transfer-confirm and transfer-retry both run doTransfer, whose copied movement carries manual: true (P08-transfer-engine.jsx:437,
// word for word Transfer.jsx). manualFlagAllowlist.test.js flags it and the allowlist is Junid's: neither key goes in here until he says yes.
const PASSED = {
  // adjust-apply: writes/P08-transfer.mjs "adjust: minus one at Hub 1 with a reason", "adjust: plus three at Central",
  // "adjust: no reason is refused, nothing written" (and "self-check: another reason" caught).
  // S145T provisional, confirm on batch 4 version B. Review PASS a05064390a48d5760.
  "adjust-apply": true,
};
export const mayWrite = writeSwitch(PASSED);
export const WRITE_JOBS = ["setqty-save", "adjust-apply", "transfer-confirm", "transfer-retry", "print-barcodes"];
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

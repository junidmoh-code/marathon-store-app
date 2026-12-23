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

export default {
  screens: {
    "stock.transfer": screen(() => import("../screens/P08-transfer.jsx"), "StockTransfer"),
    "stock.setqty": screen(() => import("../screens/P08-transfer-setqty.jsx"), "StockSetQty"),
  },
  hosts: [{ for: /^stock\.setqty$/, Host: screen(() => import("../hosts/P08-transfer.jsx"), "SetQtyHost") }],
};

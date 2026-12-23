// ─── TRANSFER: THE HOST, WHILE stock.transfer IS OPEN (P08-transfer) ─────────
// Runs the copied engine (P08-transfer-engine.jsx) with the props StockView gives Transfer today:
// { products, registry: useLocations(), actorRole }. Mounted only while the Transfer screen is in the tab in
// front, so its reads, its window barcode listener and its draft follow the screen as they do today: leaving
// the Stock tab unmounts it, as leaving the tab unmounts today's Transfer, and the draft brings the cart back.
// Only a send on its way keeps it alive, so that its answers land in the same cart.
import { useEffect } from "react";
import { createHost } from "../engine";
import { useLocations } from "../../components/stock/useStock";
import { useTransferEngine } from "./P08-transfer-engine.jsx";
import { stockWho } from "../packages/P08-transfer.js";

const transfer = createHost(({ app, onHeld }) => {
  const registry = useLocations();
  const v = useTransferEngine({ products: app.products || [], registry, actorRole: stockWho(app).actorRole });
  const busy = !!v.busy; useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return { ...v, registry };
});
export const TransferHost = transfer.Host, useTransfer = transfer.use;

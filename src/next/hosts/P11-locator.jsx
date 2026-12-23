// Hosts of package P11-locator (S145-REDESIGN). Each runs today's lifted engine, word for word, and is
// mounted only while one of its screens is in the stack of the tab in front: its reads stop with it,
// as today's screen's stop when it is left.
import { createHost } from "../engine";
import { useStockLocatorEngine } from "../../components/stockLocator/StockLocator.engine.jsx";
import { useNetworkTotalsEngine } from "../../components/stock/NetworkTotals.engine.jsx";
import { useStockAuditEngine } from "../../components/stock/StockAuditView.engine.jsx";

// The same props App.jsx gives today's screens (App.jsx 17369, 17375, 17376).
const locator = createHost(({ app, onExit }) => useStockLocatorEngine({ products: app.products, onExit }));
const totals = createHost(({ app, onExit }) => useNetworkTotalsEngine({ products: app.products, onExit }));
const audit = createHost(({ app, onExit }) => useStockAuditEngine({ products: app.products, myShop: app.myShop, onExit }));

export const LocatorHost = locator.Host, useLocator = locator.use;
export const TotalsHost = totals.Host, useTotals = totals.use;
export const AuditHost = audit.Host, useAudit = audit.use;

// ─── SET QUANTITY AND ADJUST: THE ENGINES, WHILE stock.setqty IS OPEN (P08-transfer) ───
// Today these are two tabs of the Stock screen (components/stock/StockView.jsx). Only the open tab is
// mounted, so only its reads run: Set Qty listens to stock/<location>, Adjust to stock/<location> or,
// before a location is chosen, to all of stock. Here the same: one engine at a time, the one whose
// segment is chosen, and only while this screen is in the tab in front (the app mounts this host then).
// The engines are the old screens' own code (SetQuantity.engine.jsx, Adjust.engine.jsx, lifted word for
// word). `locations` is read once, as StockView reads it for both tabs.
import { useEffect, useState, useSyncExternalStore } from "react";
import { createHost } from "../engine";
import { useLocations } from "../../components/stock/useStock";
import { useSetQuantityEngine } from "../../components/stock/SetQuantity.engine.jsx";
import { useAdjustEngine } from "../../components/stock/Adjust.engine.jsx";
import { stockWho } from "../packages/P08-transfer.js";

// Which segment is open: "setqty" or "adjust". Today's Stock screen keeps its tab in localStorage "tabState:stock"
// (components/stock/hooks.js usePersistedTab): read each time the screen mounts, written on every tab tap. The new
// frame saves that key when any other Stock screen opens and leaves Set Quantity to this package, so here:
//   - each time Set Quantity opens, the key is read again (the frame may have changed it since) and the tool that
//     opens is saved at once, so a device that went Transfer, then Set Quantity, comes back to Set Quantity;
//   - "adjust" only for an admin (Adjust is an admin-only tab today); anyone else opens on, and saves, "setqty";
//   - every tap on the other tool is saved, as today's tab tap is.
const TAB_KEY = "tabState:stock";
const save = (m) => { try { localStorage.setItem(TAB_KEY, m); } catch { /* ignored, as today */ } };
let mode = "setqty"; const subs = new Set();
const tell = () => subs.forEach((f) => f());
/** Set Quantity opens: read the device, choose the tool, save it. Returns the tool. */
export function openStockMode(isAdmin) {
  let was = null; try { was = localStorage.getItem(TAB_KEY); } catch { was = null; }
  mode = isAdmin && was === "adjust" ? "adjust" : "setqty";
  save(mode);
  return mode;
}
// Saved first, always: the frame may have saved another Stock screen since this module last chose (Adjust > Back >
// Transfer > Back > Adjust), so "already adjust here" does not mean "adjust on the device".
export function setStockMode(m) { save(m); if (m === mode) return; mode = m; tell(); }
export const useStockMode = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => mode);


// The same props StockView gives each tab: { products, registry, actorRole } and isAdmin / canStock.
const setqty = createHost(({ app, registry, who, onHeld }) => {
  const v = useSetQuantityEngine({ products: app.products || [], registry, actorRole: who.actorRole, isAdmin: who.isAdmin, canStock: who.canStock });
  const busy = !!v.busy; useEffect(() => { onHeld(busy); }, [busy, onHeld]);   // a save on its way stays until it is answered
  return { ...v, registry, who };
});
const adjust = createHost(({ app, registry, who, onHeld }) => {
  const v = useAdjustEngine({ products: app.products || [], registry, actorRole: who.actorRole, isAdmin: who.isAdmin });
  const busy = v?.engineReady === true && !!v.busy; useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  // Not an admin: the old screen stops with its own message (it is never mounted for one here).
  return v?.engineReady === true ? { ...v, registry, who } : null;
});
export const useSetQty = setqty.use, useAdjust = adjust.use;

export function SetQtyHost({ app, onHeld }) {
  const registry = useLocations();
  const who = stockWho(app);
  useState(() => openStockMode(who.isAdmin));   // once per opening, before the first draw (today: usePersistedTab's initial read)
  useEffect(() => { tell(); }, []);             // the screen may have drawn before this host: let it see the tool chosen
  const raw = useStockMode(), m = who.isAdmin ? raw : "setqty";
  // StockView draws Set Qty only for canStock, and Adjust is in the tab list only for an admin.
  return (
    <>
      {m === "setqty" && who.canStock && <setqty.Host app={app} registry={registry} who={who} onHeld={onHeld} />}
      {m === "adjust" && who.isAdmin && <adjust.Host app={app} registry={registry} who={who} onHeld={onHeld} />}
    </>
  );
}

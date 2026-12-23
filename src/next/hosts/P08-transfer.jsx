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

// Which half is open: "setqty" or "adjust". Today's Stock screen keeps its tab in localStorage "tabState:stock"
// (components/stock/hooks.js usePersistedTab), written on every tab tap; the new frame saves that key when any other
// Stock screen opens and leaves Set Quantity to this package. The rule (Junid's safety point via S145M, 24 Dec):
//   a way in called Set Quantity always opens the Set Qty half, and the Adjust row always opens the Adjust half;
//   only a restart of a device left on Adjust may open Adjust by itself.
// So Set Quantity opens on Adjust only when (a) the Adjust row asked for it just before opening (setStockMode while
// the screen is closed), or (b) it is the first opening since the page loaded and the device says "adjust" (the
// restart). Every other way in (the Set Quantity row, a search result, an address link) opens Set Qty. This needs no
// change in any way in: they cannot forget it. Adjust is for an admin only; anyone else opens on, and saves, "setqty".
// The half that opens is saved at once, and every tap on the other half is saved, as today's tab tap is.
const TAB_KEY = "tabState:stock";
const save = (m) => { try { localStorage.setItem(TAB_KEY, m); } catch { /* ignored, as today */ } };
let mode = "setqty", asked = null, opened = false, isOpen = false; const subs = new Set();
const tell = () => subs.forEach((f) => f());
/** Set Quantity opens: choose the half by the rule above, save it. Returns the half. */
export function openStockMode(isAdmin) {
  if (isOpen) return mode;   // already open (React may ask twice for one opening)
  let was = null; try { was = localStorage.getItem(TAB_KEY); } catch { was = null; }
  const want = asked ?? (opened ? "setqty" : was);
  asked = null; opened = true; isOpen = true;
  mode = isAdmin && want === "adjust" ? "adjust" : "setqty";
  save(mode);
  return mode;
}
/** Set Quantity closes (its host unmounts). */
export function closeStockMode() { isOpen = false; }
// Saved first, always: the frame may have saved another Stock screen since this module last chose. While the screen
// is closed, a call is a way in asking for that half (the Adjust row): kept for the next opening.
export function setStockMode(m) { save(m); if (!isOpen) asked = m; if (m === mode) return; mode = m; tell(); }
/** For tests: as after a page load. */
export function pageLoadForTests() { mode = "setqty"; asked = null; opened = false; isOpen = false; }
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
  // Open while mounted; the screen may have drawn before this host, so let it see the half chosen.
  useEffect(() => { isOpen = true; tell(); return closeStockMode; }, []);
  const raw = useStockMode(), m = who.isAdmin ? raw : "setqty";
  // StockView draws Set Qty only for canStock, and Adjust is in the tab list only for an admin.
  return (
    <>
      {m === "setqty" && who.canStock && <setqty.Host app={app} registry={registry} who={who} onHeld={onHeld} />}
      {m === "adjust" && who.isAdmin && <adjust.Host app={app} registry={registry} who={who} onHeld={onHeld} />}
    </>
  );
}

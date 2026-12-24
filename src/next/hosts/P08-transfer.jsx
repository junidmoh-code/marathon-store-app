// ─── SET QUANTITY AND ADJUST: THE ENGINES, WHILE stock.setqty IS OPEN (P08-transfer) ───
// Today these are two tabs of the Stock screen (components/stock/StockView.jsx). Only the open tab is
// mounted, so only its reads run: Set Qty listens to stock/<location>, Adjust to stock/<location> or,
// before a location is chosen, to all of stock. Here the same: one engine at a time, the one whose
// segment is chosen, and only while this screen is in the tab in front (the app mounts this host then).
// The engines are the old screens' own code (SetQuantity.engine.jsx, Adjust.engine.jsx, lifted word for
// word). `locations` is read once, as StockView reads it for both tabs.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createHost } from "../engine";
import { useLocations } from "../../components/stock/useStock";
import { useSetQuantityEngine } from "../../components/stock/SetQuantity.engine.jsx";
import { useAdjustEngine } from "../../components/stock/Adjust.engine.jsx";
import { stockWho } from "../packages/P08-transfer.js";
import { useNav } from "../nav";

// Which half is open: "setqty" or "adjust". The rule (S145M's review finding, 24 Dec): a way in called Set Quantity
// always opens the Set Qty half; the Adjust half opens only from the Adjust row, which says so in the screen's own
// params: nav.push("stock.setqty", { half: "adjust" }) (lead-frame-stock.jsx openAdjust). No params, Set Qty: the Set
// Quantity row, a search result, an address link, and a restart, even of a device left on Adjust (a deliberate
// difference from today, S145-REDESIGN 24 Dec). Nothing here reads the device on opening.
// The half belongs to that opened screen (its nav entry), so it is kept while the person looks at another tab and
// comes back (the host closes and opens again for the same entry), and a tap on the other half changes it for that
// screen only. A request that never opened a screen leaves nothing behind. Adjust is for an admin only; anyone else
// opens on, and saves, "setqty". The half shown is saved in "tabState:stock", and every tap on the other half is
// saved, as today's tab tap is (components/stock/hooks.js usePersistedTab); the frame saves that key for every other
// Stock screen.
const TAB_KEY = "tabState:stock";
const save = (m) => { try { localStorage.setItem(TAB_KEY, m); } catch { /* ignored, as today */ } };
const halves = new Map();   // nav entry id of an opened Set Quantity → its half
let mode = "setqty", openId = null; const subs = new Set();
const tell = () => subs.forEach((f) => f());
/** The Set Quantity screen with nav entry `id` opens (or opens again), asked for `half` in its params. Returns the half. */
export function openStockMode(id, half, isAdmin) {
  if (id == null) return mode;
  if (id === openId) return mode;   // already open (React may ask twice for one opening)
  let m = halves.get(id) ?? (half === "adjust" ? "adjust" : "setqty");
  if (!isAdmin) m = "setqty";
  halves.set(id, m); openId = id; mode = m; save(m);   // told after the draw, by the host (not while drawing)
  return m;
}
/** That screen's host closes (another tab, or the screen left). Its half stays with its entry. */
export function closeStockMode() { openId = null; }
/** A tap on the other half: saved on the device, and kept with the open screen. */
export function setStockMode(m) { save(m); if (openId != null) halves.set(openId, m); if (m === mode) return; mode = m; tell(); }
/** For tests: as after a page load. */
export function pageLoadForTests() { halves.clear(); mode = "setqty"; openId = null; }
/** The newest Set Quantity entry on the tab in front (the one this host is mounted for), or null. */
export const setQtyEntry = (nav) => [...(nav?.stacks?.[nav?.tab] || [])].reverse().find((e) => e.key === "stock.setqty") || null;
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
  const who = stockWho(app), entry = setQtyEntry(useNav()), id = entry?.id ?? null, half = entry?.params?.half;
  // Opened for this screen's entry before the first draw; again only if another Set Quantity entry comes in front.
  useMemo(() => openStockMode(id, half, who.isAdmin), [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  // The screen may have drawn before this host: let it see the half chosen. Closed when the host goes.
  useEffect(() => { tell(); }, [id]);
  useEffect(() => closeStockMode, []);
  const raw = useStockMode(), m = who.isAdmin ? raw : "setqty";
  // StockView draws Set Qty only for canStock, and Adjust is in the tab list only for an admin.
  return (
    <>
      {m === "setqty" && who.canStock && <setqty.Host app={app} registry={registry} who={who} onHeld={onHeld} />}
      {m === "adjust" && who.isAdmin && <adjust.Host app={app} registry={registry} who={who} onHeld={onHeld} />}
    </>
  );
}

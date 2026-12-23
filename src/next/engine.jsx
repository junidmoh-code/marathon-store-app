// ─── THE ENGINE, SHARED BY EVERY SCREEN OF AN AREA (S145-REDESIGN) ───────────
// The old app's logic (src/engine/) is written as hooks that one screen calls.
// Here several screens of a stack need the same one (the queue, an order's
// detail, a sheet), so one unseen host calls the hook and hands what it returns
// to whoever asks. A host is mounted only while that job is open, so the same
// data is read as today and no more.
import { isValidElement, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useAssistantEngine } from "../engine/assistant";
import { useHomeEngine } from "../engine/home";
import { useWarehouseEngine } from "../engine/warehouse";

function store() {
  let value = null;
  const subs = new Set();
  return { get: () => value, set: (v) => { value = v; subs.forEach((f) => f()); }, sub: (f) => { subs.add(f); return () => subs.delete(f); } };
}
const shop = store(), hub = store(), home = store(), root = store();

function useHost(st, value) {
  useLayoutEffect(() => { st.set(value); });
  useLayoutEffect(() => () => st.set(null), [st]);
}
export function ShopHost({ products, orders, onExit }) { useHost(shop, useAssistantEngine({ products, orders, onExit })); return null; }
export function HubHost({ products, onExit, onLost }) {
  const v = useWarehouseEngine({ products, onExit });
  // The engine drops a remembered hub this person may not work in: then there is no hub to show.
  useEffect(() => { let kept = true; try { kept = !!localStorage.getItem("warehouseHub"); } catch { /* cannot tell */ } if (!kept) onLost?.(); });
  // With no hub this person may work in, the engine answers with its own picker: here that means "no hub".
  useHost(hub, isValidElement(v) ? null : v);
  return null;
}
/** The counts beside the rows of a first screen: read only while one is open, as on today's home. */
export function HomeHost({ app }) {
  useHost(home, useHomeEngine({
    onSelect: () => {}, orders: app.orders, returnsLog: app.returnsLog, products: app.products, hasPermission: app.hasPermission,
    canAccessStock: app.canAccessStock, isSuperAdmin: app.isSuperAdmin, push: app.push, mute: app.mute,
  }));
  return null;
}
export const useShop = () => useSyncExternalStore(shop.sub, shop.get);
export const useHub = () => useSyncExternalStore(hub.sub, hub.get);
export const useHome = () => useSyncExternalStore(home.sub, home.get);

// Who is signed in, what they may open, and the data every screen shares.
export const useRootHost = (value) => { useLayoutEffect(() => { if (root.get() !== value) root.set(value); }, [value]); };
export const useRoot = () => useSyncExternalStore(root.sub, root.get);

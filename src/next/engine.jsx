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
import { useMirrorState } from "../offline/MirrorDot.jsx";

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
/** For packages: const Transfer = createHost(({ app, onExit, onHeld }) => useTransferEngine(app)); then
 *  Transfer.Host goes in the package's hosts, and Transfer.use() gives any of its screens what the hook returned
 *  (null until it is there). */
export function createHost(useEngine) {
  const st = store();
  return { Host: (props) => { useHost(st, useEngine(props)); return null; }, use: () => useSyncExternalStore(st.sub, st.get) };
}
export function ShopHost({ products, orders, onExit, onHeld }) {
  const v = useAssistantEngine({ products, orders, onExit }); useHost(shop, v);
  // A cart, an order on its way, or the numbers just placed: kept while the person looks at another tab.
  const held = v.cart.length > 0 || v.submitting || v.lastOrders.length > 0; useEffect(() => { onHeld(held); }, [held, onHeld]);
  return null;
}
export function HubHost({ products, onExit, onLost, onHeld }) {
  const v = useWarehouseEngine({ products, onExit });
  // The engine drops a remembered hub this person may not work in: then there is no hub to show.
  useEffect(() => { let kept = true; try { kept = !!localStorage.getItem("warehouseHub"); } catch { /* cannot tell */ } if (!kept) onLost?.(); });
  // A send not yet answered, or a display pair half chosen: the guard against sending twice and the "did not save"
  // message live in the engine, so it stays until they are done.
  const held = !isValidElement(v) && (Object.keys(v.optimisticSent || {}).length > 0 || v.sendingRef?.current?.size > 0 || Object.values(v.sendFlows || {}).some((f) => f && f.step && f.step !== "idle"));
  useEffect(() => { onHeld(held); }, [held, onHeld]);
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
export const shopNow = () => shop.get();   // for a tap: the shop as it is at that moment, not as last drawn
export const useHub = () => useSyncExternalStore(hub.sub, hub.get);
export const useHome = () => useSyncExternalStore(home.sub, home.get);

/** This device's offline copy, watched once for the dot on every first screen. */
const copy = store();
export function CopyWatch() { useHost(copy, useMirrorState()); return null; }
export const useCopy = () => useSyncExternalStore(copy.sub, copy.get);

// Who is signed in, what they may open, and the data every screen shares.
export const useRootHost = (value) => { useLayoutEffect(() => { if (root.get() !== value) root.set(value); }, [value]); };
export const useRoot = () => useSyncExternalStore(root.sub, root.get);

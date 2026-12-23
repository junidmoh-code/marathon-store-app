// ─── THE ENGINE, SHARED BY EVERY SCREEN OF AN AREA (S145-REDESIGN) ───────────
// The old app's logic (src/engine/) is written as hooks that one screen calls.
// Here several screens of a stack need the same one (the queue, an order's
// detail, a sheet), so one unseen host calls the hook and hands what it returns
// to whoever asks. The host is mounted only while that job is open, so the same
// data is read as today and no more.
import { useLayoutEffect, useSyncExternalStore } from "react";
import { useAssistantEngine } from "../engine/assistant";
import { useWarehouseEngine } from "../engine/warehouse";

function store() {
  let value = null; const subs = new Set();
  return { get: () => value, set: (v) => { value = v; subs.forEach((f) => f()); }, sub: (f) => { subs.add(f); return () => subs.delete(f); } };
}
const shop = store(), hub = store();
function useHost(st, value) {
  useLayoutEffect(() => { st.set(value); });
  useLayoutEffect(() => () => st.set(null), [st]);
}
export function ShopHost({ products, orders, onExit }) { useHost(shop, useAssistantEngine({ products, orders, onExit })); return null; }
export function HubHost({ products, onExit }) { useHost(hub, useWarehouseEngine({ products, onExit })); return null; }
export const useShop = () => useSyncExternalStore(shop.sub, shop.get);
export const useHub = () => useSyncExternalStore(hub.sub, hub.get);

// What the root of the app holds: who is signed in, what they may open, the data
// every screen shares. One object, set by the root on each render.
const root = store();
export const useRootHost = (value) => { useHost(root, value); };
export const useRoot = () => useSyncExternalStore(root.sub, root.get);

// P20-add (S145-REDESIGN): products.distribute is answered by two hosts side by side
// (P19's AdminHost and P20's DistributeHost, `beside: true`). Here both run the way
// App.jsx mounts package hosts (a host is drawn while its screen is in the open tab's
// stack, or while it says it is held), with every engine replaced by a counter: no
// read, no write, no network. Made-up product ids only.
import React, { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const S = vi.hoisted(() => ({
  nav: null, admin: null, dist: null,
  adminMounts: 0, adminUnmounts: 0, distMounts: [], distUnmounts: [], distProducts: [], adminSeenAtDistCall: [],
  adminStore: null,
}));

// createHost exactly as src/next/engine.jsx makes it (that file pulls in every old engine, so it is not imported here).
vi.mock("../engine", () => {
  const store = () => { let value = null; const subs = new Set(); return { get: () => value, set: (v) => { value = v; subs.forEach((f) => f()); }, sub: (f) => { subs.add(f); return () => subs.delete(f); } }; };
  const useHost = (st, value) => { useLayoutEffect(() => { st.set(value); }); useLayoutEffect(() => () => st.set(null), [st]); };
  let n = 0;
  return {
    useRoot: () => ({ access: { canOpen: () => true } }),   // the root, as App.jsx sets it: an admin who may open the list
    createHost: (useEngine) => {
      const st = store(); if (n++ === 0) S.adminStore = st;   // P19's file makes the admin host first
      return { Host: (props) => { useHost(st, useEngine(props)); return null; }, use: () => useSyncExternalStore(st.sub, st.get) };
    },
  };
});
vi.mock("../nav", () => ({ useNav: () => S.nav }));
vi.mock("../../engine/admin", () => ({
  useAdminEngine: () => {
    useEffect(() => { S.adminMounts++; return () => { S.adminUnmounts++; }; }, []);
    return S.admin;
  },
}));
vi.mock("../../engine/productDetail", () => ({ useProductDetailEngine: () => ({}) }));
vi.mock("../../engine/names", () => ({ useNameReviewEngine: () => ({}) }));
vi.mock("../../components/admin/duplicateGate", () => ({ prefillIsFresh: () => false }));
vi.mock("../../utils/serverTime", () => ({ serverNowMs: () => 0 }));
vi.mock("../../components/stock/InitialDistributionWizard.engine.jsx", () => ({
  useInitialDistributionEngine: ({ product }) => {
    S.distProducts.push(product.id); S.adminSeenAtDistCall.push(!!S.adminStore?.get());
    useEffect(() => { S.distMounts.push(product.id); return () => { S.distUnmounts.push(product.id); }; }, [product.id]);
    return S.dist;
  },
}));

const { AdminHost } = await import("../hosts/P19-catalogue.jsx");
const { DistributeHost } = await import("../hosts/P20-add-distribute.jsx");
const P20 = (await import("../packages/P20-add.js")).default;

// App.jsx lines 135 and 160-164, with the hosts drawn in the order given.
function Slot({ h, app, hold }) {
  const onHeld = useCallback((on) => hold(h.id, on), [hold, h.id]);
  useEffect(() => () => hold(h.id, false), [hold, h.id]);
  return <h.Host app={app} onExit={() => {}} onHeld={onHeld} />;
}
let HELD = {};
function Shell({ hosts, app }) {
  const [held, setHeld] = useState({});
  const hold = useCallback((id, on) => setHeld((h) => (!!h[id] === !!on ? h : { ...h, [id]: !!on })), []);
  HELD = held;
  const stack = S.nav.stacks[S.nav.tab] || [];
  return hosts.filter((h) => held[h.id] || stack.some((s) => h.for.test(s.key))).map((h) => <Slot key={h.id} h={h} app={app} hold={hold} />);
}
const ADMIN = { id: "admin", for: /^products\.(list|detail|add|distribute)/, Host: AdminHost };
const DIST = { id: "dist", for: /^products\.distribute$/, beside: true, Host: DistributeHost };

const navWith = (stack, tab = "products") => ({ tab, stacks: { products: stack, orders: [{ key: "orders.home" }] } });
const draw = (hosts, app) => { let r; act(() => { r = TestRenderer.create(<Shell hosts={hosts} app={app} />); }); return r; };
const redraw = (r, hosts, app) => act(() => { r.update(<Shell hosts={hosts} app={app} />); });
const adminValue = (over = {}) => ({ addFormBusy: false, saving: false, distribProduct: null, ...over });

beforeEach(() => {
  Object.assign(S, { adminMounts: 0, adminUnmounts: 0, distMounts: [], distUnmounts: [], distProducts: [], adminSeenAtDistCall: [] });
  HELD = {};
});

describe("products.distribute: two hosts beside each other", () => {
  it("the package marks its host as one beside P19's", () => {
    expect(P20.hosts).toHaveLength(1);
    expect(P20.hosts[0].beside).toBe(true);
    expect(P20.hosts[0].for.test("products.distribute")).toBe(true);
  });

  it("DistributeHost starts nothing until AdminView's engine has answered, whichever host is drawn first", () => {
    for (const order of [[DIST, ADMIN], [ADMIN, DIST]]) {
      S.distProducts = []; S.adminSeenAtDistCall = []; S.distMounts = [];
      S.nav = navWith([{ key: "products.list" }, { key: "products.distribute", params: { productId: "p-made-up-1" } }]);
      S.admin = adminValue(); S.dist = { busy: false, step: "edit" };
      const r = draw(order, { products: [{ id: "p-made-up-1", name: "Testing Scent Amber 100ml" }] });
      expect(S.distProducts.length).toBeGreaterThan(0);
      expect(S.adminSeenAtDistCall.every(Boolean)).toBe(true);
      expect(S.distMounts).toEqual(["p-made-up-1"]);
      act(() => r.unmount());
    }
  });

  it("with no AdminHost at all, DistributeHost draws nothing and starts nothing", () => {
    S.nav = navWith([{ key: "products.distribute", params: { productId: "p-made-up-1" } }]);
    S.admin = adminValue(); S.dist = { busy: true, step: "edit" };
    const r = draw([DIST], { products: [{ id: "p-made-up-1" }] });
    expect(S.distProducts).toEqual([]);
    expect(HELD.dist).toBeFalsy();
    act(() => r.unmount());
  });

  it("each engine runs once: one AdminView engine, one distribution engine (so no read or listener twice)", () => {
    S.nav = navWith([{ key: "products.list" }, { key: "products.add" }, { key: "products.distribute", params: { productId: "p-made-up-1", from: "add" } }]);
    S.admin = adminValue({ distribProduct: { id: "p-made-up-1" }, addFormBusy: true }); S.dist = { busy: false, step: "edit" };
    const r = draw([ADMIN, DIST], { products: [] });
    redraw(r, [ADMIN, DIST], { products: [] });
    expect(S.adminMounts).toBe(1);
    expect(S.distMounts).toEqual(["p-made-up-1"]);
    act(() => r.unmount());
  });

  it("from the add flow, half done: both hosts hold and stay mounted when the person changes tab", () => {
    S.nav = navWith([{ key: "products.list" }, { key: "products.add" }, { key: "products.distribute", params: { productId: "p-made-up-1", from: "add" } }]);
    // AdminView's own addFormBusy is true while distribProduct is set (engine/admin.jsx: `|| !!distribProduct ||`).
    S.admin = adminValue({ distribProduct: { id: "p-made-up-1", name: "Testing Scent Amber 100ml" }, addFormBusy: true });
    S.dist = { busy: false, step: "edit" };                        // numbers half chosen
    const r = draw([ADMIN, DIST], { products: [] });               // the new product is not in the list yet
    expect(S.distMounts).toEqual(["p-made-up-1"]);
    expect(HELD).toEqual({ admin: true, dist: true });

    S.dist = { busy: true, step: "edit" };                         // transfers on their way
    redraw(r, [ADMIN, DIST], { products: [] });
    S.nav = { ...S.nav, tab: "orders" };                           // another tab in front
    redraw(r, [ADMIN, DIST], { products: [] });
    expect(HELD).toEqual({ admin: true, dist: true });
    expect(S.adminUnmounts).toBe(0);
    expect(S.distUnmounts).toEqual([]);
    expect(S.distMounts).toEqual(["p-made-up-1"]);                  // not started again

    S.nav = { ...S.nav, tab: "products" };                         // back: the same engines, still mid-batch
    redraw(r, [ADMIN, DIST], { products: [] });
    expect(S.adminMounts).toBe(1);
    expect(S.distMounts).toEqual(["p-made-up-1"]);
    act(() => r.unmount());
  });

  it("from a product's page (no add flow): the batch keeps going on another tab even though AdminHost lets go", () => {
    S.nav = navWith([{ key: "products.list" }, { key: "products.distribute", params: { productId: "p-made-up-2" } }]);
    S.admin = adminValue(); S.dist = { busy: true, step: "edit" };
    const app = { products: [{ id: "p-made-up-2", name: "Testing Runner Grey" }] };
    const r = draw([ADMIN, DIST], app);
    expect(!!HELD.admin).toBe(false); expect(HELD.dist).toBe(true);
    S.nav = { ...S.nav, tab: "orders" };
    redraw(r, [ADMIN, DIST], app);
    expect(S.adminUnmounts).toBe(1);                               // AdminHost held nothing of its own
    expect(S.distUnmounts).toEqual([]);                            // the distribution did not stop
    expect(HELD.dist).toBe(true);

    S.dist = { busy: false, step: "done", result: { failed: [] } }; // all sent: nothing left to hold
    redraw(r, [ADMIN, DIST], app);
    expect(S.distUnmounts).toEqual(["p-made-up-2"]);
    expect(HELD.dist).toBe(false);
    act(() => r.unmount());
  });
});

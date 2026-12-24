// P20-add / P19 (S145-REDESIGN): tapping the Products tab while already in Products goes back to its home
// (nav.jsx setTab → popToRoot). AdminView's engine must stay up through that, as today's AdminView does
// while Admin is open: opening Add Product next must not start it again, so productSaveIssues and the
// insights log are read once, not twice. The host is mounted the way App.jsx mounts package hosts, with
// P19's own `for` pattern. Every engine is a counter: no read, no write, no network.
import React, { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const S = vi.hoisted(() => ({ nav: null, root: null, adminMounts: 0, adminStops: 0, issuesCalls: 0, busy: false, A: null }));

// createHost exactly as src/next/engine.jsx makes it (that file pulls in every old engine, so it is not imported here).
vi.mock("../engine", () => {
  const store = () => { let value = null; const subs = new Set(); return { get: () => value, set: (v) => { value = v; subs.forEach((f) => f()); }, sub: (f) => { subs.add(f); return () => subs.delete(f); } }; };
  const useHost = (st, value) => { useLayoutEffect(() => { st.set(value); }); useLayoutEffect(() => () => st.set(null), [st]); };
  return { useRoot: () => S.root, createHost: (useEngine) => { const st = store(); return { Host: (props) => { useHost(st, useEngine(props)); return null; }, use: () => useSyncExternalStore(st.sub, st.get) }; } };
});
vi.mock("../nav", () => ({ useNav: () => S.nav }));
// The stand-in keeps a search in its own state, as engine/admin.jsx keeps productSearch: it is lost if the engine stops.
vi.mock("../../engine/admin", async () => {
  const { useState } = await import("react");
  return { useAdminEngine: () => {
    useEffect(() => { S.adminMounts++; return () => { S.adminStops++; }; }, []);
    const [productSearch, setProductSearch] = useState("");
    return { addFormBusy: S.busy, saving: false, productSearch, setProductSearch };
  } };
});
vi.mock("../../engine/productDetail", () => ({ useProductDetailEngine: () => ({}) }));
vi.mock("../../engine/names", () => ({ useNameReviewEngine: () => ({}) }));
vi.mock("../../components/admin/duplicateGate", () => ({ prefillIsFresh: () => false }));
vi.mock("../../utils/serverTime", () => ({ serverNowMs: () => 0 }));
vi.mock("../../createProduct/SaveIssuesList.engine.jsx", () => ({
  useSaveIssuesEngine: () => { useEffect(() => { S.issuesCalls++; }, []); return { issues: [] }; },   // the lifted engine calls productSaveIssues once per mount
}));

const { AdminHost, useAdmin } = await import("../hosts/P19-catalogue.jsx");
const P19 = (await import("../packages/P19-catalogue.js")).default;
const FOR = P19.hosts.find((h) => /AdminHost/.test(h.Host.displayName || "")).for;

// App.jsx: a host is drawn while a screen of the open tab's stack matches it, or while it says it is held.
const ADMIN = { products: [], access: { canOpen: () => true }, authUser: { uid: "made-up-admin-1" }, permRecord: { stockRole: "admin" } };
const NO_LIST = { products: [], access: { canOpen: (k) => k !== "products.list" }, authUser: { uid: "made-up-staff-2" } };
function Slot({ hold, app }) {
  const onHeld = useCallback((on) => hold(on), [hold]);
  const { access, ...engine } = app;   // as App.jsx: the host gets the app engine without access, which is in the root
  S.root = { ...engine, access };
  return <AdminHost app={engine} onExit={() => {}} onHeld={onHeld} />;
}
function Reader() { S.A = useAdmin(); return null; }   // a screen reading the engine
function Shell({ app = ADMIN }) {
  const [held, setHeld] = useState(false);
  const stack = S.nav.stacks[S.nav.tab] || [];
  return <><Reader />{held || stack.some((s) => FOR.test(s.key)) ? <Slot hold={setHeld} app={app} /> : null}</>;
}
const at = (...keys) => ({ tab: "products", stacks: { products: keys.map((key, i) => ({ key, id: i + 1, params: {} })) } });
const open = (app) => { let r; act(() => { r = TestRenderer.create(<Shell app={app} />); }); return r; };
const go = (r, nav, app) => { S.nav = nav; act(() => { r.update(<Shell app={app} />); }); };

beforeEach(() => { S.adminMounts = 0; S.adminStops = 0; S.issuesCalls = 0; S.busy = false; S.A = null; });

describe("AdminView's engine in the Products tab", () => {
  it("P19's AdminHost answers for the Products home too", () => {
    for (const k of ["products.home", "products.list", "products.detail", "products.add", "products.add.saving", "products.distribute"]) expect(FOR.test(k), k).toBe(true);
    expect(FOR.test("products.names")).toBe(false);
  });
  it("a first open of the Products home starts nothing: no engine, no productSaveIssues", () => {
    S.nav = at("products.home"); const r = open();
    expect(S.adminMounts).toBe(0); expect(S.issuesCalls).toBe(0);
    act(() => r.unmount());
  });
  it("tapping Products again asks nothing twice", () => {   // list → the Products tab (home) → Add Product, Still Saving
    S.nav = at("products.home", "products.list"); const r = open();
    expect(S.adminMounts).toBe(1); expect(S.issuesCalls).toBe(1);
    go(r, at("products.home"));
    go(r, at("products.home", "products.add"));
    go(r, at("products.home", "products.add", "products.add.saving"));
    expect(S.adminMounts).toBe(1); expect(S.issuesCalls).toBe(1);
    act(() => r.unmount());
  });
  it("never under AI Studio, Marketing or Photo Replacement, even when it was up on the home before", () => {
    for (const k of ["products.photos", "products.marketing", "products.photos.replace"]) {
      S.adminMounts = 0; S.issuesCalls = 0;
      S.nav = at("products.home", k); let r = open();
      expect(S.adminMounts, k).toBe(0); expect(S.issuesCalls, k).toBe(0);
      act(() => r.unmount());
      S.nav = at("products.home", "products.list"); r = open();          // up from the list, kept on the home …
      go(r, at("products.home"));
      const before = S.adminMounts;
      go(r, at("products.home", k));                                     // … gone under the other screen
      go(r, at("products.home"));                                        // and not started again by the home
      expect(S.adminMounts, k).toBe(before); expect(S.issuesCalls, k).toBe(1);
      act(() => r.unmount());
    }
  });
  it("kept on the home only while Products is the open tab: once left, it stops and the home starts nothing", () => {
    S.nav = at("products.home", "products.list"); const r = open();
    go(r, at("products.home"));
    expect(S.adminMounts).toBe(1);
    go(r, { ...at("products.home"), tab: "orders", stacks: { ...at("products.home").stacks, orders: [{ key: "orders.home", id: 9, params: {} }] } });
    go(r, at("products.home"));                                          // back in Products, on its home
    go(r, at("products.home"));
    expect(S.adminMounts).toBe(1); expect(S.issuesCalls).toBe(1);        // nothing started again by the home
    go(r, at("products.home", "products.list"));                          // the list starts it, as opening Admin does today
    expect(S.adminMounts).toBe(2); expect(S.issuesCalls).toBe(2);
    act(() => r.unmount());
  });
  it("another person signed in: the kept engine is dropped and a fresh one starts", () => {
    S.nav = at("products.home", "products.list"); const r = open();
    go(r, at("products.home"));
    const other = { ...ADMIN, authUser: { uid: "made-up-admin-3" } };
    go(r, at("products.home"), other);                                    // on the home: the other person's engine does not start
    expect(S.adminMounts).toBe(1);
    go(r, at("products.home", "products.list"), other);                   // their list: a fresh start
    expect(S.adminMounts).toBe(2); expect(S.issuesCalls).toBe(2);
    act(() => r.unmount());
  });
  it("a role or permission change that keeps the list does not restart the engine (a half-typed product stays)", () => {
    S.nav = at("products.home", "products.list", "products.add"); const r = open();
    act(() => S.A.setProductSearch("made-up search"));
    go(r, at("products.home", "products.list", "products.add"), { ...ADMIN, permRecord: { stockRole: "store", permissions: { x: true } } });
    go(r, at("products.home", "products.list", "products.add"), { ...ADMIN, isSuperAdmin: true });
    expect(S.adminMounts).toBe(1); expect(S.adminStops).toBe(0); expect(S.issuesCalls).toBe(1);
    expect(S.A.productSearch).toBe("made-up search");
    act(() => r.unmount());
  });
  it("a role change that takes the list away stops the engine", () => {
    S.nav = at("products.home", "products.list"); const r = open();
    go(r, at("products.home", "products.list"), { ...ADMIN, access: NO_LIST.access, permRecord: { stockRole: "store" } });
    expect(S.adminMounts).toBe(1); expect(S.adminStops).toBe(1);
    act(() => r.unmount());
  });
  it("busy keeps a running engine after the list is taken away, but never starts one again", () => {
    S.busy = true;
    S.nav = at("products.home", "products.list", "products.add"); const r = open();
    const lost = { ...ADMIN, access: NO_LIST.access, permRecord: { stockRole: "store" } };
    go(r, at("products.home", "products.list", "products.add"), lost);    // a product being saved: kept
    expect(S.adminMounts).toBe(1); expect(S.adminStops).toBe(0);
    S.busy = false;
    go(r, at("products.home", "products.list", "products.add"), lost);    // the save is done: it stops …
    go(r, at("products.home", "products.list", "products.add"), lost);
    expect(S.adminStops).toBe(1); expect(S.adminMounts).toBe(1);          // … and nothing starts it again
    act(() => r.unmount());
  });
  it("another person signs in while the last one's engine is busy: the busy flag does not start an engine for them", () => {
    S.busy = true;
    S.nav = at("products.home", "products.list", "products.add"); const r = open();
    go(r, at("products.home", "products.add"), { ...NO_LIST, permRecord: { stockRole: "store" } });
    expect(S.adminMounts).toBe(1); expect(S.adminStops).toBe(1); expect(S.issuesCalls).toBe(1);
    act(() => r.unmount());
  });
  it("list with a search → Missing Prices (or another screen from its menu) → Back: the search is still there, one start, one productSaveIssues", () => {
    for (const k of ["products.prices", "products.categories", "products.concrete", "products.settings.taxonomy"]) {
      S.adminMounts = 0; S.issuesCalls = 0;
      S.nav = at("products.home", "products.list"); const r = open();
      act(() => S.A.setProductSearch("made-up search"));
      go(r, at("products.home", "products.list", k));
      expect(S.A?.productSearch, k).toBe("made-up search");
      go(r, at("products.home", "products.list"));                          // Back
      expect(S.A.productSearch, k).toBe("made-up search");
      expect(S.adminMounts, k).toBe(1); expect(S.issuesCalls, k).toBe(1);
      act(() => r.unmount());
    }
  });
  it("nothing for a person who may not open the product list", () => {
    S.nav = at("products.home", "products.list"); const r = open(NO_LIST);
    go(r, at("products.home", "products.add"), NO_LIST);
    expect(S.adminMounts).toBe(0); expect(S.issuesCalls).toBe(0);
    act(() => r.unmount());
  });
});

// @vitest-environment jsdom
// P10-moves screens: who sees which button, and that each button calls today's function with today's arguments.
// The engines and the stock-hold store are stand-ins here; scripts/diag/newapp/writes/P10-moves.mjs proves the
// real writes against the old app.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavProvider, ScreenCtx } from "../nav";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const S = vi.hoisted(() => ({ app: null, transit: null, excess: null, shelf: null, movements: null }));
vi.mock("../hosts/P10-moves.jsx", () => ({
  useTransit: () => S.transit, useExcess: () => S.excess, useShelf: () => S.shelf, useMovementsEngine: () => S.movements,
  stockActorRole: (app) => (app?.isSuperAdmin ? "admin" : (app?.permRecord?.stockRole || null)), SHELF_PROPS: { loc: "central", stripOnly: true },
}));
vi.mock("../engine", () => ({ useRoot: () => S.app }));
vi.mock("../registry", async (orig) => ({ ...(await orig()), openOldApp: vi.fn() }));
vi.mock("../../components/stock/stockHoldStore", () => ({
  loadHoldConfig: vi.fn(async () => ({ enabled: true, delegates: { "u-del": true } })),
  loadHeld: vi.fn(async () => ({ hub1: { h0: { productId: "p1", productName: "Shoe", size: "8", qty: 2, shipmentId: "2026-12-23_1400", windowLabel: "14:00" } } })),
  releaseShipment: vi.fn(async () => ({ released: 1, releasedUnits: 2, skipped: 0, carriedAway: 0, staledCells: 0, failures: [] })),
  setHoldEnabled: vi.fn(async () => ({ ok: true })),
}));

const { InTransitScreen } = await import("./P10-moves-transit.jsx");
const { ExcessScreen } = await import("./P10-moves-excess.jsx");
const { ShipmentScreen } = await import("./P10-moves-shipment.jsx");
const { ShelfChecksScreen } = await import("./P10-moves.jsx");
const store = await import("../../components/stock/stockHoldStore");
const { openOldApp } = await import("../registry");
const { JUNID_EMAIL } = await import("../../config/superAdmins.js");

let root, box;
const nav = { tab: "stock", stacks: { stock: [{ key: "stock.home" }, { key: "stock.x" }] }, scrollers: new Map(), push: vi.fn(), pop: vi.fn() };
async function show(el) {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  await act(async () => { root.render(<NavProvider nav={nav}><ScreenCtx.Provider value={{ id: "t", top: true, active: true, canBack: true }}>{el}</ScreenCtx.Provider></NavProvider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const q = (sel) => box.querySelector(sel), all = (sel) => [...box.querySelectorAll(sel)];
const byText = (t) => all("button").find((b) => b.textContent.includes(t));
const tap = async (el) => { await act(async () => { el.click(); await new Promise((r) => setTimeout(r, 0)); }); };
beforeEach(() => { vi.clearAllMocks(); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); });

const transfer = { id: "t1", status: "dispatched", from: "central", to: "hub1", createdAt: new Date().toISOString(), lines: { p1: { 8: 2 } } };
const transitEngine = (actorRole) => ({ actorRole, open: [transfer], byId: new Map([["p1", { name: "Shoe" }]]), edits: {}, busyId: null, registry: null,
  transitOn: true, switching: false, flipTransit: vi.fn(), receive: vi.fn(), setEdit: vi.fn(), toast: null });

describe("In Transit", () => {
  it("receives through the engine's receive(), and the admin has the transit switch", async () => {
    S.transit = transitEngine("admin"); await show(<InTransitScreen />);
    await tap(q("[data-act=receive]")); expect(S.transit.receive).toHaveBeenCalledWith(transfer);
    await tap(q('[role=switch][aria-label="Transit Lanes"]')); expect(S.transit.flipTransit).toHaveBeenCalled();
    await tap(q('[aria-label^="Less"]')); expect(S.transit.setEdit).toHaveBeenCalledWith("t1", "p1/8", 1, 2);
  });
  it("shows no switch and no close-short button to a warehouse account", async () => {
    S.transit = { ...transitEngine("warehouse"), open: [{ ...transfer, status: "discrepancy", received: { p1: { 8: 1 } } }] };
    await show(<InTransitScreen />);
    expect(q("[role=switch]")).toBeNull(); expect(q("[data-act=close-short]")).toBeNull(); expect(q("[data-act=receive]")).toBeNull();
  });
});

describe("Excess Stock", () => {
  const card = { key: "marathon-pe|p1", loc: "marathon-pe", pid: "p1", name: "Tee", totalExcess: 3, sizes: [{ size: "M", have: 4, target: 1, excess: 3, toHub: 0, toCentral: 3 }] };
  const engine = () => ({ destView: "central", setDestView: vi.fn(), hubViewLabel: "Hub 2", destTotals: { hub: 0, central: 3 }, shown: [card], groups: [{ label: "T-Shirts & Polos", items: [card], units: 3 }],
    sources: ["marathon-pe"], locFilter: "all", setLocFilter: vi.fn(), locCount: () => 1, routes: [], printRoute: vi.fn(), search: "", setSearch: vi.fn(),
    label: (l) => l, CENTRAL: "central", hubDestOf: () => "hub2", bufferHub: () => false, hubQtyOf: () => 0, centralQtyOf: () => 3, setEdits: vi.fn(),
    byId: new Map(), busy: false, transferTo: vi.fn(), lastResult: null, movedTotal: 0 });
  it("is closed to a non-admin, as StockView's tab is", async () => {
    S.app = { isSuperAdmin: false, permRecord: { stockRole: "warehouse" } }; S.excess = engine(); await show(<ExcessScreen />);
    expect(box.textContent).toContain("For Admins"); expect(q("[data-act=transfer]")).toBeNull();
  });
  it("transfers through the engine's transferTo() for an admin", async () => {
    S.app = { isSuperAdmin: false, permRecord: { stockRole: "admin" } }; S.excess = engine(); await show(<ExcessScreen />);
    await tap(q("[data-act=transfer]")); expect(S.excess.transferTo).toHaveBeenCalledWith(card, "central");
    await tap(q("[data-act=excess-central]")); expect(openOldApp).toHaveBeenCalledWith("stock.health");
  });
});

describe("Shipment Release", () => {
  it("releases a whole shipment with nothing carried, and the owner has the switch", async () => {
    S.app = { authUser: { email: JUNID_EMAIL, uid: "u-owner" }, stockRole: "admin" };
    await show(<ShipmentScreen />);
    await tap(q("[data-act=release]"));
    const arg = store.releaseShipment.mock.calls[0][0];
    expect(arg.dest).toBe("hub1"); expect(arg.skipLineIds.size).toBe(0); expect(arg.actorRole).toBe("admin"); expect(arg.shipment.lines).toHaveLength(1);
    expect(store.loadHeld).toHaveBeenCalledTimes(2);   // on open, and again after the release, as today
    await tap(q('[role=switch][aria-label="Holding"]')); expect(store.setHoldEnabled).toHaveBeenCalledWith(false);
  });
  it("a named delegate may release; a stranger may not", async () => {
    S.app = { authUser: { email: "x@example.invalid", uid: "u-del" }, stockRole: "warehouse" }; await show(<ShipmentScreen />);
    expect(q("[data-act=release]")).not.toBeNull(); expect(q('[aria-label="Holding"]')).toBeNull();
    await tap(q("[data-act=release]")); expect(store.releaseShipment.mock.calls[0][0].actorRole).toBe("warehouse");
    await act(async () => root.unmount()); box.remove();
    S.app = { authUser: { email: "y@example.invalid", uid: "u-other" }, stockRole: "admin" }; await show(<ShipmentScreen />);
    expect(q("[data-act=release]")).toBeNull(); expect(box.textContent).toContain("Owner Only");
  });
});

describe("Shelf Checks", () => {
  it("lists Central's website orders, longest waiting first, and answers in the current app", async () => {
    S.shelf = { engineReady: true, webRows: [{ key: "b", orderNumber: 1769, productName: "Later", createdAt: 200 }, { key: "a", orderNumber: 1768, productName: "Earlier", createdAt: 100 }] };
    await show(<ShelfChecksScreen />);
    expect(all("[data-web-row]").map((e) => e.dataset.webRow)).toEqual(["a", "b"]);
    await tap(q("[data-act=answer]")); expect(openOldApp).toHaveBeenCalledWith("stock.restock");
  });
  it("is loading, not empty, until the first list arrives", async () => {
    S.shelf = { engineReady: false }; await show(<ShelfChecksScreen />);
    expect(q('[aria-label="Loading"]')).not.toBeNull(); expect(box.textContent).not.toContain("Nothing Waiting");
  });
});

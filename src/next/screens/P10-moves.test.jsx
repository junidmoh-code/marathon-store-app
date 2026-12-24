// P10-moves screens: who sees which button, and that each button calls today's function with today's arguments.
// The engines and the stock-hold store are stand-ins here; scripts/diag/newapp/writes/P10-moves.mjs proves the
// real writes against the old app. No browser here (the repo has no jsdom): react-test-renderer, as nav.test.jsx,
// with the shared kit drawn as plain elements that keep the props the screens give it.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ app: null, transit: null, excess: null, central: null, shelf: null, movements: null, reads: [], db: {}, updates: [], call: null }));
// The real kit, with only what these tests look into replaced; every other part (Icon, …) is the real one.
vi.mock("../kit", async (real) => {
  const h = (await import("react")).createElement;
  const Row = ({ icon, title, sub, value, count, badge, chevron, check, red, button, onClick, right, disabled, ...p }) =>
    (onClick || button ? h("button", { type: "button", onClick, disabled, ...p }, title, sub, value, right) : h("div", p, title, sub, value, right));
  return { ...(await real()),
    Page: ({ title, trail, under, children }) => h("div", null, title, trail, under, children),
    Group: ({ header, footer, children }) => h("div", null, header, children, footer),
    Row, NavRow: ({ to, title }) => h("button", { type: "button", "data-to": to }, title || to),
    Button: ({ children, busy, kind, ...p }) => h("button", { type: "button", ...p }, children),
    IconButton: ({ label, icon, ...p }) => h("button", { type: "button", "aria-label": label, ...p }),
    Switch: ({ on, onChange, label, disabled }) => h("button", { type: "button", role: "switch", "aria-label": label, disabled, onClick: () => onChange(!on) }),
    Stepper: ({ onMinus, onPlus, label, minusOff, plusOff }) => h("span", null, h("button", { type: "button", "aria-label": `Less ${label}`, disabled: minusOff, onClick: onMinus }), h("button", { type: "button", "aria-label": `More ${label}`, disabled: plusOff, onClick: onPlus })),
    Segmented: ({ options, onChange, label }) => h("div", { "aria-label": label }, options.map(([v, t]) => h("button", { type: "button", key: v, onClick: () => onChange(v) }, t))),
    Search: () => h("input"), Menu: ({ label, items = [] }) => h("span", null, label, items.map((i) => h("button", { type: "button", key: i.key || i.text, "data-menu": label, disabled: i.disabled, onClick: i.onClick }, i.text))), Photo: () => h("span"),
    State: ({ title, text }) => h("div", null, title, text), SkeletonRows: () => h("div", { "aria-label": "Loading" }),
    Warn: ({ text }) => h("span", null, text), showToast: vi.fn(),
  };
});
vi.mock("../parts/fields", async () => {
  const h = (await import("react")).createElement;
  return { NumberField: ({ label, value, onChange, min = 0, max, disabled }) => h("span", null,
    h("input", { "aria-label": label, value: String(value), disabled, onChange: (e) => onChange(Number(e.target.value)) }),
    h("button", { type: "button", "aria-label": `Less ${label}`, disabled: disabled || value <= min, onClick: () => onChange(value - 1) }),
    h("button", { type: "button", "aria-label": `More ${label}`, disabled: disabled || (max != null && value >= max), onClick: () => onChange(value + 1) })) };
});
// The lifted strip engines (WebsiteOrdersStrip.engine.jsx), as stand-ins that record each answer.
vi.mock("../../pages/DisplayChecks/WebsiteOrdersStrip.engine.jsx", async () => {
  const { useState } = await import("react");
  return {
    useWebsiteOrdersEngine: ({ rows }) => (rows.length ? { engineReady: true, now: 0, handover: "Put it in the Central handover box", ordered: [...rows].sort((a, b) => a.createdAt - b.createdAt) } : null),
    useWebsiteOrderRowEngine: ({ row, onDone }) => { const [confirmNotFound, setConfirmNotFound] = useState(false);
      return { busy: false, error: null, confirmNotFound, setConfirmNotFound, isReturn: !!row.ret, size: null, code: String(row.orderNumber || ""), note: "", complete: (r) => S.done.push([row.key, r, onDone]) }; },
  };
});
vi.mock("./shared",async () => ({ ProductPic: () => null, useGrow: (n) => [n, null] }));
vi.mock("../access", () => ({ accessFor: () => ({ canOpen: () => true }) }));
vi.mock("../../components/online/WebOrderBadge", async () => {
  const h = (await import("react")).createElement;
  return { WebOrderCode: ({ code }) => h("b", null, code), WebWaitChip: () => null, useNowTick: () => 0 };
});
vi.mock("../hosts/P10-moves.jsx", () => ({
  useTransit: () => S.transit, useExcess: () => S.excess, useShelf: () => S.shelf, useMovementsEngine: () => S.movements, useExcessCentral: () => S.central,
  stockActorRole: (app) => (app?.isSuperAdmin ? "admin" : (app?.permRecord?.stockRole || null)), SHELF_PROPS: { loc: "central", stripOnly: true }, SHELF_TRIO: /^stock\.(restock|restock\.history|shelfchecks)$/, ShelfEngine: () => null, mayOpenShelf: () => !S.untested?.includes("shelfChecksOpen"),
}));
vi.mock("../engine", () => ({ useShop: () => null, shopNow: () => null, useRoot: () => S.app }));
// The one write switch (src/next/writes.js) is on here, as in the made-up-data build, so each call can be checked;
// S.untested lists keys that stay off. The last tests show it off: once drawn, once with the real switch.
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => (job) => !S.untested?.includes(job) }));
vi.mock("../registry", async (orig) => ({ ...(await orig()), openOldApp: vi.fn() }));
// The one-shot reads (release windows, accounts) and the copied writes, recorded instead of sent.
vi.mock("firebase/database", async (orig) => ({ ...(await orig()),
  ref: () => ({ root: true }), child: (_r, path) => ({ path }),
  get: async ({ path }) => { S.reads.push(path); return { val: () => (S.db[path] ?? null) }; },
  update: async (_r, v) => { S.updates.push(v); },
}));
vi.mock("../../components/stock/stockHoldStore", () => ({
  loadHoldConfig: vi.fn(async () => ({ enabled: true, delegates: { "u-del": true } })),
  loadHeld: vi.fn(async () => ({ hub1: { h0: { productId: "p1", productName: "Shoe", size: "8", qty: 2, shipmentId: "2026-12-23_1400", windowLabel: "14:00" } } })),
  releaseShipment: vi.fn(async () => ({ released: 1, releasedUnits: 2, skipped: 0, carriedAway: 0, staledCells: 0, failures: [] })),
  setHoldEnabled: vi.fn(async () => ({ ok: true })),
  setHoldDelegate: vi.fn(async () => ({ ok: true })),
  markLineNotArrived: vi.fn(async () => ({ ok: true })),
}));

const { InTransitScreen } = await import("./P10-moves-transit.jsx");
const { ExcessScreen } = await import("./P10-moves-excess.jsx");
const { ShipmentScreen } = await import("./P10-moves-shipment.jsx");
const { ExcessCentralScreen } = await import("./P10-moves-excess-central.jsx");
const { ShelfChecksScreen } = await import("./P10-moves.jsx");
const store = await import("../../components/stock/stockHoldStore");
const { openOldApp } = await import("../registry");
const { JUNID_EMAIL } = await import("../../config/superAdmins.js");

// A small stand-in for querySelector over the drawn tree: a tag and [attr], [attr=v], [attr^=v] parts only.
let root, box;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const textOf = (n) => (n == null || typeof n === "boolean" ? "" : typeof n === "string" || typeof n === "number" ? String(n) : (n.children || []).map(textOf).join(""));
const wrap = (i) => ({ i, get disabled() { return !!i.props.disabled; }, get dataset() { return { webRow: i.props["data-web-row"] }; },
  get textContent() { return i.children.map((c) => (typeof c === "string" ? c : wrap(c).textContent)).join(""); },
  click() { i.props.onClick?.({ preventDefault() {}, stopPropagation() {} }); } });
const matches = (i, sel) => {
  if (typeof i.type !== "string") return false;
  const tag = sel.match(/^[a-z]+/)?.[0]; if (tag && i.type !== tag) return false;
  for (const [, k, op, v] of sel.matchAll(/\[([\w-]+)(?:(\^?=)"?([^"\]]*)"?)?\]/g)) {
    const have = i.props[k]; if (have == null || have === false) return false;
    if (op === "=" && String(have) !== v) return false; if (op === "^=" && !String(have).startsWith(v)) return false;
  }
  return true;
};
const all = (sel) => (root ? root.root.findAll((i) => matches(i, sel)).map(wrap) : []);
const q = (sel) => all(sel)[0] || null;
async function show(el) { await act(async () => { root = create(el); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); box = { get textContent() { return wrap(root.root).textContent; } }; }
const tap = async (el) => { await act(async () => { el.click(); await new Promise((r) => setTimeout(r, 0)); }); };
beforeEach(() => { vi.clearAllMocks(); S.reads = []; S.updates = []; S.db = {}; S.done = []; });
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; });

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
  it("an admin closes a short record with the lifted handler's write", async () => {
    S.transit = { ...transitEngine("admin"), flash: vi.fn(), open: [{ ...transfer, status: "discrepancy", received: { p1: { 8: 1 } } }] };
    await show(<InTransitScreen />);
    await tap(q("[data-act=close-short]"));
    const w = S.updates[0];
    expect(w["transfers/t1/status"]).toBe("received"); expect(w["transfers/t1/resolvedShort"]).toBe(true);
    expect(typeof w["transfers/t1/receivedAt"]).toBe("string"); expect("transfers/t1/receivedBy" in w).toBe(true);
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
  });
  it("prints a pick list only through its own switch key", async () => {
    const route = { from: "marathon-pe", to: "central", units: 3 };
    S.app = { isSuperAdmin: true }; S.excess = { ...engine(), routes: [route] }; await show(<ExcessScreen />);
    await tap(q('[data-menu="Print Pick Lists"]')); expect(S.excess.printRoute).toHaveBeenCalledWith(route);
    await act(async () => root.unmount());
    S.untested = ["print-picklist"]; S.excess = { ...engine(), routes: [route] }; await show(<ExcessScreen />);
    const b = q('[data-menu="Print Pick Lists"]'); expect(b.disabled).toBe(true); expect(b.textContent).toContain("Not tested yet");
    b.click(); expect(S.excess.printRoute).not.toHaveBeenCalled(); S.untested = null;
  });
  it("draws the hub section only where MoveExcess does (no buffer hub, a hub recommendation)", async () => {
    S.app = { isSuperAdmin: true }; S.excess = { ...engine(), destView: "hub" }; await show(<ExcessScreen />);
    expect(box.textContent).toContain("Tee"); expect(q("[data-act=transfer]")).toBeNull();   // toHub 0: nothing to send
    await act(async () => root.unmount());
    const hubCard = { ...card, sizes: [{ ...card.sizes[0], toHub: 2 }] };
    S.excess = { ...engine(), destView: "hub", hubQtyOf: () => 2, shown: [hubCard], groups: [{ label: "T", items: [hubCard], units: 3 }] }; await show(<ExcessScreen />);
    await tap(q("[data-act=transfer]")); expect(S.excess.transferTo).toHaveBeenCalledWith(hubCard, "hub");
    await act(async () => root.unmount());
    S.excess = { ...engine(), destView: "hub", bufferHub: () => true, shown: [hubCard], groups: [{ label: "T", items: [hubCard], units: 3 }] }; await show(<ExcessScreen />);
    expect(q("[data-act=transfer]")).toBeNull();
  });
});

describe("Excess to Central", () => {
  const card = { key: "hub2|p1", loc: "hub2", pid: "p1", name: "Shoe", excessTotal: 3, sizes: [{ size: "8", excess: 2 }, { size: "9", excess: 1 }] };
  const engine = () => ({ productsById: {}, hubs: ["hub2", "hub3"], hub: "hub2", setHub: vi.fn(), hubLabel: (h) => h.toUpperCase(), DEST_KEY: "central", DEST_LABEL: "Central",
    openKey: "hub2|p1", setOpenKey: vi.fn(), edits: {}, setEdits: vi.fn(), movedKeys: new Set(), leavingKeys: new Set(), busyKey: null, undo: null,
    cards: [card], qtyFor: (c, s) => s.excess, chosenTotal: () => 3, unitTotal: 3, transfer: vi.fn(), undoNow: vi.fn(), EXIT_MS: 220, UNDO_MS: 5000 });
  it("transfers the open card through the copied transfer(), and the stepper keeps to the old clamp", async () => {
    S.central = engine(); await show(<ExcessCentralScreen />);
    expect(q("[data-act=transfer]").textContent).toContain("Transfer 3 units: HUB2 to Central");
    await tap(q("[data-act=transfer]")); expect(S.central.transfer).toHaveBeenCalledWith(card);
    await tap(q('[aria-label^="Less"]'));
    const up = S.central.setEdits.mock.calls[0][0]({});
    expect(up).toEqual({ "hub2|p1|8": 1 });
    expect(q('[aria-label^="More"]').disabled).toBe(true);   // never above the excess
  });
  it("a picked hub closes the open card, as the old picker does", async () => {
    S.central = engine(); await show(<ExcessCentralScreen />);
    const hub3 = all("button").find((b) => b.textContent === "HUB3"); await tap(hub3);
    expect(S.central.setHub).toHaveBeenCalledWith("hub3"); expect(S.central.setOpenKey).toHaveBeenCalledWith(null);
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
    expect(S.reads).toEqual(expect.arrayContaining(["config/refillEngine/releaseWindows", "users"]));
  });
  it("a line marked not arrived is carried to the next window first, then the rest releases", async () => {
    S.app = { authUser: { email: JUNID_EMAIL, uid: "u-owner" }, stockRole: "admin" };
    await show(<ShipmentScreen />);
    await tap(q("[data-act=lines]")); await tap(q("[data-act=not-arrived]"));
    expect(q("[data-act=release]").disabled).toBe(true);   // nothing left to release, as today
    await tap(q("[data-act=not-arrived]"));                 // "It Is Here"
    expect(q("[data-act=release]").disabled).toBe(false);
  });
  it("the owner names a delegate with the old call", async () => {
    S.db = { users: { "u-a": { username: "staff-a" } } };
    S.app = { authUser: { email: JUNID_EMAIL, uid: "u-owner" }, stockRole: "admin" };
    await show(<ShipmentScreen />);
    await tap(q("[data-act=delegate]")); expect(store.setHoldDelegate).toHaveBeenCalledWith("u-a", "staff-a");
  });
  it("a named delegate may release; a stranger may not", async () => {
    S.app = { authUser: { email: "x@example.invalid", uid: "u-del" }, stockRole: "warehouse" }; await show(<ShipmentScreen />);
    expect(q("[data-act=release]")).not.toBeNull(); expect(q('[aria-label="Holding"]')).toBeNull();
    await tap(q("[data-act=release]")); expect(store.releaseShipment.mock.calls[0][0].actorRole).toBe("warehouse");
    await act(async () => root.unmount());
    S.app = { authUser: { email: "y@example.invalid", uid: "u-other" }, stockRole: "admin" }; await show(<ShipmentScreen />);
    expect(q("[data-act=release]")).toBeNull(); expect(box.textContent).toContain("Owner Only");
  });
});

describe("Shelf Checks", () => {
  it("lists Central's website orders in the lifted engine's order, and answers through the lifted row engine", async () => {
    const load = vi.fn(async () => {});
    S.shelf = { engineReady: true, load, webRows: [{ key: "b", orderNumber: 1769, productName: "Later", createdAt: 200 }, { key: "a", orderNumber: 1768, productName: "Earlier", createdAt: 100 }] };
    await show(<ShelfChecksScreen />);
    expect(all("[data-web-row]").map((e) => e.dataset.webRow)).toEqual(["a", "b"]);
    await tap(q("[data-act=found]")); expect(S.done).toEqual([["a", "handed", load]]);
    await tap(q("[data-act=not-found]")); expect(S.done).toHaveLength(1);   // the first tap only asks
    await tap(q("[data-act=not-found]")); expect(S.done[1].slice(0, 2)).toEqual(["a", "not_found"]);
    expect(openOldApp).not.toHaveBeenCalled();
  });
  it("keeps the answers off while their keys have not passed", async () => {
    S.untested = ["shelf-found", "shelf-notfound", "shelf-putback"];
    S.shelf = { engineReady: true, load: vi.fn(), webRows: [{ key: "a", productName: "Earlier", createdAt: 100 }, { key: "r", ret: true, productName: "Back", createdAt: 300 }] };
    await show(<ShelfChecksScreen />);
    for (const a of ["found", "not-found", "put-back"]) { const b = q(`[data-act=${a}]`); expect(b.disabled).toBe(true); b.click(); }
    expect(S.done).toEqual([]); expect(box.textContent).toContain("Not tested yet"); S.untested = null;
  });
  it("is loading, not empty, until the first list arrives", async () => {
    S.shelf = { engineReady: false }; await show(<ShelfChecksScreen />);
    expect(q('[aria-label="Loading"]')).not.toBeNull(); expect(box.textContent).not.toContain("Nothing Waiting");
  });
});

describe("Not tested yet", () => {
  it("an untested writing button is switched off and says so", async () => {
    S.untested = ["receive", "switch"]; S.transit = transitEngine("admin"); await show(<InTransitScreen />);
    expect(q("[data-act=receive]").disabled).toBe(true); expect(q(`[role=switch][aria-label="Transit Lanes"]`).disabled).toBe(true);
    expect(box.textContent).toContain("Not tested yet"); S.untested = null;
  });
  it("the real switch keeps every P10 key off outside the made-up-data build", async () => {
    const real = await vi.importActual("../writes");
    const may = real.writeSwitch({});
    for (const k of ["receive", "finalize", "switch", "move-excess", "excess-central-send", "excess-central-undo", "shipment-release", "not-arrived", "delegate", "holding", "print-picklist", "shelf-list", "close-short", "shelf-found", "shelf-notfound", "shelf-putback"]) expect(may(k)).toBe(false);
  });
});

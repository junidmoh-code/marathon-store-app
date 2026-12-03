// ─── WHO MAY READ A SHOP'S COPY OF /orders, AND WHO MUST STILL READ LIVE ─────
//
// scopedOrdersLeg.test.js proves the engine holds a shop-bound tablet's own
// orders and keeps them current for the price of the rows that change. This
// file is the other half: the gate between that copy and the screens.
//
//   · the tablet's own shop-scoped reader gets the copy, and opens NO live
//     query (the 4.85 MB one, re-sent on every wake — the whole point);
//   · a reader of the whole node, of another shop, or on a device that holds
//     nothing, is NOT handed the copy and reads live exactly as before;
//   · the runtime, started for a shop-bound account, publishes the copy as
//     `orders@<shop>` and never as `orders`.
//
// Like servingSkipsTheSubscription.test.jsx, the first group counts what the
// hook is handed rather than what it renders.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const h = vi.hoisted(() => ({ authUser: { uid: "uid-test", isAnonymous: false } }));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (auth, cb) => { cb(h.authUser); return () => {}; },
}));
vi.mock("../../firebase", () => ({ database: {}, auth: {}, storage: {} }));
vi.mock("../../update/updateChecker", () => ({
  setForcedUpdateMode: () => {}, setUpdateBusy: () => {},
}));

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

let testDb = null;
vi.mock("../mirrorDbHandle", async (orig) => {
  const real = await orig();
  return { ...real, getMirrorDbHandle: () => Promise.resolve(testDb) };
});

import { freshMirrorDb } from "./helpers";
import { createFakeRtdb } from "./fakeAdapter";
import { createSyncEngine } from "../sync";
import { startOfflineMirror } from "../bootstrap";
import { createScopedAdapter, servingName } from "../legScope";
import { useMirroredPath } from "../useMirroredPath";
import { setMirrorSwitchValue, _resetMirrorSwitchForTests } from "../killSwitch";
import { setServingLegs, isLegServing, _resetServingForTests } from "../serving";
import { _resetMirrorSignalForTests } from "../mirrorSignal";
import { _resetMirrorDbHandleForTests } from "../mirrorDbHandle";
import { MIRROR_LEGS } from "../nodes";

const T0 = 1_796_000_000_000;
const SHOP = "marathon-pe";
const ORDERS = {
  "001": { id: "001", destShop: SHOP, status: "placed" },
  "002": { id: "002", destShop: "concrete", status: "placed" },
  AAB: { id: "AAB", destShop: SHOP, status: "ready" },
  ZZQ: { id: "ZZQ", destShop: "concrete", status: "ready" },
};
const SHOP_ROWS = { "001": ORDERS["001"], AAB: ORDERS.AAB };

function world({ bound = SHOP, destShop = SHOP } = {}) {
  return createFakeRtdb({
    locations: { hub1: { id: "hub1" } },
    users: { "uid-test": { name: "Test", ...(destShop ? { destShop } : {}) } },
    products: { p1: { id: "p1", name: "Nike Air", price: 1200 } },
    stock: { hub1: { p1: { 9: { qty: 3 } } } },
    orders: ORDERS,
    customers: { c1: { name: "Test Customer" } },
    refill_requests: { r1: { status: "open" } },
  }, { ordersBoundTo: bound });
}

// A shop-bound tablet with its download finished.
async function seedShopTablet() {
  testDb = await freshMirrorDb();
  const w = world();
  const scopeValueFor = (leg) => (leg === "orders" ? SHOP : null);
  const e = createSyncEngine({
    db: testDb, adapter: createScopedAdapter(w.adapter, scopeValueFor),
    now: () => T0, buildVersion: "b", scopeValueFor,
  });
  await e.applyLegScopes();
  await e.runSetup();
  setServingLegs(MIRROR_LEGS.map((l) => (l.name === "orders" ? servingName("orders", SHOP) : l.name)));
}

function Probe({ hook }) {
  return React.createElement("div", null, JSON.stringify(hook() ?? null));
}
async function renderHook(hook) {
  let tree;
  await act(async () => { tree = TestRenderer.create(React.createElement(Probe, { hook })); });
  const first = JSON.parse(tree.toJSON().children[0]);
  let last = first;
  for (let i = 0; i < 20; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    last = JSON.parse(tree.toJSON().children[0]);
    if (last && (last.settled || last.verdict === "fallback")) break;
  }
  tree.unmount();
  return { first, last };
}

beforeEach(() => {
  store.clear();
  h.authUser = { uid: "uid-test", isAnonymous: false };
  _resetServingForTests();
  _resetMirrorSignalForTests();
  _resetMirrorDbHandleForTests();
  _resetMirrorSwitchForTests();
  setMirrorSwitchValue(true);
});
afterEach(() => {
  _resetMirrorSwitchForTests();
  _resetServingForTests();
});

describe("the gate, on a shop-bound tablet that holds its shop's orders", () => {
  it("the reader scoped to THAT shop is served the copy — the rows its live query would return", async () => {
    await seedShopTablet();
    const { first, last } = await renderHook(() => useMirroredPath("orders", true, { scope: SHOP }));
    // Decided on the first render: never "fallback", so no live query opens.
    expect(first.verdict).not.toBe("fallback");
    expect(last.verdict).toBe("mirror");
    expect(last.value).toEqual(SHOP_ROWS);
  });

  it("a reader of the WHOLE node is not handed a part of it: it falls back, on the first render", async () => {
    await seedShopTablet();
    const { first, last } = await renderHook(() => useMirroredPath("orders", true));
    expect(first.verdict).toBe("fallback");
    expect(last.verdict).toBe("fallback");
  });

  it("a reader scoped to ANOTHER shop is not handed this shop's rows", async () => {
    await seedShopTablet();
    const { first } = await renderHook(() => useMirroredPath("orders", true, { scope: "concrete" }));
    expect(first.verdict).toBe("fallback");
  });

  it("when the copy goes unhealthy mid-session the scoped reader falls back to live", async () => {
    await seedShopTablet();
    // What refreshServing does when the leg's verdict stops being "yes".
    setServingLegs(MIRROR_LEGS.filter((l) => l.name !== "orders").map((l) => l.name));
    const { first } = await renderHook(() => useMirroredPath("orders", true, { scope: SHOP }));
    expect(first.verdict).toBe("fallback");
  });
});

describe("the gate, on devices that are not shop-bound", () => {
  it("a device with NO mirror still works: the scoped reader falls back and reads live", async () => {
    testDb = await freshMirrorDb();
    const { first } = await renderHook(() => useMirroredPath("orders", true, { scope: SHOP }));
    expect(first.verdict).toBe("fallback");
  });

  it("a device holding the WHOLE node serves a scoped reader from it, as before", async () => {
    testDb = await freshMirrorDb();
    const w = world({ bound: null, destShop: null });
    await createSyncEngine({ db: testDb, adapter: w.adapter, now: () => T0, buildVersion: "b" }).runSetup();
    setServingLegs(MIRROR_LEGS.map((l) => l.name));
    const { first, last } = await renderHook(() => useMirroredPath("orders", true, { scope: SHOP }));
    expect(first.verdict).not.toBe("fallback");
    // The whole node: the caller filters by shop itself (App.jsx useOrders).
    expect(Object.keys(last.value).sort()).toEqual(Object.keys(ORDERS).sort());
  });
});

// ── THE RUNTIME ─────────────────────────────────────────────────────────────
async function startOn(w, db) {
  const rt = await startOfflineMirror({
    auth: { currentUser: h.authUser },
    storage: null,
    buildVersion: "test",
    now: () => T0,
    setTimeoutFn: () => 0,
    clearTimeoutFn: () => {},
    openDb: async () => db,
    makeAdapter: () => w.adapter,
  });
  return rt;
}

describe("the runtime, started for a signed-in account", () => {
  it("SHOP-BOUND: downloads the shop's orders through its own query and serves them as orders@<shop>, never as orders", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const rt = await startOn(w, db);
    await rt.consentAndDownload();
    await rt.downloadInBackground();

    expect((await db.getAllKeys("orders")).map(String).sort()).toEqual(Object.keys(SHOP_ROWS).sort());
    expect(isLegServing(servingName("orders", SHOP))).toBe(true);
    expect(isLegServing("orders")).toBe(false);
    expect(isLegServing("products")).toBe(true);
    // Its scope came from ONE small read of the account's own record…
    expect(w.calls.readPath.filter((p) => p === "users/uid-test/destShop").length).toBe(1);
    // …and /orders was never asked for unscoped (each such read is refused).
    expect(w.calls.readKeyPage.filter((c) => c.path === "orders")).toEqual([]);
    expect(w.calls.readPath.filter((p) => p === "orders" || p.startsWith("orders/"))).toEqual([]);
    expect((await rt.setupState()).done).toBe(true);
    rt.stop();
  });

  it("NOT SHOP-BOUND: the whole node, served as orders, with no scoped read at all", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null, destShop: null });
    const rt = await startOn(w, db);
    await rt.consentAndDownload();
    await rt.downloadInBackground();

    expect((await db.getAllKeys("orders")).length).toBe(4);
    expect(isLegServing("orders")).toBe(true);
    expect(isLegServing(servingName("orders", SHOP))).toBe(false);
    expect(w.calls.readScopedKeyPage).toEqual([]);
    expect(w.calls.readScopedRow).toEqual([]);
    rt.stop();
  });

  it("a scope that could not be asked stops the download rather than guessing — nothing is refused, nothing is dropped", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const real = w.adapter.readPath;
    let fail = true;
    w.adapter.readPath = async (path, opts) => {
      if (fail && path === "users/uid-test/destShop") throw new Error("timeout");
      return real(path, opts);
    };
    const rt = await startOn(w, db);
    await expect(rt.ensureAccess()).rejects.toThrow("timeout");
    expect(w.calls.readKeyPage.filter((c) => c.path === "orders")).toEqual([]);
    expect(w.calls.readScopedKeyPage).toEqual([]);
    fail = false;
    await rt.ensureAccess();
    await rt.consentAndDownload();
    await rt.downloadInBackground();
    expect(isLegServing(servingName("orders", SHOP))).toBe(true);
    rt.stop();
  });
});

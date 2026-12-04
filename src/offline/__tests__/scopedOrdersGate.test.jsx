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
import { setServingLegs, isLegServing, oneNamePerLeg, _resetServingForTests } from "../serving";
import { scopedCopyServes, childQueryKey } from "../../utils/sharedLiveRead";
import { ACCESS_UID_KEY } from "../bootstrap";
import { getLegHealth } from "../health";
import { SETUP_META_PREFIX } from "../sync";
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

describe("what a refused scoped read looks like from outside", () => {
  it("the device's own /mirror_devices record names it in `guard` — an existing field, nothing new to validate", async () => {
    const db = await freshMirrorDb();
    // The account is bound to SHOP, and the rule no longer answers SHOP's query.
    const w = world({ bound: "some-other-shop" });
    const rt = await startOn(w, db);
    await rt.consentAndDownload();
    await rt.downloadInBackground().catch(() => {});
    await rt.reportHealth();

    const written = w.calls.writePath.filter((c) => c.path.startsWith("mirror_devices/")).pop();
    expect(written).toBeTruthy();
    expect(written.value.guard).toMatchObject({ leg: "orders", reason: "scoped-read-refused" });
    // Not served under either name: the screen is on its live query again.
    expect(isLegServing("orders")).toBe(false);
    expect(isLegServing(servingName("orders", SHOP))).toBe(false);
    rt.stop();
  });

  it("an account that is simply not allowed the whole node (no scope known) trips no guard, as before", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: SHOP, destShop: null });       // refused whole, and no destShop to scope by
    const rt = await startOn(w, db);
    await rt.consentAndDownload();
    await rt.downloadInBackground().catch(() => {});
    await rt.reportHealth();
    const written = w.calls.writePath.filter((c) => c.path.startsWith("mirror_devices/")).pop();
    expect(written.value.guard).toBe(null);
    rt.stop();
  });
});

describe("signing out while the scope is being asked", () => {
  it("does not go on to ask what 'this account' may read, and so never marks the held copy not-permitted", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const auth = { currentUser: h.authUser };
    const start = () => startOfflineMirror({
      auth, storage: null, buildVersion: "test", now: () => T0,
      setTimeoutFn: () => 0, clearTimeoutFn: () => {},
      openDb: async () => db, makeAdapter: () => w.adapter,
    });
    const rt1 = await start();
    await rt1.consentAndDownload();
    await rt1.downloadInBackground();
    rt1.stop();
    expect((await getLegHealth(db, "orders")).ok).toBe(true);

    // A new session whose access has not been checked yet; the user signs out
    // while the scope read is in the air, after which every read is refused.
    store.delete(ACCESS_UID_KEY);
    const real = w.adapter.readPath;
    w.adapter.readPath = async (path, opts) => {
      const v = await real(path, opts);
      if (path === "users/uid-test/destShop") { auth.currentUser = null; w.rules.ordersBoundTo = "nobody"; }
      return v;
    };
    const rt2 = await start();
    auth.currentUser = h.authUser;       // startOfflineMirror's own listener saw the user; restore for the call
    await rt2.ensureAccess();
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).notPermitted).toBeUndefined();
    expect((await getLegHealth(db, "orders")).ok).toBe(true);
    rt2.stop();
  });
});

describe("the live shop query is let go at once when the shop's copy takes it over", () => {
  const key = childQueryKey("orders", "destShop", SHOP);

  it("yes for exactly the query the copy answers", () => {
    setServingLegs([servingName("orders", SHOP)]);
    expect(scopedCopyServes(key)).toBe(true);
  });

  it("no for another shop's query, another field, a key-range query, or the whole node", () => {
    setServingLegs([servingName("orders", SHOP)]);
    expect(scopedCopyServes(childQueryKey("orders", "destShop", "concrete"))).toBe(false);
    expect(scopedCopyServes(childQueryKey("orders", "hub", SHOP))).toBe(false);
    expect(scopedCopyServes("orders?orderByKey&startAt=a&endAt=b")).toBe(false);
    expect(scopedCopyServes("orders")).toBe(false);
    expect(scopedCopyServes(childQueryKey("customers", "destShop", SHOP))).toBe(false);
  });

  it("no when nothing, or only the whole node, is served — that case is mirrorServes' own", () => {
    expect(scopedCopyServes(key)).toBe(false);
    setServingLegs(["orders"]);
    expect(scopedCopyServes(key)).toBe(false);
  });

  it("a shop id with characters a key must escape still matches", () => {
    setServingLegs([servingName("orders", "shop & co/1")]);
    expect(scopedCopyServes(childQueryKey("orders", "destShop", "shop & co/1"))).toBe(true);
  });
});

describe("one copy per leg, under one name", () => {
  it("a leg named twice is served under NO name, so every reader of it reads live", () => {
    expect(oneNamePerLeg(["products", "orders", "orders@marathon-pe"])).toEqual(["products"]);
    expect(oneNamePerLeg(["orders@marathon-pe", "orders@concrete", "stock"])).toEqual(["stock"]);
    expect(oneNamePerLeg(["orders@marathon-pe", "products"])).toEqual(["orders@marathon-pe", "products"]);
    setServingLegs(["orders", "orders@marathon-pe", "products"]);
    expect(isLegServing("orders")).toBe(false);
    expect(isLegServing("orders@marathon-pe")).toBe(false);
    expect(isLegServing("products")).toBe(true);
  });
});

describe("round five: the runtime's smaller things", () => {
  it("scopedRefused names the tablet even when ANOTHER guard ranks first (a separate field, for the fleet count)", async () => {
    const { deviceRecord } = await import("../deviceHealth");
    const legs = [
      { name: "products", ok: false, reason: "gave-up", rows: 3, at: 1 },
      { name: "orders", ok: false, reason: "scoped-read-refused", rows: 0, at: 2 },
      { name: "customers", ok: true, reason: null, rows: 1, at: 3 },
    ];
    const rec = deviceRecord({ deviceId: "d1", label: "x", uid: "uid-test", legs, now: () => 5 });
    expect(rec.guard).toMatchObject({ leg: "products", reason: "gave-up" });
    expect(rec.scopedRefused).toEqual(["orders"]);
    expect(deviceRecord({ deviceId: "d1", label: "x", uid: "u", legs: [], now: () => 5 }).scopedRefused).toEqual([]);
  });

  it("a pass is skipped when the account goes while the scope is being asked", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const auth = { currentUser: h.authUser };
    const { CONSENT_META } = await import("../bootstrap");
    await db.setMeta(CONSENT_META, { at: T0, buildVersion: "test" });    // consented, scope not yet asked
    const rt = await startOfflineMirror({
      auth, storage: null, buildVersion: "test", now: () => T0,
      setTimeoutFn: () => 0, clearTimeoutFn: () => {},
      openDb: async () => db, makeAdapter: () => w.adapter,
    });
    store.delete(ACCESS_UID_KEY);
    const real = w.adapter.readPath;
    w.adapter.readPath = async (path, opts) => {
      const v = await real(path, opts);
      if (path === "users/uid-test/destShop") auth.currentUser = null;
      return v;
    };
    const before = w.calls.readKeyPage.length + w.calls.readScopedKeyPage.length;
    auth.currentUser = h.authUser;
    await rt.tickOnce();
    expect(w.calls.readKeyPage.length + w.calls.readScopedKeyPage.length).toBe(before);
    rt.stop();
  });

  it("a successful re-walk wakes the readers of its leg, even when no row was added or removed", async () => {
    const { legVersion } = await import("../mirrorSignal");
    const db = await freshMirrorDb();
    const w = world();
    let t = T0;
    const rt = await startOfflineMirror({
      auth: { currentUser: h.authUser }, storage: null, buildVersion: "test", now: () => t,
      setTimeoutFn: () => 0, clearTimeoutFn: () => {},
      openDb: async () => db, makeAdapter: () => w.adapter,
    });
    await rt.consentAndDownload();
    await rt.downloadInBackground();
    await rt.runOnePass();
    const before = legVersion("orders");
    w.write("orders/001", { id: "001", destShop: SHOP, status: "ready" });   // a value-only change the feed never carried
    t += 40 * 3600_000;
    await rt.runOnePass();
    expect(legVersion("orders")).toBeGreaterThan(before);
    rt.stop();
  });

  it("a feed page skipped because the account changed is NOT a successful feed run for the freshness pill", async () => {
    const { mirrorFeedOkAt } = await import("../resumeFreshness");
    const { CHANGES_ROOT } = await import("../changeFeed");
    const { pushKeyForMs } = await import("./fakeAdapter");
    const db = await freshMirrorDb();
    const w = world();
    const auth = { currentUser: h.authUser };
    let t = T0;
    const rt = await startOfflineMirror({
      auth, storage: null, buildVersion: "test", now: () => t,
      setTimeoutFn: () => 0, clearTimeoutFn: () => {},
      openDb: async () => db, makeAdapter: () => w.adapter,
    });
    await rt.consentAndDownload();
    await rt.downloadInBackground();
    await rt.runOnePass();
    const okAt = mirrorFeedOkAt();
    expect(okAt).toBe(t);
    t += 60_000;
    w.write("orders/001", { id: "001", destShop: SHOP, status: "ready" });
    w.write(`${CHANGES_ROOT}/${pushKeyForMs(t, "000000000001")}`, { n: "orders", k: "001" });
    const real = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async (...a) => { const v = await real(...a); auth.currentUser = null; return v; };
    await rt.runOnePass();
    expect(mirrorFeedOkAt()).toBe(okAt);                      // not moved to the skipped run
    rt.stop();
  });

  it("a change of served name (orders@shopA → orders@shopB, no identity change) sends a held answer back to UNSETTLED", async () => {
    const { openMirroredPath, PENDING } = await import("../mirroredPathStores");
    const { MIRROR_LEGS: LEGS } = await import("../nodes");
    await seedShopTablet();
    const others = LEGS.map((l) => l.name).filter((n) => n !== "orders");
    const answers = [];
    const close = openMirroredPath("orders", (a) => answers.push(a));
    for (let i = 0; i < 50 && !answers.some((a) => a.settled); i += 1) await new Promise((r) => setTimeout(r, 5));
    expect(answers.at(-1)).toMatchObject({ settled: true, verdict: "mirror" });

    const before = answers.length;
    setServingLegs([...others, servingName("orders", "concrete")]);
    expect(answers.length).toBeGreaterThan(before);
    expect(answers[before]).toBe(PENDING);                    // the old shop's snapshot is dropped AT ONCE
    for (let i = 0; i < 50 && !answers.at(-1).settled; i += 1) await new Promise((r) => setTimeout(r, 5));
    expect(answers.at(-1)).toMatchObject({ settled: true });  // …and re-read under the new name

    // Turning the serving off and on is not a rename: nothing is dropped.
    const n = answers.length;
    setServingLegs(others);
    expect(answers.slice(n).some((a) => a === PENDING)).toBe(false);
    close();
  });

  it("a second ensureAccess joins a scope resolution that is still applying — it does not trust the cached uid", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const rt = await startOn(w, db);
    let release;
    const gate = new Promise((r) => { release = r; });
    const realReplace = db.replaceAll.bind(db);
    db.replaceAll = async (...a) => { await gate; return realReplace(...a); };   // applyLegScopes stalls here
    let firstDone = false; let secondDone = false;
    const first = rt.ensureAccess().then(() => { firstDone = true; });
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setTimeout(r, 5));   // scope.uid is set by now
    const second = rt.ensureAccess().then(() => { secondDone = true; });
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setTimeout(r, 5));
    expect(firstDone).toBe(false);
    expect(secondDone).toBe(false);                          // not "done" on the strength of the cached uid
    release();
    await Promise.all([first, second]);
    expect(await db.getMeta("legScope.orders")).toMatchObject({ value: SHOP });
    rt.stop();
  });
});

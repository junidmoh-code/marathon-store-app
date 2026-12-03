// ─── A SHOP-BOUND TABLET HOLDS ITS OWN SHOP'S ORDERS, AND READS ONLY CHANGES ──
//
// THE BILL THIS IS ABOUT (cost watch, 2 Dec 2026). A shop-bound account is
// refused /orders whole, so the orders leg was "not permitted" on every
// Marathon PE, Pine and Concrete tablet, and each held its shop's whole order
// book as a live query — 4.85 MB for marathon-pe — which the database re-sends
// IN FULL on every reconnect after one order changes. One tablet did that 93
// times in the day (335 MB); sixteen of them, ~870 MB.
//
// What these tests pin, one per way it could come back:
//   · the leg is DOWNLOADED through the shop's own permitted query, in pages;
//   · after that a change costs ONE ROW, and a wake costs nothing — the walk
//     is never started again without a cause;
//   · the copy never holds, and is never served as, anything but that shop;
//   · an account that can read the whole node behaves exactly as before.
//
// The fake stands in for the live rule (fakeAdapter `ordersBoundTo`); the real
// query shapes are pinned separately in adapterQueryShapes.test.js, and were
// tried against the live rules as two shop-bound accounts on 3 Dec 2026.
import { describe, test, expect } from "vitest";
import { freshMirrorDb } from "./helpers";
import { createFakeRtdb, pushKeyForMs } from "./fakeAdapter";
import { createSyncEngine, SETUP_META_PREFIX, LEG_SCOPE_META_PREFIX } from "../sync";
import { LEG_BY_NAME, MIRROR_LEGS } from "../nodes";
import { getLegHealth, legVerdict } from "../health";
import { COUNTS_ROOT, CHANGES_ROOT } from "../changeFeed";
import { createDownloadLedger } from "../downloadLedger";
import { createScopedAdapter, servingName, scopeTag } from "../legScope";

const START = Date.UTC(2026, 11, 2, 6, 0);
const SHOP = "marathon-pe";

function clock(start) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
}
function sharedStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
}

// 12 orders: 7 for the shop, 5 for others, with the two key families the live
// node really has (numeric ids and three-letter ids) interleaved.
function orderBook() {
  const o = {};
  const ids = ["001", "002", "003", "004", "005", "006", "007", "AAB", "KQZ", "R17", "ZZF", "ZZQ"];
  ids.forEach((id, i) => {
    o[id] = { id, destShop: i % 5 === 0 || i % 5 === 3 ? "concrete" : SHOP, status: "placed", n: i };
  });
  return o;
}
const shopIds = (tree, shop = SHOP) => Object.keys(tree.orders ?? {}).filter((k) => tree.orders[k].destShop === shop);

function world({ bound = SHOP, orders = orderBook() } = {}) {
  return createFakeRtdb({
    locations: { hub1: { id: "hub1" }, [SHOP]: { id: SHOP } },
    users: { "uid-test": { name: "Test", destShop: SHOP } },
    products: { p1: { id: "p1", name: "Nike Air", price: 1200 } },
    stock: { hub1: { p1: { 9: { qty: 3 } } } },
    orders,
    customers: { c1: { name: "Test Customer" } },
    refill_requests: { r1: { status: "open" } },
  }, { ordersBoundTo: bound });
}

// The engine as bootstrap builds it for one signed-in account: the adapter
// wrapped for that account's scope, and the engine told the same scope.
function engineFor(db, w, c, scopeValue, opts = {}) {
  const scopeValueFor = (leg) => (leg === "orders" ? scopeValue : null);
  return createSyncEngine({
    db, adapter: createScopedAdapter(w.adapter, scopeValueFor), now: c.now, buildVersion: "b1",
    downloadLedger: createDownloadLedger({ now: c.now, storage: sharedStorage() }),
    scopeValueFor,
    ...opts,
  });
}

let seq = 0;
function change(w, key, value, at) {
  w.write(`orders/${key}`, value);
  seq += 1;
  w.write(`${CHANGES_ROOT}/${pushKeyForMs(at, String(seq).padStart(12, "0"))}`, { n: "orders", k: key });
}

const ORDERS = LEG_BY_NAME.orders;
const heldIds = async (db) => (await db.getAllKeys(ORDERS.store)).map(String).sort();
const scopedWalkStarts = (w) => w.calls.readScopedKeyPage.filter((c) => c.path === "orders" && c.after === null && c.limit > 1).length;

describe("what was wrong: the leg was refused and never held", () => {
  test("WITHOUT a scope, a shop-bound account's orders leg is refused — the old behaviour, still what an unknown scope gets", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const e = engineFor(db, w, c, null);
    await e.runSetup().catch(() => {});
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`))?.notPermitted).toBe(true);
    expect(await heldIds(db)).toEqual([]);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
  });
});

describe("the download goes through the shop's own query", () => {
  test("it lands exactly the shop's rows, in pages, and never asks for the whole node", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();

    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect(await legVerdict(db, "orders")).toBe("yes");
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).scope).toBe(scopeTag("destShop", SHOP));
    expect(await e.heldScopeValue("orders")).toBe(SHOP);
    // Not one unscoped read of /orders — each would have been refused, and
    // the first refusal is what used to switch the leg off.
    expect(w.calls.readKeyPage.filter((x) => x.path === "orders")).toEqual([]);
    expect(w.calls.readPath.filter((p) => p === "orders" || p.startsWith("orders/"))).toEqual([]);
    expect(w.calls.readScopedKeyPage.every((x) => x.field === "destShop" && x.value === SHOP)).toBe(true);
  });

  test("a walk longer than one page carries on from the last key, and is whole", async () => {
    const orders = {};
    for (let i = 1; i <= 1203; i += 1) {
      const id = String(i).padStart(4, "0");
      orders[id] = { id, destShop: i % 3 === 0 ? "concrete" : SHOP };
    }
    const db = await freshMirrorDb();
    const w = world({ orders });
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    expect((await heldIds(db)).length).toBe(802);
    const pages = w.calls.readScopedKeyPage.filter((x) => x.limit === ORDERS.pageSize);
    expect(pages.length).toBe(2);
    expect(pages[0].after).toBe(null);
    expect(pages[1].after).not.toBe(null);
  });
});

describe("steady state: a change costs one row, a wake costs nothing", () => {
  async function setUp() {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    return { db, w, c, e };
  }

  test("an order of THIS shop that changes is read as one scoped row and applied", async () => {
    const { db, w, c, e } = await setUp();
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    const before = w.calls.readScopedRow.length;
    const report = await e.runPass();
    expect(report.errors).toEqual([]);
    expect(w.calls.readScopedRow.slice(before)).toEqual([{ path: "orders", field: "destShop", value: SHOP, key: "002" }]);
    expect((await db.get(ORDERS.store, "002")).status).toBe("ready");
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("a new order for the shop arrives; another shop's change is not held and is NOT a refusal", async () => {
    const { db, w, c, e } = await setUp();
    c.advance(60_000);
    change(w, "ZZV", { id: "ZZV", destShop: SHOP, status: "placed" }, c.now());
    change(w, "001", { id: "001", destShop: "concrete", status: "ready" }, c.now() + 1);
    const report = await e.runPass();
    expect(report.errors).toEqual([]);
    expect(await heldIds(db)).toEqual([...shopIds(w.tree)].sort());
    expect(await db.get(ORDERS.store, "001")).toBeUndefined();
    // The leg is still this account's, still served.
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).notPermitted).toBeUndefined();
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("an order deleted, or moved to another shop, leaves the copy", async () => {
    const { db, w, c, e } = await setUp();
    c.advance(60_000);
    change(w, "002", null, c.now());
    change(w, "003", { id: "003", destShop: "concrete" }, c.now() + 1);
    await e.runPass();
    const held = await heldIds(db);
    expect(held).not.toContain("002");
    expect(held).not.toContain("003");
    expect(held).toEqual(shopIds(w.tree).sort());
  });

  test("THE RE-ARMED DOWNLOAD: twenty wakes and a day of passes never start the walk again", async () => {
    const made = await setUp();
    const { db, w, c } = made;
    let { e } = made;
    expect(scopedWalkStarts(w)).toBe(1);
    // A census of the WHOLE node, which a shop's part will never match.
    w.write(COUNTS_ROOT, Object.fromEntries(MIRROR_LEGS.map((l) => [l.name, { rows: 5175, at: c.now() }])));
    for (let i = 0; i < 20; i += 1) {
      c.advance(72 * 60_000);
      change(w, "004", { id: "004", destShop: SHOP, n: i }, c.now());
      // A fresh engine every other time: a reload, or a tab the tablet dropped.
      if (i % 2 === 1) {
        e = engineFor(db, w, c, SHOP);
        await e.applyLegScopes();
        await e.clearNotPermitted();
      }
      const report = await e.runPass();
      expect(report.errors).toEqual([]);
      await e.checkCensus({ force: true, feedCaughtUp: true });
    }
    expect(scopedWalkStarts(w)).toBe(1);
    expect(w.calls.readKeyPage.filter((x) => x.path === "orders")).toEqual([]);
    expect(w.calls.shallowKeys.filter((p) => p === "orders")).toEqual([]);
  }, 60_000);

  test("the census (a count of the whole node) does not call a shop's part a drift", async () => {
    const { db, w, c, e } = await setUp();
    w.write(COUNTS_ROOT, Object.fromEntries(MIRROR_LEGS.map((l) => [l.name, { rows: 5175, at: c.now() }])));
    c.advance(60_000);
    const res = await e.checkCensus({ force: true, feedCaughtUp: true });
    expect((res.drifted ?? []).map((d) => d.leg ?? d)).not.toContain("orders");
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeTruthy();
    expect((await getLegHealth(db, "orders")).ok).toBe(true);
  });

  test("a reload does not download it again", async () => {
    const { db, w, c } = await setUp();
    c.advance(5 * 60_000);
    const e2 = engineFor(db, w, c, SHOP);
    expect(await e2.applyLegScopes()).toEqual([]);
    await e2.clearNotPermitted();
    const res = await e2.runSetup();
    expect(res.alreadyDone).toBe(true);
    await e2.runPass();
    expect(scopedWalkStarts(w)).toBe(1);
  });
});

describe("a copy is only ever what its account may read", () => {
  test("a shop login after an admin's: the whole copy is emptied and the shop's part downloaded", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null });
    const c = clock(START);
    const admin = engineFor(db, w, c, null);
    await admin.runSetup();
    expect((await heldIds(db)).length).toBe(12);
    expect(await admin.heldScopeValue("orders")).toBe(null);

    // The shop account signs in on the same tablet.
    w.rules.ordersBoundTo = SHOP;
    c.advance(60_000);
    const shop = engineFor(db, w, c, SHOP);
    expect(await shop.applyLegScopes()).toEqual(["orders"]);
    // At once, before any download: nothing of the other account's is held or vouched for.
    expect(await heldIds(db)).toEqual([]);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
    expect(await shop.heldScopeValue("orders")).toBe(SHOP);
    await shop.runPass();          // the repair step downloads the one missing leg
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("an admin login after a shop's: the part is not passed off as the whole", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const shop = engineFor(db, w, c, SHOP);
    await shop.applyLegScopes();
    await shop.runSetup();

    w.rules.ordersBoundTo = null;
    c.advance(60_000);
    const admin = engineFor(db, w, c, null);
    expect(await admin.applyLegScopes()).toEqual(["orders"]);
    expect(await admin.heldScopeValue("orders")).toBe(null);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
    await admin.runPass();
    expect((await heldIds(db)).length).toBe(12);
  });

  test("one shop after another: the first shop's rows are gone before the second's arrive", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const a = engineFor(db, w, c, SHOP);
    await a.applyLegScopes();
    await a.runSetup();
    w.rules.ordersBoundTo = "concrete";
    const b = engineFor(db, w, c, "concrete");
    await b.applyLegScopes();
    expect(await heldIds(db)).toEqual([]);
    await b.runPass();
    expect(await heldIds(db)).toEqual(shopIds(w.tree, "concrete").sort());
    expect(await b.heldScopeValue("orders")).toBe("concrete");
  });

  test("the name it is served under is the shop's, never the node's", () => {
    expect(servingName("orders", SHOP)).toBe("orders@marathon-pe");
    expect(servingName("orders", null)).toBe("orders");
    expect(servingName("orders", SHOP)).not.toBe(servingName("orders", "concrete"));
  });
});

describe("an account that reads the whole node is untouched", () => {
  test("no scoped read is ever made, and nothing is re-downloaded for the change", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null });
    const c = clock(START);
    const e = engineFor(db, w, c, null);
    expect(await e.applyLegScopes()).toEqual([]);
    await e.runSetup();
    c.advance(60_000);
    w.write(`orders/002`, { id: "002", destShop: SHOP, status: "ready" });
    w.write(`${CHANGES_ROOT}/${pushKeyForMs(c.now())}`, { n: "orders", k: "002" });
    await e.runPass();
    expect(w.calls.readScopedKeyPage).toEqual([]);
    expect(w.calls.readScopedRow).toEqual([]);
    expect((await heldIds(db)).length).toBe(12);
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).scope).toBeUndefined();
    expect(await db.getMeta(`${LEG_SCOPE_META_PREFIX}orders`)).toBeFalsy();
  });

  test("the wrapper with no scope hands every call straight to the adapter", async () => {
    const w = world({ bound: null });
    const a = createScopedAdapter(w.adapter, () => null);
    expect(Object.keys(await a.readKeyPage("orders", { limit: 3 }))).toEqual(["001", "002", "003"]);
    expect((await a.readPath("orders/001")).id).toBe("001");
    expect(await a.firstKey("orders")).toBe("001");
    expect((await a.shallowKeys("orders")).length).toBe(12);
    // …and scoping /orders never touches another node.
    const s = createScopedAdapter(w.adapter, (leg) => (leg === "orders" ? SHOP : null));
    expect((await s.readPath("products/p1")).id).toBe("p1");
    expect(Object.keys(await s.readKeyPage("customers", { limit: 3 }))).toEqual(["c1"]);
  });
});

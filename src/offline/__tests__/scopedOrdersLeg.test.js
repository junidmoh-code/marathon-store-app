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
import {
  createSyncEngine, SETUP_META_PREFIX, LEG_SCOPE_META_PREFIX, SCOPED_STATE_META_PREFIX,
} from "../sync";
import { stagingKey } from "../staging";
import { FEED_CURSOR_META } from "../changeFeed";
import { LEG_BY_NAME, MIRROR_LEGS } from "../nodes";
import { getLegHealth, legVerdict } from "../health";
import { COUNTS_ROOT, CHANGES_ROOT } from "../changeFeed";
import { createDownloadLedger } from "../downloadLedger";
import { createScopedAdapter, servingName, scopeTag } from "../legScope";
import { MirrorWriteFencedError } from "../db";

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

  test("THE RE-ARMED DOWNLOAD: twenty wakes and a day of passes start the walk once (the daily one), not twenty times", async () => {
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
    // Twenty wakes over twenty-four hours: the download that set it up, and
    // the ONE daily re-walk (SCOPED_REWALK_MS) — never a walk per wake.
    expect(scopedWalkStarts(w)).toBe(2);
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

// ─── THE DAILY RE-WALK: A SHOP'S COPY IS ITS OWN OUTSIDE OPINION ─────────────
//
// The census and the key comparison describe the whole node and are skipped
// for a shop's part. Without something in their place, ONE change record that
// never arrived would leave a wrong order on that tablet for good.
describe("the daily re-walk of a shop's copy", () => {
  const HOUR = 3600_000;
  async function setUp(opts = {}) {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP, opts);
    await e.applyLegScopes();
    await e.runSetup();
    return { db, w, c, e };
  }

  test("a GHOST (moved to another shop, its change record lost) and a MISSING row are both put right", async () => {
    const { db, w, c, e } = await setUp();
    // Written straight to the tree: no change record ever reaches the feed.
    w.write("orders/002", { id: "002", destShop: "concrete", status: "placed" });   // a ghost here
    w.write("orders/005", null);                                                    // a ghost here
    w.write("orders/ZZX", { id: "ZZX", destShop: SHOP, status: "placed" });          // missing here
    c.advance(2 * HOUR);
    await e.runPass();
    expect(await heldIds(db)).toContain("002");          // the feed cannot know
    expect(await heldIds(db)).not.toContain("ZZX");

    c.advance(23 * HOUR);
    const report = await e.runPass();
    expect(report.errors).toEqual([]);
    expect(report.rewalked).toEqual([{ leg: "orders", ok: true, rows: shopIds(w.tree).length, added: 1, removed: 2 }]);
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect(await legVerdict(db, "orders")).toBe("yes");
    expect(scopedWalkStarts(w)).toBe(2);
  });

  test("NOT before the copy is a day old — and then once, not on every pass after", async () => {
    const { w, c, e } = await setUp();
    for (let i = 0; i < 23; i += 1) { c.advance(HOUR); await e.runPass(); }
    expect(scopedWalkStarts(w)).toBe(1);
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]?.ok).toBe(true);
    expect(scopedWalkStarts(w)).toBe(2);
    for (let i = 0; i < 5; i += 1) { c.advance(HOUR); await e.runPass(); }
    expect(scopedWalkStarts(w)).toBe(2);
  }, 60_000);

  test("each device waits its own extra share of the jitter", async () => {
    const { w, c, e } = await setUp({ rewalkJitterMs: 3 * HOUR });
    c.advance(26 * HOUR);
    await e.runPass();
    expect(scopedWalkStarts(w)).toBe(1);
    c.advance(HOUR + 1);
    await e.runPass();
    expect(scopedWalkStarts(w)).toBe(2);
  });

  test("only while the app is in use", async () => {
    let using = false;
    const { w, c, e } = await setUp({ inUse: () => using });
    c.advance(30 * HOUR);
    await e.runPass();
    expect(scopedWalkStarts(w)).toBe(1);
    using = true;
    await e.runPass();
    expect(scopedWalkStarts(w)).toBe(2);
  });

  test("a walk that FAILS part-way leaves the old copy in place and served, and is not retried a minute later", async () => {
    const orders = {};
    for (let i = 1; i <= 1100; i += 1) { const id = String(i).padStart(4, "0"); orders[id] = { id, destShop: SHOP }; }
    const db = await freshMirrorDb();
    const w = world({ orders });
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    const before = await heldIds(db);
    const health = await getLegHealth(db, "orders");

    const real = w.adapter.readScopedKeyPage;
    let failing = true;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (failing && opts?.after) throw new Error("timeout");      // page two never arrives
      return real(path, field, value, opts);
    };
    w.write("orders/0001", null);                                   // something the walk would have fixed
    c.advance(25 * HOUR);
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ leg: "orders", ok: false });
    expect(await heldIds(db)).toEqual(before);                      // untouched, not half-replaced
    expect(await getLegHealth(db, "orders")).toEqual(health);
    expect(await legVerdict(db, "orders")).toBe("yes");

    const walks = scopedWalkStarts(w);
    c.advance(60_000);
    await e.runPass();
    expect(scopedWalkStarts(w)).toBe(walks);                        // backing off
    failing = false;
    c.advance(HOUR);
    expect((await e.runPass()).rewalked?.[0]?.ok).toBe(true);
    expect(await heldIds(db)).not.toContain("0001");
  }, 60_000);

  test("a walk that comes back implausibly short is refused and the copy kept", async () => {
    const orders = {};
    for (let i = 1; i <= 300; i += 1) { const id = String(i).padStart(4, "0"); orders[id] = { id, destShop: SHOP }; }
    const db = await freshMirrorDb();
    const w = world({ orders });
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    const before = await heldIds(db);
    w.adapter.readScopedKeyPage = async () => null;                 // a short read, not an empty shop
    c.advance(25 * HOUR);
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "empty" });
    expect(await heldIds(db)).toEqual(before);
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("it spends a slot of the daily download bound, and does nothing when there is none left", async () => {
    const ledger = createDownloadLedger({ now: () => START, storage: sharedStorage() });
    const { w, c, e } = await setUp({ downloadLedger: ledger });
    while (ledger.remaining("orders") > 0) ledger.consume("orders");
    c.advance(25 * HOUR);
    const report = await e.runPass();
    expect(report.rewalked).toBeUndefined();
    expect(scopedWalkStarts(w)).toBe(1);
  });

  test("an account that reads the whole node is never re-walked", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null });
    const c = clock(START);
    const e = engineFor(db, w, c, null);
    await e.runSetup();
    c.advance(49 * HOUR);
    const report = await e.runPass();
    expect(report.rewalked).toBeUndefined();
    expect(w.calls.readKeyPage.filter((x) => x.path === "orders" && x.after === null).length).toBe(1);
  });
});

describe("the walk, while the shop goes on trading", () => {
  function bigBook() {
    const orders = {};
    for (let i = 1; i <= 1100; i += 1) { const id = String(i).padStart(4, "0"); orders[id] = { id, destShop: SHOP }; }
    return orders;
  }
  // Run `between` once, after the first page has been answered.
  function afterFirstPage(w, between) {
    const real = w.adapter.readScopedKeyPage;
    let done = false;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      if (!done && opts?.limit > 1) { done = true; between(page); }
      return page;
    };
  }

  test("an order created between pages, past the cursor, is in the copy", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: bigBook() });
    const c = clock(START);
    afterFirstPage(w, () => w.write("orders/ZZZ", { id: "ZZZ", destShop: SHOP }));
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    expect((await heldIds(db)).length).toBe(1101);
    expect(await heldIds(db)).toContain("ZZZ");
  });

  test("the cursor's own row DELETED between pages: the walk carries on from where it was, losing nothing", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: bigBook() });
    const c = clock(START);
    let cursor = null;
    afterFirstPage(w, (page) => { cursor = [...page.keys()].pop(); w.write(`orders/${cursor}`, null); });
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    const expected = shopIds(w.tree).sort();
    // Everything the server still holds is held; the row that was read before
    // it was deleted is the change feed's to remove (its record is replayed).
    const held = await heldIds(db);
    for (const id of expected) expect(held).toContain(id);
    expect(held.filter((id) => id !== cursor)).toEqual(expected);
  });

  test("the cursor's own row MOVED to another shop between pages: the same", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: bigBook() });
    const c = clock(START);
    let cursor = null;
    afterFirstPage(w, (page) => { cursor = [...page.keys()].pop(); w.write(`orders/${cursor}`, { id: cursor, destShop: "concrete" }); });
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    const held = await heldIds(db);
    for (const id of shopIds(w.tree)) expect(held).toContain(id);
    expect(held.length).toBe(1100);          // 1,099 still the shop's + the one read before it moved
  });
});

describe("a shop with no orders at all", () => {
  test("is a finished download, not a failed one: set up, served, and never downloaded again for being empty", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: { "001": { id: "001", destShop: "concrete" } } });
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    const res = await e.runSetup();
    expect(res.legs.find((l) => l.leg === "orders").rows).toBe(0);
    expect((await e.setupState()).done).toBe(true);
    expect(await legVerdict(db, "orders")).toBe("yes");
    for (let i = 0; i < 3; i += 1) { c.advance(60_000); await e.runPass(); }
    expect(scopedWalkStarts(w)).toBe(1);
    // …and its first order arrives by the feed like any other.
    c.advance(60_000);
    change(w, "AAA", { id: "AAA", destShop: SHOP }, c.now());
    await e.runPass();
    expect(await heldIds(db)).toEqual(["AAA"]);
  });

  test("the WHOLE node empty is still a failed read for an account that reads it whole", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null, orders: {} });
    const e = engineFor(db, w, clock(START), null);
    await e.runSetup().catch(() => {});
    expect((await e.setupState()).legs.find((l) => l.leg === "orders").ready).toBe(false);
  });
});

describe("a SCOPED read that is refused is not an ordinary refusal", () => {
  test("it is recorded under its own word, so a rules change that breaks this cannot pass unnoticed", async () => {
    const db = await freshMirrorDb();
    // The rule no longer answers this account's own shop query.
    const w = world({ bound: "some-other-shop" });
    const e = engineFor(db, w, clock(START), SHOP);
    await e.applyLegScopes();
    await e.runSetup().catch(() => {});
    const health = await getLegHealth(db, "orders");
    expect(health.reason).toBe("not-permitted");
    expect(health.detail.startsWith("scoped-read-refused")).toBe(true);
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).notPermitted).toBe(true);
  });

  test("the ordinary refusal of the whole node keeps its ordinary wording", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const e = engineFor(db, w, clock(START), null);
    await e.runSetup().catch(() => {});
    expect((await getLegHealth(db, "orders")).detail.startsWith("scoped-read-refused")).toBe(false);
  });

});

describe("the fake answers a scoped page as the database does", () => {
  test("a row's empty-array and empty-object children are not there", async () => {
    const w = world({ orders: { "001": { id: "001", destShop: SHOP, lines: [], meta: {}, note: "x" } } });
    const page = await w.adapter.readScopedKeyPage("orders", "destShop", SHOP, { limit: 5 });
    expect(page.get("001")).toEqual({ id: "001", destShop: SHOP, note: "x" });
    expect(await w.adapter.readScopedRow("orders", "destShop", SHOP, "001")).toEqual({ id: "001", destShop: SHOP, note: "x" });
  });

  test("a page after a cursor is the `limit` rows AFTER it, whether or not the cursor's row still exists", async () => {
    const w = world();
    const ids = shopIds(w.tree).sort();
    const p1 = await w.adapter.readScopedKeyPage("orders", "destShop", SHOP, { after: ids[1], limit: 2 });
    expect([...p1.keys()]).toEqual([ids[2], ids[3]]);
    w.write(`orders/${ids[1]}`, null);
    const p2 = await w.adapter.readScopedKeyPage("orders", "destShop", SHOP, { after: ids[1], limit: 2 });
    expect([...p2.keys()]).toEqual([ids[2], ids[3]]);
  });
});

// ─── ROUND TWO OF REVIEW (PR #1064) ──────────────────────────────────────────
const HOUR = 3600_000;
const denied = () => Object.assign(new Error("permission_denied at /orders: Client doesn't have permission to access the desired data."), { code: "PERMISSION_DENIED" });
function book(n, shop = SHOP) {
  const orders = {};
  for (let i = 1; i <= n; i += 1) { const id = String(i).padStart(4, "0"); orders[id] = { id, destShop: shop }; }
  return orders;
}
// An engine whose account can change under it, as on a shared tablet.
function engineWithAccount(db, w, c, account, opts = {}) {
  const scopeValueFor = (leg) => (leg === "orders" ? account.shop : null);
  return createSyncEngine({
    db, adapter: createScopedAdapter(w.adapter, scopeValueFor), now: c.now, buildVersion: "b1",
    downloadLedger: createDownloadLedger({ now: c.now, storage: sharedStorage() }),
    scopeValueFor, ...opts,
  });
}
// A clock that moves a millisecond every time it is read, as a real one does
// between the feed step of a pass and the walk that follows it. The frozen
// clock above makes those two the SAME instant, which is the one case the
// "missed during the walk" rule deliberately treats as a miss.
function tickingClock(start) {
  let t = start;
  return { now: () => { t += 1; return t; }, advance: (ms) => { t += ms; } };
}
async function shopTablet({ orders = orderBook(), opts = {}, ticking = false } = {}) {
  const db = await freshMirrorDb();
  const w = world({ orders });
  const c = ticking ? tickingClock(START) : clock(START);
  const account = { shop: SHOP };
  const e = engineWithAccount(db, w, c, account, opts);
  await e.applyLegScopes();
  await e.runSetup();
  return { db, w, c, e, account };
}
const snapshotOf = async (db) => ({
  ids: await heldIds(db),
  marker: await db.getMeta(`${SETUP_META_PREFIX}orders`),
  health: await getLegHealth(db, "orders"),
});

describe("a refusal is not believed the first time (a sign-out, an expired token and a rule all say permission_denied)", () => {
  test("ONE transient refusal of the re-walk changes nothing: same rows, same marker, still served, no guard", async () => {
    const { db, w, c, e } = await shopTablet();
    const before = await snapshotOf(db);
    const real = w.adapter.readScopedKeyPage;
    let once = true;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (once && opts?.limit > 1) { once = false; throw denied(); }   // the walk's page; the one-row probe is answered
      return real(path, field, value, opts);
    };
    c.advance(25 * HOUR);
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "refused-unconfirmed" });
    expect(await snapshotOf(db)).toEqual(before);
    expect(before.marker.scope).toBe(scopeTag("destShop", SHOP));
    expect(await legVerdict(db, "orders")).toBe("yes");
    // …and an hour later the walk simply goes through.
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]?.ok).toBe(true);
  });

  test("refusals whose one-row probe IS answered never add up: three in a row, hours apart, and the copy is still served", async () => {
    const { db, w, c, e } = await shopTablet();
    const before = await snapshotOf(db);
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (opts?.limit > 1) throw denied();                    // every walk page refused; the probe answered
      return real(path, field, value, opts);
    };
    c.advance(25 * HOUR);
    for (let i = 0; i < 3; i += 1) {
      const res = (await e.runPass()).rewalked?.[0];
      expect(res).toMatchObject({ ok: false, why: "refused-unconfirmed" });
      c.advance(25 * HOUR);
    }
    expect(await snapshotOf(db)).toEqual(before);
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("ONE refused change-feed row changes nothing either — and the row it missed is repaired by a walk", async () => {
    const { db, w, c, e } = await shopTablet();
    const real = w.adapter.readScopedRow;
    let once = true;
    w.adapter.readScopedRow = async (...args) => { if (once) { once = false; throw denied(); } return real(...args); };
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    const report = await e.runPass();
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).notPermitted).toBeUndefined();
    expect((await getLegHealth(db, "orders")).ok).toBe(true);
    expect(await legVerdict(db, "orders")).toBe("yes");
    // The same pass walked the copy again because a row had been missed.
    expect(report.rewalked?.[0]?.ok).toBe(true);
    expect((await db.get(ORDERS.store, "002")).status).toBe("ready");
  });

  test("TWO real refusals, an hour apart, walk and probe both: unserved, and recorded under scoped-read-refused", async () => {
    const { db, w, c, e } = await shopTablet();
    const before = await snapshotOf(db);
    w.rules.ordersBoundTo = "some-other-shop";              // the rule stops answering this shop's query
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "refused-unconfirmed" });
    expect(await snapshotOf(db)).toEqual(before);            // strike one: nothing torn down
    expect(await legVerdict(db, "orders")).toBe("yes");

    c.advance(10 * 60_000);
    expect((await e.runPass()).rewalked).toBeUndefined();    // not before the hour

    c.advance(HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "not-permitted" });
    const health = await getLegHealth(db, "orders");
    expect(health.reason).toBe("not-permitted");
    expect(health.detail.startsWith("scoped-read-refused")).toBe(true);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
  });

  test("…and it COMES BACK BY ITSELF: six hours on, one answered row restores the copy with no reload", async () => {
    const { db, w, c, e } = await shopTablet();
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(25 * HOUR); await e.runPass();
    c.advance(HOUR + 1); await e.runPass();
    expect(await legVerdict(db, "orders")).not.toBe("yes");

    // Still refused at the first slow probe: still unserved, asked with ONE row.
    c.advance(6 * HOUR + 1);
    const walksBefore = scopedWalkStarts(w);
    await e.runPass();
    expect(scopedWalkStarts(w)).toBe(walksBefore);
    expect(await legVerdict(db, "orders")).not.toBe("yes");

    // The rule answers again.
    w.rules.ordersBoundTo = SHOP;
    w.write("orders/ZZX", { id: "ZZX", destShop: SHOP });
    c.advance(HOUR); await e.runPass();
    expect(await legVerdict(db, "orders")).not.toBe("yes");  // not before six hours
    c.advance(6 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, restored: true });
    await e.runPass();                                        // the ordinary repair downloads it
    expect(await legVerdict(db, "orders")).toBe("yes");
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).scope).toBe(scopeTag("destShop", SHOP));
  });

  test("a refusal after the account has changed is nobody's verdict", async () => {
    const { db, w, c, e, account } = await shopTablet();
    const before = await snapshotOf(db);
    w.adapter.readScopedKeyPage = async () => { account.shop = null; throw denied(); };
    c.advance(25 * HOUR);
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "scope-changed" });
    expect(await snapshotOf(db)).toEqual(before);
  });
});

describe("rows read for one scope are never committed for another (shared tablet, account changes mid-walk)", () => {
  test("DOWNLOAD: the account changes between pages → nothing committed, staging cleared, and every page was asked for the scope the walk began with", async () => {
    const db = await freshMirrorDb();
    const orders = { ...book(700), ...Object.fromEntries(Object.entries(book(700, "concrete")).map(([k, v]) => [`C${k}`, { ...v, id: `C${k}` }])) };
    const w = world({ orders });
    const c = clock(START);
    const account = { shop: SHOP };
    const real = w.adapter.readScopedKeyPage;
    let pages = 0;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      pages += 1;
      if (pages === 1) { account.shop = "concrete"; w.rules.ordersBoundTo = null; }   // another account signs in
      return page;
    };
    const e = engineWithAccount(db, w, c, account);
    await e.applyLegScopes();
    await e.runSetup().catch(() => {});

    expect(await heldIds(db)).toEqual([]);
    expect(await db.getMeta(stagingKey("orders"))).toBeUndefined();
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeUndefined();
    expect(await legVerdict(db, "orders")).not.toBe("yes");
    // Page two was NOT re-resolved to the new account's shop.
    const walkPages = w.calls.readScopedKeyPage.filter((x) => x.limit > 1);
    expect(walkPages.length).toBeGreaterThanOrEqual(2);
    expect(walkPages.every((x) => x.value === SHOP)).toBe(true);
  });

  test("DOWNLOAD: a row that is not the scope's, however it got into a page, means nothing is written", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      if (page && opts?.limit > 1) page.set("ZZZ9", { id: "ZZZ9", destShop: "concrete" });
      return page;
    };
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup().catch(() => {});
    expect(await heldIds(db)).toEqual([]);
    expect(await db.getMeta(stagingKey("orders"))).toBeUndefined();
    expect((await getLegHealth(db, "orders")).reason).toBe("foreign-row");
  });

  test("RE-WALK: the account changes between pages → the copy is exactly what it was", async () => {
    const { db, w, c, e, account } = await shopTablet({ orders: book(700) });
    const before = await snapshotOf(db);
    const real = w.adapter.readScopedKeyPage;
    let pages = 0;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      pages += 1;
      if (pages === 1) account.shop = "concrete";
      return page;
    };
    c.advance(25 * HOUR);
    // (The feed step of this pass runs first, under the old account.)
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "scope-changed" });
    expect(await snapshotOf(db)).toEqual(before);
  });

  test("RE-WALK: a row that is not the scope's → nothing replaced, and the failure is visible", async () => {
    const { db, w, c, e } = await shopTablet();
    const ids = await heldIds(db);
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      if (page && opts?.limit > 1) page.set("ZZZ9", { id: "ZZZ9", destShop: "concrete" });
      return page;
    };
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "foreign-row" });
    expect(await heldIds(db)).toEqual(ids);
    expect((await getLegHealth(db, "orders")).reason).toBe("foreign-row");
    expect(await legVerdict(db, "orders")).toBe("yes");      // the old copy still vouched for
  });

  test("FEED: a row answered with another shop's destShop is never written", async () => {
    const { db, w, c, e } = await shopTablet();
    w.adapter.readScopedRow = async (path, field, value, key) => ({ id: key, destShop: "concrete", status: "leaked" });
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    change(w, "NEW", { id: "NEW", destShop: SHOP }, c.now() + 1);
    await e.runPass();
    for (const row of await db.getAll(ORDERS.store)) expect(row.destShop).toBe(SHOP);
    expect(await db.get(ORDERS.store, "NEW")).toBeUndefined();
  });

  test("FEED: the account changes while a page's rows are being read → nothing applied, cursor unmoved", async () => {
    const { db, w, c, e, account } = await shopTablet();
    const cursor = await db.getMeta(FEED_CURSOR_META);
    const real = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async (...args) => { const v = await real(...args); account.shop = "concrete"; return v; };
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    const report = await e.runPass();
    expect(report.feed).toMatchObject({ applied: 0, skipped: "scope-changed" });
    expect(await db.getMeta(FEED_CURSOR_META)).toEqual(cursor);
    expect((await db.get(ORDERS.store, "002")).status).toBe("placed");
  });

  test("a scope change clears pages staged under the old scope", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: book(700) });
    const c = clock(START);
    const account = { shop: SHOP };
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (opts?.after) throw new Error("timeout");                    // page two never arrives: staging is kept
      return real(path, field, value, opts);
    };
    const e = engineWithAccount(db, w, c, account);
    await e.applyLegScopes();
    await e.runSetup().catch(() => {});
    expect(await db.getMeta(stagingKey("orders"))).toBeTruthy();
    account.shop = "concrete";
    await e.applyLegScopes();
    expect(await db.getMeta(stagingKey("orders"))).toBeUndefined();
  });

  test("EVERY row in a scoped copy is the scope's — after a download, a day of changes and a re-walk", async () => {
    const { db, w, c, e } = await shopTablet();
    for (let i = 0; i < 6; i += 1) {
      c.advance(5 * HOUR);
      change(w, `N${i}`, { id: `N${i}`, destShop: i % 2 ? SHOP : "concrete" }, c.now());
      change(w, "003", { id: "003", destShop: i % 2 ? "concrete" : SHOP }, c.now() + 1);
      await e.runPass();
      for (const row of await db.getAll(ORDERS.store)) expect(row.destShop).toBe(SHOP);
    }
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
  });
});

describe("a shop whose order count really drops is not held to the old number for ever", () => {
  async function dropped() {
    const made = await shopTablet({ orders: book(300) });
    // Two thirds of the shop's orders go, with no change records (an archive).
    for (let i = 101; i <= 300; i += 1) made.w.write(`orders/${String(i).padStart(4, "0")}`, null);
    return made;
  }

  test("the first short walk is refused but VISIBLE; the next one, reading the same count, is believed", async () => {
    const { db, w, c, e } = await dropped();
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank", held: 300, incoming: 100 });
    expect((await heldIds(db)).length).toBe(300);
    expect((await getLegHealth(db, "orders")).reason).toBe("rewalk-failed");
    expect(await legVerdict(db, "orders")).toBe("yes");      // served from the copy it kept

    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 100, removed: 200 });
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect((await getLegHealth(db, "orders")).ok).toBe(true);
  });

  test("the back-off SURVIVES A RELOAD: a fresh engine does not walk again a minute later", async () => {
    const { db, w, c, e, account } = await dropped();
    c.advance(25 * HOUR);
    await e.runPass();
    const walks = scopedWalkStarts(w);
    for (let i = 0; i < 5; i += 1) {
      c.advance(5 * 60_000);
      const again = engineWithAccount(db, w, c, account);
      await again.applyLegScopes();
      await again.runPass();
    }
    expect(scopedWalkStarts(w)).toBe(walks);
    expect(Number.isFinite((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).notBefore)).toBe(true);
  });

  test("two short walks that DISAGREE are not believed, and the next try is a day away", async () => {
    const { db, w, c, e, account } = await dropped();
    c.advance(25 * HOUR);
    await e.runPass();
    for (let i = 81; i <= 100; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);   // now 80, not 100
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank", incoming: 80 });
    expect((await heldIds(db)).length).toBe(300);
    const walks = scopedWalkStarts(w);
    c.advance(6 * HOUR);
    const again = engineWithAccount(db, w, c, account);
    await again.applyLegScopes();
    await again.runPass();
    expect(scopedWalkStarts(w)).toBe(walks);
    // A day on, the same 80 again: believed.
    c.advance(19 * HOUR);
    expect((await again.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 80 });
  });

  test("failing re-walks spend ONE download slot in a day, not one each", async () => {
    const c0 = clock(START);
    const made = await (async () => {
      const db = await freshMirrorDb();
      const w = world({ orders: book(300) });
      const ledger = createDownloadLedger({ now: c0.now, storage: sharedStorage() });
      const account = { shop: SHOP };
      const e = engineWithAccount(db, w, c0, account, { downloadLedger: ledger });
      await e.applyLegScopes();
      await e.runSetup();
      return { db, w, e, ledger };
    })();
    const { w, e, ledger } = made;
    for (let i = 101; i <= 300; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c0.advance(25 * HOUR);                                   // the setup's own slot has aged out
    const before = ledger.remaining("orders");
    await e.runPass();                                        // fails: shrank (100)
    for (let i = 81; i <= 100; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c0.advance(HOUR + 1);
    await e.runPass();                                        // fails again: shrank (80)
    expect(scopedWalkStarts(w)).toBe(3);
    expect(before - ledger.remaining("orders")).toBe(1);
  });
});

describe("an empty answer is only believed from a database that was asked", () => {
  test("OFFLINE, an empty first page is a failed walk, not a shop with no orders", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: { "001": { id: "001", destShop: "concrete" } } });
    let online = false;
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP, { isOnline: () => online });
    await e.applyLegScopes();
    await e.runSetup().catch(() => {});
    expect((await e.setupState()).legs.find((l) => l.leg === "orders").ready).toBe(false);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
    online = true;
    c.advance(HOUR);                                          // past the failed leg's own back-off
    await e.runPass();
    expect((await e.setupState()).legs.find((l) => l.leg === "orders").ready).toBe(true);
  });
});

// ─── ROUND THREE OF REVIEW (PR #1064) ────────────────────────────────────────
describe("a copy that holds rows is never replaced by nothing", () => {
  // Twenty orders: a drop to zero is INSIDE the shrink guard's small-number
  // allowance, which is how a dead line could have emptied the Orders screen.
  async function smallShop(opts = {}) {
    const state = { online: true };
    const made = await shopTablet({ orders: book(20), opts: { isOnline: () => state.online, ...opts } });
    return { ...made, state, before: await snapshotOf(made.db) };
  }

  test("20 held, the walk reads 0 while ONLINE → not swapped, still served, and visible", async () => {
    const { db, w, c, e, before } = await smallShop();
    w.adapter.readScopedKeyPage = async () => null;
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "empty", held: 20, incoming: 0 });
    expect(await heldIds(db)).toEqual(before.ids);
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toEqual(before.marker);
    expect(await legVerdict(db, "orders")).toBe("yes");
    expect((await getLegHealth(db, "orders")).reason).toBe("rewalk-failed");
  });

  test("20 held, the walk reads 0 while OFFLINE → not swapped, and nothing is recorded against the copy", async () => {
    const { db, w, c, e, state, before } = await smallShop();
    let asked = 0;
    w.adapter.readScopedKeyPage = async () => { asked += 1; return null; };
    state.online = false;
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "offline" });
    expect(await snapshotOf(db)).toEqual(before);
    expect(asked).toBe(0);                                  // not even asked: no page, no download slot
  });

  test("the line drops AFTER the first page is asked: an empty answer is not believed", async () => {
    const { db, w, c, e, state, before } = await smallShop();
    w.adapter.readScopedKeyPage = async () => { state.online = false; return null; };
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "offline" });
    expect(await snapshotOf(db)).toEqual(before);
  });

  test("a MID-WALK empty page while offline → not swapped to the first page's rows", async () => {
    const state = { online: true };
    const { db, w, c, e } = await shopTablet({ orders: book(700), opts: { isOnline: () => state.online } });
    const before = await snapshotOf(db);
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (opts?.after) { state.online = false; return null; }         // page two: the line is gone
      return real(path, field, value, opts);
    };
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "offline" });
    expect(await snapshotOf(db)).toEqual(before);
    expect((await heldIds(db)).length).toBe(700);
  });

  test("the line drops mid-walk and comes back before the end: still nothing written", async () => {
    const state = { online: true };
    const { db, w, c, e } = await shopTablet({ orders: book(1100), opts: { isOnline: () => state.online } });
    const before = await snapshotOf(db);
    const real = w.adapter.readScopedKeyPage;
    let n = 0;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      n += 1;
      state.online = n !== 2;                                           // down for page two only
      return page;
    };
    w.write("orders/0001", null);
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "offline" });
    expect(await snapshotOf(db)).toEqual(before);
  });

  test("TWO consecutive zero walks, and a third: zero never confirms zero", async () => {
    const { db, w, c, e, before } = await smallShop();
    w.adapter.readScopedKeyPage = async () => null;
    c.advance(25 * HOUR);
    for (let i = 0; i < 3; i += 1) {
      expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "empty" });
      expect(await heldIds(db)).toEqual(before.ids);
      expect(await legVerdict(db, "orders")).toBe("yes");
      expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).shrinkRows).toBeUndefined();
      c.advance(HOUR + 1);
    }
  });

  test("a copy that is already empty stays empty without complaint", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: { "001": { id: "001", destShop: "concrete" } } });
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 0 });
  });
});

describe("round three, the smaller things", () => {
  test("a change missed DURING a walk is not forgotten by that walk's success", async () => {
    const { db, w, c, e } = await shopTablet();
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      // Another tab's feed is refused a row while this walk is in the air.
      if (opts?.limit > 1) await db.setMeta(`${SCOPED_STATE_META_PREFIX}orders`, { dirty: true, dirtyAt: c.now() + 1, dirtyTried: false });
      return page;
    };
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]?.ok).toBe(true);
    expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).dirty).toBe(true);
    w.adapter.readScopedKeyPage = real;
    c.advance(60_000);
    expect((await e.runPass()).rewalked?.[0]?.ok).toBe(true);           // walked again for it
    expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).dirty).toBeUndefined();
  });

  test("a purge takes the re-walk's memory with the rows it was about", async () => {
    const { db } = await shopTablet();
    await db.setMeta(`${SCOPED_STATE_META_PREFIX}orders`, { notBefore: 1, strikes: 1 });
    await db.purgeEverything();
    expect(await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).toBeUndefined();
  });

  test("a DOWNLOAD refused once, with the one-row probe answered, is an ordinary failed attempt — not 'not permitted'", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const real = w.adapter.readScopedKeyPage;
    let once = true;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (once && opts?.limit > 1) { once = false; throw denied(); }
      return real(path, field, value, opts);
    };
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup().catch(() => {});
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeUndefined();
    expect((await getLegHealth(db, "orders"))?.reason).not.toBe("not-permitted");
    expect(e.legFailures().map((f) => f.leg)).toContain("orders");
    c.advance(HOUR);
    await e.runPass();                                                    // the ordinary retry
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("timeouts never lengthen the wait: four in a row, each retried an hour later", async () => {
    const { w, c, e } = await shopTablet();
    const real = w.adapter.readScopedKeyPage;
    let asked = 0;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (opts?.limit > 1) { asked += 1; throw new Error("timeout"); }
      return real(path, field, value, opts);
    };
    c.advance(25 * HOUR);
    for (let i = 1; i <= 4; i += 1) {
      await e.runPass();
      expect(asked).toBe(i);
      c.advance(HOUR + 1);
    }
  });

  test("a missed change is owed ONE walk even inside a day-long wait — and only one", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(300), ticking: true });
    for (let i = 101; i <= 300; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c.advance(25 * HOUR); await e.runPass();                             // shrank (100)
    for (let i = 81; i <= 100; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c.advance(HOUR + 1); await e.runPass();                              // shrank (80): a day's wait
    const walks = scopedWalkStarts(w);
    c.advance(HOUR); await e.runPass();
    expect(scopedWalkStarts(w)).toBe(walks);                              // waiting

    // A feed row is refused: something was missed.
    const realRow = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async () => { throw denied(); };
    c.advance(60_000);
    change(w, "0002", { id: "0002", destShop: SHOP, status: "ready" }, c.now());
    await e.runPass();
    expect(scopedWalkStarts(w)).toBe(walks + 1);                          // the one it is owed
    expect((await db.get(ORDERS.store, "0002")).status).toBe("ready");    // and it repaired the row
    w.adapter.readScopedRow = realRow;
    c.advance(60_000); await e.runPass();
    expect(scopedWalkStarts(w)).toBe(walks + 1);
  });

  test("…and if that one owed walk FAILS, the miss does not buy another on the next pass", async () => {
    const { w, c, e } = await shopTablet();
    const realPage = w.adapter.readScopedKeyPage;
    let walkPages = 0;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (opts?.limit > 1) { walkPages += 1; throw new Error("timeout"); }
      return realPage(path, field, value, opts);
    };
    w.adapter.readScopedRow = async () => { throw denied(); };
    for (let i = 0; i < 4; i += 1) {
      c.advance(60_000);
      change(w, "002", { id: "002", destShop: SHOP, n: i }, c.now());   // refused again on every pass
      await e.runPass();
    }
    expect(walkPages).toBe(1);
  });

  test("an OLD short count cannot confirm a new one: after 48 hours the two walks start again", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(300) });
    for (let i = 101; i <= 300; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c.advance(25 * HOUR); await e.runPass();                             // shrank (100), noted
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.shrinkRows).toBe(100);
    c.advance(49 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank", incoming: 100 });
    expect((await heldIds(db)).length).toBe(300);
    c.advance(25 * HOUR);                                                 // within 48 h of THAT one
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 100 });
  });
});

// ─── THE LAST CHECK (PR #1064) ───────────────────────────────────────────────
describe("a small shop's copy is not swapped for a much shorter one on one walk's word", () => {
  async function twenty(keep) {
    const made = await shopTablet({ orders: book(20) });
    for (let i = keep + 1; i <= 20; i += 1) made.w.write(`orders/${String(i).padStart(4, "0")}`, null);   // no change records
    return made;
  }

  test("20 held, the walk reads 3: NOT swapped on the first walk; swapped when the next walk agrees", async () => {
    const { db, w, c, e } = await twenty(3);
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank", held: 20, incoming: 3 });
    expect((await heldIds(db)).length).toBe(20);
    expect(await legVerdict(db, "orders")).toBe("yes");
    expect((await getLegHealth(db, "orders")).reason).toBe("rewalk-failed");
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 3, removed: 17 });
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect((await getLegHealth(db, "orders")).ok).toBe(true);
  });

  test("20 held, the walk reads 19: swapped at once", async () => {
    const { db, w, c, e } = await twenty(19);
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 19, removed: 1 });
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
  });

  test("the edges: two rows of twenty go at once; three of twenty wait; three of forty go at once", async () => {
    const a = await twenty(18);
    a.c.advance(25 * HOUR);
    expect((await a.e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 18 });
    const b = await twenty(17);
    b.c.advance(25 * HOUR);
    expect((await b.e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank" });
    const d = await shopTablet({ orders: book(40) });
    for (let i = 38; i <= 40; i += 1) d.w.write(`orders/${String(i).padStart(4, "0")}`, null);
    d.c.advance(25 * HOUR);
    expect((await d.e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 37 });
  });

  test("orders that leave through the change feed are not a drop: 20 → 3 by the feed, then the walk agrees at once", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(20) });
    c.advance(60_000);
    for (let i = 4; i <= 20; i += 1) change(w, String(i).padStart(4, "0"), null, c.now() + i);
    await e.runPass();
    expect((await heldIds(db)).length).toBe(3);
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, rows: 3, removed: 0 });
  });
});

describe("a second miss, arriving while the walk for the first is running, is not lost", () => {
  test("refused again mid-walk (through the engine's own miss flag): the walk succeeds, the flag stays, the next pass walks again", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    const realPage = w.adapter.readScopedKeyPage;
    const realRow = w.adapter.readScopedRow;

    // The first miss: a change-feed row is refused. That pass walks for it.
    w.adapter.readScopedRow = async () => { throw denied(); };
    let during = 0;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (opts?.limit === 1) {
        if (during === 1) throw denied();                     // the access check, refused mid-walk
        return realPage(path, field, value, opts);
      }
      const page = await realPage(path, field, value, opts);
      if (during === 0) {
        // While this walk's page is in the air, a second read is refused:
        // the engine's access check flags the miss itself (markDirty).
        during = 1;
        c.advance(5);
        await e.checkAccess();
        during = 2;
      }
      return page;
    };
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    const first = await e.runPass();
    expect(first.rewalked?.[0]?.ok).toBe(true);
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.dirty).toBe(true);                               // kept: it came in behind the walk

    w.adapter.readScopedRow = realRow;
    c.advance(60_000);
    const second = await e.runPass();
    expect(second.rewalked?.[0]?.ok).toBe(true);               // walked again for it
    c.advance(60_000);
    expect((await e.runPass()).rewalked).toBeUndefined();      // and then it is settled
    expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).dirty).toBeUndefined();
  });

  test("…while ONE miss, with nothing behind it, is settled by the one walk", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    const realRow = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async () => { throw denied(); };
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    expect((await e.runPass()).rewalked?.[0]?.ok).toBe(true);
    expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).dirty).toBeUndefined();
    w.adapter.readScopedRow = realRow;
    c.advance(60_000);
    expect((await e.runPass()).rewalked).toBeUndefined();
  });

  test("the owed walk is not spent when there is no download slot to walk with", async () => {
    const c = clock(START);
    const db = await freshMirrorDb();
    const w = world();
    const ledger = createDownloadLedger({ now: c.now, storage: sharedStorage() });
    const e = engineWithAccount(db, w, c, { shop: SHOP }, { downloadLedger: ledger });
    await e.applyLegScopes();
    await e.runSetup();
    while (ledger.remaining("orders") > 0) ledger.consume("orders");
    const realRow = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async () => { throw denied(); };
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    await e.runPass();
    expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).dirtyTried).toBe(false);
    expect(scopedWalkStarts(w)).toBe(1);
    w.adapter.readScopedRow = realRow;
    // A day on the slots are back, and the walk it is still owed happens.
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]?.ok).toBe(true);
    expect((await db.get(ORDERS.store, "002")).status).toBe("ready");
  });
});

// ─── ROUND FIVE OF REVIEW (PR #1064) ─────────────────────────────────────────
//
// THE FENCE. Every check of "is this still the account the rows were read
// for" leaves a gap between itself and the write. These tests put the account
// change IN that gap — after the last check the engine makes, immediately
// before the transaction — and require that nothing lands. The change is made
// the way the app makes it (applyLegScopes), from inside the db call itself.
const shopRowsHeld = async (db, shop = SHOP) =>
  (await db.getAll(ORDERS.store)).filter((r) => r?.destShop === shop).length;
// Runs `between` once, at the moment `method` is first called for the orders
// store with rows to write, then lets the call through untouched.
function atTheWrite(db, method, between, { when = (records) => records.length > 0 } = {}) {
  const real = db[method].bind(db);
  let fired = false;
  db[method] = async (store, records, ...rest) => {
    if (!fired && store === ORDERS.store && when(records)) { fired = true; await between(); }
    return real(store, records, ...rest);
  };
  return () => fired;
}

describe("a write that lost the race to an account change cannot land (the fence is inside the transaction)", () => {
  test("the db refuses a guarded write whose guard fails, and writes nothing — rows, meta or cursor", async () => {
    const db = await freshMirrorDb();
    await db.setMeta("id.x", { gen: 1 });
    const ok = { key: "id.x", test: (v) => v?.gen === 1 };
    const stale = { key: "id.x", test: (v) => v?.gen === 0 };
    await db.replaceAll(ORDERS.store, [{ key: "a", value: { id: "a" } }], { m1: 1 }, { guard: ok });
    expect(await heldIds(db)).toEqual(["a"]);

    await expect(db.replaceAll(ORDERS.store, [{ key: "b", value: { id: "b" } }], { m1: 2 }, { guard: stale }))
      .rejects.toBeInstanceOf(MirrorWriteFencedError);
    expect(await heldIds(db)).toEqual(["a"]);                 // not cleared, not replaced
    expect(await db.getMeta("m1")).toBe(1);

    await expect(db.putPage(ORDERS.store, [{ key: "c", value: { id: "c" } }], {
      deleteKeys: ["a"], metaEntries: { m1: 3 }, cursorKey: "cur", cursorValue: "k9", guard: stale,
    })).rejects.toBeInstanceOf(MirrorWriteFencedError);
    expect(await heldIds(db)).toEqual(["a"]);
    expect(await db.getMeta("m1")).toBe(1);
    expect(await db.getMeta("cur")).toBeUndefined();

    await db.putPage(ORDERS.store, [{ key: "c", value: { id: "c" } }], { deleteKeys: ["a"], guard: ok });
    expect(await heldIds(db)).toEqual(["c"]);
  });

  test("DOWNLOAD: the account changes after the last check, at the swap → none of the old shop's rows land", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const account = { shop: SHOP };
    const e = engineWithAccount(db, w, c, account);
    await e.applyLegScopes();
    const fired = atTheWrite(db, "replaceAll", async () => { account.shop = "concrete"; await e.applyLegScopes(); });
    await e.runSetup().catch(() => {});
    expect(fired()).toBe(true);
    expect(await shopRowsHeld(db)).toBe(0);
    expect(await heldIds(db)).toEqual([]);
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeUndefined();
    expect(await db.getMeta(stagingKey("orders"))).toBeUndefined();
    expect(await e.heldScopeValue("orders")).toBe("concrete");
  });

  test("RE-WALK: the account changes after the last check, at the swap → the new account's empty copy stays empty", async () => {
    const { db, c, e, account } = await shopTablet();
    c.advance(31 * HOUR);
    const fired = atTheWrite(db, "replaceAll", async () => { account.shop = "concrete"; await e.applyLegScopes(); });
    const report = await e.runPass();
    expect(fired()).toBe(true);
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "scope-changed" });
    expect(await shopRowsHeld(db)).toBe(0);
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeUndefined();
    expect(await e.heldScopeValue("orders")).toBe("concrete");
    // …and the walk left no mark on the new account's copy.
    expect(await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).toBeUndefined();
  });

  test("FEED: the account changes after the page's last check, at the row write → no row, no delete, cursor unmoved", async () => {
    const { db, w, c, e, account } = await shopTablet();
    const cursor = await db.getMeta(FEED_CURSOR_META);
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    const fired = atTheWrite(db, "putPage", async () => { account.shop = "concrete"; await e.applyLegScopes(); });
    const report = await e.runPass();
    expect(fired()).toBe(true);
    expect(report.feed).toMatchObject({ applied: 0, skipped: "scope-changed" });
    expect(await heldIds(db)).toEqual([]);
    expect(await db.getMeta(FEED_CURSOR_META)).toEqual(cursor);
  });

  test("FEED, a delete: the old account's 'this order is gone' is not applied to the new account's copy", async () => {
    const { db, w, c, e, account } = await shopTablet();
    const cursor = await db.getMeta(FEED_CURSOR_META);
    c.advance(60_000);
    change(w, "002", null, c.now());
    const fired = atTheWrite(db, "putPage", async () => {
      account.shop = "concrete"; await e.applyLegScopes();
      await db.replaceAll(ORDERS.store, [{ key: "002", value: { id: "002", destShop: "concrete" } }]);   // the new copy's own row
    }, { when: () => true });
    await e.runPass();
    expect(fired()).toBe(true);
    expect(await heldIds(db)).toEqual(["002"]);
    expect(await db.getMeta(FEED_CURSOR_META)).toEqual(cursor);
  });

  test("away AND BACK is still a different copy: A → B → A between the read and the write, and the write is refused", async () => {
    const { db, c, e, account } = await shopTablet();
    c.advance(31 * HOUR);
    const fired = atTheWrite(db, "replaceAll", async () => {
      account.shop = "concrete"; await e.applyLegScopes();
      account.shop = SHOP; await e.applyLegScopes();
    });
    const report = await e.runPass();
    expect(fired()).toBe(true);
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "scope-changed" });
    expect(await heldIds(db)).toEqual([]);                    // the fresh copy is filled by its own download, not by this walk
  });

  test("a copy still labelled as another account's part takes no feed rows read for this one", async () => {
    const { db, w, c, e, account } = await shopTablet();
    const cursor = await db.getMeta(FEED_CURSOR_META);
    const before = await heldIds(db);
    account.shop = "concrete";                                // signed in, applyLegScopes not yet run
    w.rules.ordersBoundTo = "concrete";
    c.advance(60_000);
    change(w, "001", { id: "001", destShop: "concrete", status: "ready" }, c.now());
    const report = await e.runPass();
    expect(report.feed).toMatchObject({ applied: 0, skipped: "scope-changed" });
    expect(await heldIds(db)).toEqual(before);
    expect(await db.getMeta(FEED_CURSOR_META)).toEqual(cursor);
  });

  test("with no account change, all three writes land as before", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    expect((await e.runPass()).feed.applied).toBe(1);
    expect((await db.get(ORDERS.store, "002")).status).toBe("ready");
    c.advance(31 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true });
  });
});

describe("a scoped DOWNLOAD needs the line up for every page, as the re-walk does", () => {
  test("page one full, page two EMPTY WHILE OFFLINE → nothing published, staging kept; online again it resumes from page two and completes", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: book(700) });
    const c = clock(START);
    const state = { online: true, cut: true };
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (state.cut && opts?.after) { state.online = false; return new Map(); }   // the line drops; the SDK answers with nothing
      return real(path, field, value, opts);
    };
    const e = engineFor(db, w, c, SHOP, { isOnline: () => state.online });
    await e.applyLegScopes();
    await e.runSetup().catch(() => {});
    expect(await heldIds(db)).toEqual([]);
    expect((await e.setupState()).legs.find((l) => l.leg === "orders").ready).toBe(false);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
    const staged = await db.getMeta(stagingKey("orders"));
    expect(staged?.rows).toBeGreaterThan(0);
    expect(staged.rows).toBeLessThan(700);

    // Still offline: not one more read is put.
    const readsOffline = w.calls.readScopedKeyPage.length;
    c.advance(HOUR);
    await e.runPass();
    expect(w.calls.readScopedKeyPage.length).toBe(readsOffline);
    expect(await heldIds(db)).toEqual([]);

    state.online = true; state.cut = false;
    w.adapter.readScopedKeyPage = real;
    c.advance(HOUR);
    await e.runPass();
    expect((await heldIds(db)).length).toBe(700);
    expect(await legVerdict(db, "orders")).toBe("yes");
    // Resumed: page one was asked for once, ever.
    expect(scopedWalkStarts(w)).toBe(1);
    expect(await db.getMeta(stagingKey("orders"))).toBeUndefined();
  });

  test("offline before the first page: no read, no download slot spent, and not counted as a failure of the leg", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const state = { online: false };
    const e = engineFor(db, w, c, SHOP, { isOnline: () => state.online });
    await e.applyLegScopes();
    for (let i = 0; i < 6; i += 1) { await e.runSetup().catch(() => {}); c.advance(60_000); }
    expect(w.calls.readScopedKeyPage.filter((x) => x.path === "orders" && x.limit > 1).length).toBe(0);
    expect(e.legFailures().find((f) => f.leg === "orders")).toBeUndefined();
    state.online = true;
    await e.runSetup();
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
  });

  test("an account that reads the whole node is not asked about the line (unchanged)", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null });
    const e = engineFor(db, w, clock(START), null, { isOnline: () => false });
    await e.applyLegScopes();
    await e.runSetup();
    expect((await heldIds(db)).length).toBe(Object.keys(w.tree.orders).length);
  });
});

describe("round five, the smaller things", () => {
  test("refusal strikes must be CONSECUTIVE: refused, then a timeout, then refused again → still one strike, still served", async () => {
    const { db, w, c, e } = await shopTablet();
    const before = await snapshotOf(db);
    const real = w.adapter.readScopedKeyPage;
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "refused-unconfirmed" });
    expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).strikes).toBe(1);

    w.rules.ordersBoundTo = SHOP;
    w.adapter.readScopedKeyPage = async () => { throw new Error("timeout"); };
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false });
    expect((await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).strikes).toBe(0);

    w.adapter.readScopedKeyPage = real;
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "refused-unconfirmed" });
    expect(await snapshotOf(db)).toEqual(before);
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("the account goes while the refusal is being CONFIRMED (during the probe) → nothing recorded", async () => {
    const { db, w, c, e, account } = await shopTablet();
    const before = await snapshotOf(db);
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(25 * HOUR); await e.runPass();                  // strike one
    const real = w.adapter.readScopedKeyPage;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      if (opts?.limit === 1) { account.shop = null; }         // the one-row probe: the account signs out under it
      return real(path, field, value, opts);
    };
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "scope-changed" });
    expect(await snapshotOf(db)).toEqual(before);
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).notPermitted).toBeUndefined();
  });

  test("local work that fails AFTER the pages arrived is a failed walk like any other: backed off, its slot remembered", async () => {
    const { db, w, c, e } = await shopTablet();
    const before = await heldIds(db);
    const real = db.getAllKeys.bind(db);
    let broke = 0;
    db.getAllKeys = async (store, ...rest) => {
      if (store === ORDERS.store && broke === 0) { broke += 1; throw Object.assign(new Error("the disk said no"), { name: "UnknownError" }); }
      return real(store, ...rest);
    };
    c.advance(25 * HOUR);
    const first = await e.runPass();
    expect(first.rewalked?.[0]).toMatchObject({ ok: false, why: "UnknownError" });
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.notBefore).toBeGreaterThan(c.now());
    expect(Number.isFinite(st.failSlotAt)).toBe(true);
    const walks = scopedWalkStarts(w);
    c.advance(10 * 60_000);
    expect((await e.runPass()).rewalked).toBeUndefined();     // not downloaded again a pass later
    expect(scopedWalkStarts(w)).toBe(walks);
    c.advance(HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true });
    expect(await heldIds(db)).toEqual(before);
    expect(await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).toEqual({});   // an accepted swap clears the retry state
  });

  test("RECOVERY when the shop now has far fewer orders: unserved meanwhile, and two downloads that agree are believed", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(300) });
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(25 * HOUR); await e.runPass();
    c.advance(HOUR + 1); await e.runPass();
    expect(await legVerdict(db, "orders")).not.toBe("yes");
    for (let i = 101; i <= 300; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);   // 200 archived meanwhile
    w.rules.ordersBoundTo = SHOP;
    c.advance(6 * HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true, restored: true });

    c.advance(60_000); await e.runPass();                     // first recovery download: 100 where 300 are held
    expect((await heldIds(db)).length).toBe(300);
    expect(await legVerdict(db, "orders")).not.toBe("yes");   // …and not served on the old rows either
    for (let i = 0; i < 4 && (await heldIds(db)).length !== 100; i += 1) { c.advance(HOUR + 1); await e.runPass(); }
    expect((await heldIds(db)).length).toBe(100);
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("…but two recovery downloads that DISAGREE are not believed", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(300) });
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(25 * HOUR); await e.runPass();
    c.advance(HOUR + 1); await e.runPass();
    for (let i = 101; i <= 300; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    w.rules.ordersBoundTo = SHOP;
    c.advance(6 * HOUR + 1); await e.runPass();
    c.advance(60_000); await e.runPass();
    for (let i = 91; i <= 100; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);   // 90 this time: not the same count
    c.advance(HOUR + 1); await e.runPass();
    expect((await heldIds(db)).length).toBe(300);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
  });

  test("ANOTHER TAB'S FEED applies a change while this walk is reading: the swap does not put the older row back", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readScopedKeyPage;
    let done = false;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);      // this walk has read "002" as it WAS
      if (!done && opts?.limit > 1) {
        done = true;
        // …then the order changes, one is added and one removed; the other
        // tab's feed applies all three and moves the SHARED cursor past them.
        change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
        change(w, "NEW", { id: "NEW", destShop: SHOP, status: "placed" }, c.now());
        change(w, "004", null, c.now());
        const keys = Object.keys(w.tree[CHANGES_ROOT]).sort();
        await db.setMeta(FEED_CURSOR_META, keys[keys.length - 1]);
      }
      return page;
    };
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: true, replayed: 3 });
    expect((await db.get(ORDERS.store, "002")).status).toBe("ready");
    expect(await heldIds(db)).toEqual(shopIds(w.tree).sort());
    expect(await db.get(ORDERS.store, "004")).toBeUndefined();
    const marker = await db.getMeta(`${SETUP_META_PREFIX}orders`);
    expect(marker.rows).toBe((await heldIds(db)).length);
    expect(await legVerdict(db, "orders")).toBe("yes");
  });

  test("a quiet walk replays nothing and costs one empty page of the change log", async () => {
    const { w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: true });
    expect(report.rewalked[0].replayed).toBeUndefined();
    expect(w.calls.readScopedRow.length).toBe(0);
  });
});

// ─── ROUND SIX (architect review of PR #1064) ────────────────────────────────
describe("a key repair that began as one account is fenced like every other write", () => {
  test("an admin's key repair in flight when a shop's staff sign in writes nothing and recreates no marker", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null });
    const c = clock(START);
    const account = { shop: null };
    const e = engineWithAccount(db, w, c, account);
    await e.applyLegScopes();
    await e.runSetup();
    const heldBefore = (await heldIds(db)).length;
    expect(heldBefore).toBeGreaterThan(0);
    w.write("orders/NEWX", { id: "NEWX", destShop: "concrete", status: "placed" });   // the repair has one row to add
    const fired = atTheWrite(db, "putPage", async () => {
      account.shop = SHOP; w.rules.ordersBoundTo = SHOP; await e.applyLegScopes();
    }, { when: () => true });
    const res = await e.reconcileLegKeys(ORDERS);
    expect(fired()).toBe(true);
    expect(res).toBeNull();
    expect(await heldIds(db)).toEqual([]);                                          // shop X's store holds no admin-rights row
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeUndefined();         // so a fresh download is owed
    expect(await e.heldScopeValue("orders")).toBe(SHOP);
  });

  test("the repair reads each row for the scope it began with, not the one current when the row is asked for", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null });
    const c = clock(START);
    const account = { shop: null };
    const e = engineWithAccount(db, w, c, account);
    await e.applyLegScopes();
    await e.runSetup();
    w.write("orders/NEWX", { id: "NEWX", destShop: "concrete" });
    const real = w.adapter.readPath;
    w.adapter.readPath = async (path, opts) => { account.shop = SHOP; return real(path, opts); };
    await e.reconcileLegKeys(ORDERS).catch(() => {});
    expect(w.calls.readScopedRow.length).toBe(0);
  });
});

describe("round six, the nits", () => {
  test("a busy shop recovers: counts within 3 rows or 2% confirm each other; further apart ones do not", async () => {
    const { sameShrinkCount } = await import("../sync");
    expect(sameShrinkCount(100, 100)).toBe(true);
    expect(sameShrinkCount(100, 103)).toBe(true);
    expect(sameShrinkCount(60, 63)).toBe(true);                // the 3-row floor, from 50 rows up
    expect(sameShrinkCount(60, 64)).toBe(false);
    expect(sameShrinkCount(2, 4)).toBe(false);                 // below 50 two DIFFERENT short reads never confirm each other
    expect(sameShrinkCount(10, 13)).toBe(false);
    expect(sameShrinkCount(20, 20)).toBe(true);
    expect(sameShrinkCount(100, 104)).toBe(false);
    expect(sameShrinkCount(1000, 1020)).toBe(true);
    expect(sameShrinkCount(1000, 1022)).toBe(false);
    expect(sameShrinkCount(undefined, 5)).toBe(false);
  });

  test("two walks reading 100 then 102 where 300 are held are believed (a shop that added two orders between them)", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(300), ticking: true });
    for (let i = 101; i <= 300; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank" });
    w.write("orders/9001", { id: "9001", destShop: SHOP });
    w.write("orders/9002", { id: "9002", destShop: SHOP });
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: true });
    expect((await heldIds(db)).length).toBe(102);
  });

  test("a replay that overflows marks the copy for another walk ONCE a day, and that mark survives the next walk's commit", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readKeyPage;
    // After the swap, the change log is endless and strictly ordered: every
    // read answers a WHOLE page of keys strictly after the cursor it is given.
    let swapped = false;
    let replayPages = 0;
    const realReplace = db.replaceAll.bind(db);
    db.replaceAll = async (...a) => { const r = await realReplace(...a); swapped = true; return r; };
    const pageAfter = (after) => {
      const m = new Map();
      const start = after === null ? 0 : Number(String(after).slice(1)) + 1;
      for (let i = start; i < start + 500; i += 1) m.set(`k${String(i).padStart(9, "0")}`, { n: "orders", k: "001" });
      return m;
    };
    w.adapter.readKeyPage = async (path, opts) => {
      if (path !== CHANGES_ROOT || !swapped) return real(path, opts);
      replayPages += 1;
      return pageAfter(opts.after ?? null);
    };
    await e.runPass();
    expect(replayPages).toBe(4);                                // the four-page limit was REACHED, not a stuck-cursor exit
    swapped = false;
    const first = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(first.dirty).toBe(true);
    expect(Number.isFinite(first.replayOverflowAt)).toBe(true);
    // The owed walk runs, overflows again, and does NOT mark the copy a third time.
    c.advance(60_000);
    replayPages = 0;
    await e.runPass();
    expect(replayPages).toBe(4);
    const second = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(second.dirty).not.toBe(true);
    expect(second.replayOverflowAt).toBe(first.replayOverflowAt);
  });
});

// ─── ROUND SEVEN (CodeRabbit on f8eda8c8, architect re-review) ───────────────
describe("the replay after a re-walk's swap is safe against another tab and against an interruption", () => {
  test("a feed write lands between the replay's read and its commit → the replay does not put its older row over it", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readScopedKeyPage;
    let done = false;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      if (!done && opts?.limit > 1) {
        done = true;
        change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());      // the replay will read "ready"…
        const keys = Object.keys(w.tree[CHANGES_ROOT]).sort();
        await db.setMeta(FEED_CURSOR_META, keys[keys.length - 1]);
      }
      return page;
    };
    const realRow = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async (...a) => {
      const v = await realRow(...a);
      // …and another tab's feed applies a NEWER value and moves the cursor, after that read, before the commit.
      await db.putPage(ORDERS.store, [{ key: "002", value: { id: "002", destShop: SHOP, status: "collected" } }]);
      return v;
    };
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: true });
    expect((await db.get(ORDERS.store, "002")).status).toBe("collected");              // theirs stands
  });

  test("an interruption between the swap and the replay leaves a walk OWED, durably; the next pass walks again and clears it", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readKeyPage;
    let swapped = false;
    const realReplace = db.replaceAll.bind(db);
    db.replaceAll = async (...a) => { const r = await realReplace(...a); swapped = true; return r; };
    let reachedReplay;
    const checkpoint = new Promise((r) => { reachedReplay = r; });
    w.adapter.readKeyPage = (path, opts) => {
      if (path === CHANGES_ROOT && swapped) { reachedReplay(); return new Promise(() => {}); }     // the tab closes right after the swap
      return real(path, opts);
    };
    e.runPass();                                                // never settles
    await checkpoint;                                           // the swap has committed and the replay has begun
    const owed = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(owed).toMatchObject({ dirty: true, replayOwed: true, dirtyTried: false });
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).rewalkedAt).toBeTruthy();   // the swap itself had landed

    // A fresh engine on the same database (the tab reopened): the walk is owed inside the day-long wait.
    w.adapter.readKeyPage = real; db.replaceAll = realReplace;
    const account = { shop: SHOP };
    const e2 = engineWithAccount(db, w, c, account);
    c.advance(60_000);
    const starts = scopedWalkStarts(w);
    expect((await e2.runPass()).rewalked?.[0]).toMatchObject({ ok: true });
    expect(scopedWalkStarts(w)).toBe(starts + 1);
    expect(await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).toEqual({});
  });

  test("a replay that FAILED to read does not spend the once-a-day overflow allowance", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readKeyPage;
    w.adapter.readKeyPage = async (path, opts) => { if (path === CHANGES_ROOT) throw new Error("timeout"); return real(path, opts); };
    await e.runPass();
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.dirty).toBe(true);                                // the walk stays owed
    expect(st.replayOverflowAt).toBeUndefined();                // and nothing was counted as an overflow
  });
});

describe("a shop whose orders were all archived while a refusal skipped the deletions", () => {
  async function refusedThenEmpty() {
    const t = await shopTablet({ orders: book(300) });
    t.w.rules.ordersBoundTo = "some-other-shop";
    t.c.advance(25 * HOUR); await t.e.runPass();
    t.c.advance(HOUR + 1); await t.e.runPass();
    for (let i = 1; i <= 300; i += 1) t.w.write(`orders/${String(i).padStart(4, "0")}`, null);
    t.w.rules.ordersBoundTo = SHOP;
    t.c.advance(6 * HOUR + 1); await t.e.runPass();             // the probe answers: restored
    return t;
  }

  test("zero is believed on the SECOND online download, at least ten minutes after the first — and served empty", async () => {
    const { db, c, e } = await refusedThenEmpty();
    c.advance(60_000); await e.runPass();
    expect((await heldIds(db)).length).toBe(300);               // first zero: not believed
    expect(await legVerdict(db, "orders")).not.toBe("yes");
    c.advance(2 * 60_000); await e.runPass();
    expect((await heldIds(db)).length).toBe(300);               // too soon after the first
    c.advance(11 * 60_000); await e.runPass();
    expect(await heldIds(db)).toEqual([]);
    expect(await legVerdict(db, "orders")).toBe("yes");
    expect((await db.getMeta(`${SETUP_META_PREFIX}orders`)).scope).toBe(scopeTag("destShop", SHOP));
  });

  test("two zero downloads a MINUTE apart do not confirm each other (asked directly, past the back-off)", async () => {
    const { db, c, e } = await refusedThenEmpty();
    c.advance(60_000);
    await expect(e.downloadSnapshotLeg(ORDERS)).rejects.toThrow();
    c.advance(60_000);
    await expect(e.downloadSnapshotLeg(ORDERS)).rejects.toThrow();
    expect((await heldIds(db)).length).toBe(300);
    c.advance(11 * 60_000);
    await e.downloadSnapshotLeg(ORDERS);
    expect(await heldIds(db)).toEqual([]);
  });

  test("an OFFLINE empty read is never one of the two", async () => {
    const state = { online: true };
    const { db, c, e } = await (async () => {
      const t = await shopTablet({ orders: book(300), opts: { isOnline: () => state.online } });
      t.w.rules.ordersBoundTo = "some-other-shop";
      t.c.advance(25 * HOUR); await t.e.runPass();
      t.c.advance(HOUR + 1); await t.e.runPass();
      for (let i = 1; i <= 300; i += 1) t.w.write(`orders/${String(i).padStart(4, "0")}`, null);
      t.w.rules.ordersBoundTo = SHOP;
      t.c.advance(6 * HOUR + 1); await t.e.runPass();
      return t;
    })();
    state.online = false;
    for (let i = 0; i < 3; i += 1) { c.advance(HOUR); await e.runPass(); }
    state.online = true;
    c.advance(HOUR); await e.runPass();                         // the first ONLINE zero
    expect((await heldIds(db)).length).toBe(300);
  });

  test("a copy that is SERVED is never emptied by one download's zero (unchanged)", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(300) });
    for (let i = 1; i <= 300; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "empty" });
    expect((await heldIds(db)).length).toBe(300);
  });
});

describe("a small shop's two different short reads do not confirm each other", () => {
  test("20 held; walks of 2 then 4 → still 20", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(20), ticking: true });
    for (let i = 3; i <= 20; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c.advance(25 * HOUR);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank" });
    w.write("orders/0003", { id: "0003", destShop: SHOP }); w.write("orders/0004", { id: "0004", destShop: SHOP });
    c.advance(HOUR + 1);
    expect((await e.runPass()).rewalked?.[0]).toMatchObject({ ok: false, why: "shrank" });
    expect((await heldIds(db)).length).toBe(20);
  });
});

describe("a parked marker is written back only if it is still the one the repair read", () => {
  test("staff sign in during the key read → the old marker is NOT written over the new account's empty copy", async () => {
    const db = await freshMirrorDb();
    const w = world({ bound: null });
    const c = clock(START);
    const account = { shop: null };
    const e = engineWithAccount(db, w, c, account);
    await e.applyLegScopes();
    await e.runSetup();
    const marker = await db.getMeta(`${SETUP_META_PREFIX}orders`);
    await db.setMeta(`${SETUP_META_PREFIX}orders`, { ...marker, censusRefused: 5 });    // parked by a census
    const real = w.adapter.shallowKeys;
    w.adapter.shallowKeys = async (path) => {
      const keys = await real(path);
      if (path === "orders" && account.shop === null) { account.shop = SHOP; w.rules.ordersBoundTo = SHOP; await e.applyLegScopes(); }
      return keys;
    };
    await e.repairOneLeg({ feedCaughtUp: true });
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeUndefined();             // nothing parks shop X's copy
    expect(await heldIds(db)).toEqual([]);
    expect(await e.heldScopeValue("orders")).toBe(SHOP);
  });
});

// ─── ROUND EIGHT (CodeRabbit on c98b615c) ────────────────────────────────────
describe("the fake database itself", () => {
  test("a wrong-shop scoped read is refused for \"orders\" and \"/orders\" alike", async () => {
    const w = world();
    for (const path of ["orders", "/orders"]) {
      await expect(w.adapter.readScopedRow(path, "destShop", "concrete", "002")).rejects.toThrow(/permission_denied/);
      await expect(w.adapter.readScopedKeyPage(path, "destShop", "concrete", {})).rejects.toThrow(/permission_denied/);
    }
  });
  test("an array read back keeps its numeric keys: [a, null, b] has b at index 2", async () => {
    const w = world({ orders: { "001": { id: "001", destShop: SHOP, lines: ["a", null, "b"] } } });
    const row = await w.adapter.readScopedRow("orders", "destShop", SHOP, "001");
    expect(row.lines[2]).toBe("b");
    expect(row.lines[1]).toBeUndefined();
    const page = await w.adapter.readScopedKeyPage("orders", "destShop", SHOP, {});
    expect(page.get("001").lines[2]).toBe("b");
    const empty = world({ orders: { "001": { id: "001", destShop: SHOP, lines: [] } } });
    expect((await empty.adapter.readScopedRow("orders", "destShop", SHOP, "001")).lines).toBeUndefined();
  });
});

describe("a setup download's zero is never believed over a held copy on one read", () => {
  test("20 held and VOUCHED, one online empty answer: the download rejects, the rows and the vouch stay", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(20) });
    for (let i = 1; i <= 20; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    c.advance(HOUR);
    await expect(e.downloadSnapshotLeg(ORDERS)).rejects.toThrow();
    expect((await heldIds(db)).length).toBe(20);
    expect(await legVerdict(db, "orders")).toBe("yes");
    c.advance(HOUR);
    await expect(e.downloadSnapshotLeg(ORDERS)).rejects.toThrow();     // and not on the second either: it is served
    expect((await heldIds(db)).length).toBe(20);
  });

  test("a FRESH shop (nothing held) finishes setup on its first empty read", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: {} });
    const e = engineFor(db, w, clock(START), SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    expect((await e.setupState()).legs.find((l) => l.leg === "orders").ready).toBe(true);
    expect(await heldIds(db)).toEqual([]);
  });

  test("an UNVOUCHED 20-row copy needs two online zeros ten minutes apart (the 25-row allowance does not apply to zero)", async () => {
    const { db, w, c, e } = await shopTablet({ orders: book(20) });
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(25 * HOUR); await e.runPass();
    c.advance(HOUR + 1); await e.runPass();
    for (let i = 1; i <= 20; i += 1) w.write(`orders/${String(i).padStart(4, "0")}`, null);
    w.rules.ordersBoundTo = SHOP;
    c.advance(6 * HOUR + 1); await e.runPass();
    await expect(e.downloadSnapshotLeg(ORDERS)).rejects.toThrow();
    expect((await heldIds(db)).length).toBe(20);
    c.advance(11 * 60_000);
    await e.downloadSnapshotLeg(ORDERS);
    expect(await heldIds(db)).toEqual([]);
  });
});

describe("a feed page fenced after an earlier store committed", () => {
  test("the stock row it wrote is REPORTED (paths, counts), the cursor is not moved", async () => {
    const { db, w, c, e, account } = await shopTablet();
    const cursor = await db.getMeta(FEED_CURSOR_META);
    c.advance(60_000);
    w.write("products/p1", { id: "p1", name: "Nike Air 2", price: 1300 });
    w.write(`${CHANGES_ROOT}/${pushKeyForMs(c.now(), "000000000000")}`, { n: "products", k: "p1" });
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    const fired = atTheWrite(db, "putPage", async () => { account.shop = "concrete"; await e.applyLegScopes(); });
    const report = await e.runPass();
    expect(fired()).toBe(true);
    expect(report.feed).toMatchObject({ skipped: "scope-changed", applied: 1 });
    expect(report.feed.paths).toEqual(["products/p1"]);
    expect(await db.getMeta(FEED_CURSOR_META)).toEqual(cursor);
    expect((await db.get("products", "p1")).name).toBe("Nike Air 2");
  });
});

describe("a refused feed row's repair obligation is recorded with ITS page, not after the loop", () => {
  test("page one skips a refused order, page two times out → the miss is still recorded", async () => {
    const { db, w, c, e } = await shopTablet();
    c.advance(60_000);
    // 500 change records: a whole first page, the first of them for a row the rule refuses.
    for (let i = 0; i < 500; i += 1) {
      w.write(`${CHANGES_ROOT}/${pushKeyForMs(c.now(), String(100000 + i))}`, { n: "orders", k: i === 0 ? "REFUSED" : "001" });
    }
    w.write(`${CHANGES_ROOT}/${pushKeyForMs(c.now() + 1, "999999")}`, { n: "orders", k: "001" });
    const realRow = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async (path, field, value, key) => { if (key === "REFUSED") throw denied(); return realRow(path, field, value, key); };
    const realPage = w.adapter.readKeyPage;
    let feedReads = 0;
    w.adapter.readKeyPage = async (path, opts) => {
      if (path === CHANGES_ROOT) { feedReads += 1; if (feedReads === 2) throw new Error("timeout"); }
      return realPage(path, opts);
    };
    const report = await e.runPass();
    expect(report.errors.some((x) => x.where === "feed")).toBe(true);
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.dirty).toBe(true);
  });
});

describe("a refusal's metadata is fenced to the copy that was refused", () => {
  test("shop A's second confirmed refusal lands as shop B's scope reset runs → nothing is written to B's copy", async () => {
    const { db, w, c, e, account } = await shopTablet();
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(25 * HOUR); await e.runPass();                            // strike one
    c.advance(HOUR + 1);
    const fired = atTheWrite(db, "putPage", async () => {
      account.shop = "concrete"; w.rules.ordersBoundTo = "concrete"; await e.applyLegScopes();
    }, { when: () => true });
    const report = await e.runPass();
    expect(fired()).toBe(true);
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "scope-changed" });
    expect(await db.getMeta(`${SETUP_META_PREFIX}orders`)).toBeUndefined();          // no notPermitted marker on B's copy
    expect((await getLegHealth(db, "orders")).reason).not.toBe("not-permitted");
    expect(await e.heldScopeValue("orders")).toBe("concrete");
  });
});

describe("a re-walk's swap keeps a miss another tab recorded while it was reading", () => {
  test("a miss noted while the walk waits for the key list survives the swap and the replay", async () => {
    const { db, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = db.getAllKeys.bind(db);
    let noted = false;
    db.getAllKeys = async (store, ...rest) => {
      if (store === ORDERS.store && !noted) {
        noted = true;
        await db.setMeta(`${SCOPED_STATE_META_PREFIX}orders`, { dirty: true, dirtyAt: c.now(), dirtyTried: false });   // another tab's miss
      }
      return real(store, ...rest);
    };
    const report = await e.runPass();
    expect(report.rewalked?.[0]).toMatchObject({ ok: true });
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.dirty).toBe(true);                                         // not cleared with the replay obligation
    expect(st.replayOwed).toBeUndefined();
  });
});

describe("a replay cannot resurrect an order a newer feed delete removed", () => {
  test("K is absent from the swap, the replay reads it, another tab deletes it and moves the cursor → K is not inserted, and a walk stays owed", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readScopedKeyPage;
    let done = false;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      if (!done && opts?.limit > 1) {
        done = true;
        change(w, "KKK", { id: "KKK", destShop: SHOP, status: "placed" }, c.now());   // created after the walk read
      }
      return page;
    };
    const realRow = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async (...a) => {
      const v = await realRow(...a);
      // another tab's feed processes KKK's DELETE and moves the shared cursor
      await db.setMeta(FEED_CURSOR_META, "zzzzzzzzzzzzzzzzzzzz");
      return v;
    };
    await e.runPass();
    expect(await db.get(ORDERS.store, "KKK")).toBeUndefined();
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.dirty).toBe(true);                                         // the walk is still owed
  });

  test("with no feed write in between, a new order missing from the swap IS inserted", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readScopedKeyPage;
    let done = false;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      if (!done && opts?.limit > 1) { done = true; change(w, "KKK", { id: "KKK", destShop: SHOP, status: "placed" }, c.now()); }
      return page;
    };
    await e.runPass();
    expect((await db.get(ORDERS.store, "KKK")).status).toBe("placed");
    expect(await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`)).toEqual({});
  });
});

// ─── ROUND NINE (final review) ───────────────────────────────────────────────
describe("two callers in the same tick never run the same leg twice", () => {
  test("two setups fired together download the shop's orders ONCE", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: book(30) });
    const e = engineFor(db, w, clock(START), SHOP);
    await e.applyLegScopes();
    await Promise.all([e.runSetup(), e.runSetup()]);
    expect(scopedWalkStarts(w)).toBe(1);
    expect((await heldIds(db)).length).toBe(30);
  });

  test("two repairs reaching the same missing leg in one tick (the setup panel's and a background pass's) download it ONCE", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: book(30) });
    const e = engineFor(db, w, clock(START), SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    await db.deleteMetaMany([`${SETUP_META_PREFIX}orders`]);       // orders is the one leg missing its marker
    const before = scopedWalkStarts(w);
    await Promise.all([e.repairOneLeg({ feedCaughtUp: true }), e.repairOneLeg({ feedCaughtUp: true })]);
    expect(scopedWalkStarts(w)).toBe(before + 1);
  });

  test("an attempt whose fence cannot be captured fails like any other and leaves nothing in flight", async () => {
    const db = await freshMirrorDb();
    const w = world({ orders: book(30) });
    const e = engineFor(db, w, clock(START), SHOP);
    await e.applyLegScopes();
    const real = db.getMeta.bind(db);
    let broke = true;
    db.getMeta = async (k) => { if (broke && k === `${LEG_SCOPE_META_PREFIX}orders`) throw new Error("disk"); return real(k); };
    await e.runSetup().catch(() => {});
    expect((await heldIds(db)).length).toBe(0);
    broke = false;
    db.getMeta = real;
    await e.runPass();                                          // a later attempt is not blocked by a stale in-flight entry
    await e.runPass();
    expect((await e.setupState()).legs.find((l) => l.leg === "orders")).toBeTruthy();
  });

  test("two passes fired together walk a due copy ONCE", async () => {
    const { w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const starts = scopedWalkStarts(w);
    await Promise.all([e.runPass(), e.runPass()]);
    expect(scopedWalkStarts(w)).toBe(starts + 1);
  });

  test("a cursor-skipped replay spends the once-a-day overflow allowance", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const real = w.adapter.readScopedKeyPage;
    let done = false;
    w.adapter.readScopedKeyPage = async (path, field, value, opts) => {
      const page = await real(path, field, value, opts);
      if (!done && opts?.limit > 1) { done = true; change(w, "KKK", { id: "KKK", destShop: SHOP }, c.now()); }
      return page;
    };
    const realRow = w.adapter.readScopedRow;
    w.adapter.readScopedRow = async (...a) => { const v = await realRow(...a); await db.setMeta(FEED_CURSOR_META, "zzzzzzzzzzzzzzzzzzzz"); return v; };
    await e.runPass();
    const st = await db.getMeta(`${SCOPED_STATE_META_PREFIX}orders`);
    expect(st.dirty).toBe(true);
    expect(Number.isFinite(st.replayOverflowAt)).toBe(true);
  });

  test("a caller reaching the leg while a re-walk's reservation is held reads 'not attempted' (null): repairOneLeg moves on and runSetup reports the leg incomplete, neither throws a TypeError", async () => {
    const { db, w, c, e } = await shopTablet({ ticking: true });
    c.advance(31 * HOUR);
    const realGet = db.getMeta.bind(db);
    let stall = true;
    let entered;
    const reached = new Promise((r) => { entered = r; });
    let open;
    const gate = new Promise((r) => { open = r; });
    // The re-walk has reserved the leg and is reading the meta store; hold it there.
    db.getMeta = async (k) => {
      // Only the read the RE-WALK's own checks make, i.e. while it holds the reservation.
      if (stall && k === `${SCOPED_STATE_META_PREFIX}orders` && new Error().stack.includes("rewalkScopedLegs")) { stall = false; entered(); await gate; }
      return realGet(k);
    };
    const pass = e.runPass();
    await reached;
    await db.deleteMetaMany([`${SETUP_META_PREFIX}orders`]);       // so the repair and the setup both want to download orders
    const repair = e.repairOneLeg({ feedCaughtUp: true });
    const setup = e.runSetup();
    // Let both reach attemptLeg(orders) and join the reservation (they cannot finish: the re-walk is held).
    await new Promise((r) => setTimeout(r, 150));
    open();
    await pass;
    const results = await Promise.allSettled([repair, setup]);
    // The repair simply moves on; the setup reports the leg as not done THIS time (its designed answer
    // for a leg that was not attempted) — never a TypeError from reading `rows` off undefined.
    expect(results[0].status).toBe("fulfilled");
    expect(results[1].status).toBe("rejected");
    expect(results[1].reason.name).toBe("MirrorSetupIncompleteError");
    expect(results[1].reason.failedLegs).toEqual([{ leg: "orders", reason: "backing-off" }]);
    expect(w.calls.readScopedKeyPage.length).toBeGreaterThan(0);
  });
});

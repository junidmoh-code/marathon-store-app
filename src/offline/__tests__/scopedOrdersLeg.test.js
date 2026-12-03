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
    expect(report.rewalked?.[0]).toMatchObject({ ok: false, why: "shrank" });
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

  test("refused in the middle of a working day (the change feed): the same word", async () => {
    const db = await freshMirrorDb();
    const w = world();
    const c = clock(START);
    const e = engineFor(db, w, c, SHOP);
    await e.applyLegScopes();
    await e.runSetup();
    w.rules.ordersBoundTo = "some-other-shop";
    c.advance(60_000);
    change(w, "002", { id: "002", destShop: SHOP, status: "ready" }, c.now());
    await e.runPass();
    expect((await getLegHealth(db, "orders")).detail.startsWith("scoped-read-refused")).toBe(true);
    expect(await legVerdict(db, "orders")).not.toBe("yes");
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

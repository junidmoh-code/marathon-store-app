// S32 — stock arriving at a hub raises a display request for the walls it serves.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { handleArrival, openIndexUpdates, syncOpenIndex, saDayKey } = require("../displayOnArrival/displayOnArrival.js");
const S = require("../displayOnArrival/shared.generated.cjs");
const { normalizeNetwork, storesServedBy } = require("../lib/network-registry.cjs");

const REG = normalizeNetwork(null);
const NOW = Date.parse("2026-12-08T10:00:00Z");

function fakeDb(seed) {
  const root = JSON.parse(JSON.stringify(seed));
  const parts = (p) => p.split("/").filter(Boolean);
  const get = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root) ?? null;
  const set = (p, v) => { const ks = parts(p); let o = root; for (const k of ks.slice(0, -1)) o = o[k] ??= {}; if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = JSON.parse(JSON.stringify(v)); };
  return {
    root,
    ref(p = "") {
      return {
        once: async () => ({ val: () => get(p) }),
        set: async (v) => set(p, v),
        update: async (u) => { for (const [k, v] of Object.entries(u)) set(p ? `${p}/${k}` : k, v); },
        // Admin SDK shape: a NULL guess first, re-run with the real value if wrong.
        transaction: async (fn) => {
          const real = get(p); let nv = fn(null); if (real !== null) nv = fn(real);
          if (nv === undefined) return { committed: false, snapshot: { val: () => get(p) } };
          set(p, nv); return { committed: true, snapshot: { val: () => get(p) } };
        },
      };
    },
  };
}

const SHOE = { name: "Nike Dunk Low Panda", categoryKey: "sneakers", photoUrl: "https://x/p.jpg" };
const seed = (extra = {}) => ({ products: { p1: SHOE, bag: { name: "Paper bag", categoryKey: "bags" } }, ...extra });
const ARRIVAL = { type: "transfer_in", productId: "p1", size: "8", qty: 2, from: "in_transit", to: "hub1", ts: "2026-12-08T10:00:00Z" };
const orders = (db) => Object.values(db.root.orders || {});

test("the code's hub → shop map", () => {
  assert.deepEqual(storesServedBy(REG, "hub1"), storesServedBy(REG, "hub2"));
  assert.ok(storesServedBy(REG, "hub3").length > 0);
});

test("arrival at a hub with a depleted display raises ONE wall-walk request per served shop", async () => {
  const shops = storesServedBy(REG, "hub1");
  const db = fakeDb(seed({ settings: { displayRows: { [shops[0]]: { p1: { r1: { status: "closed", closeReason: "sold", sizeKey: "8" } } } } } }));
  const r = await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  const raised = r.out.filter((o) => o.raised);
  assert.equal(raised.length, shops.length);
  for (const o of orders(db)) {
    assert.equal(o.status, "display_request");
    assert.equal(o.requestDisplayPartner, true);
    assert.equal(o.displayRefillHub, "hub1");
    assert.equal(o.size, null, "the picker chooses the size");
    assert.equal(o.autoRaisedFromMovement, "mv1");
  }
  assert.equal(Object.keys(db.root.display_requests_auto).length, shops.length);
  assert.equal(db.root.display_requests_auto[`mv1_${shops[0]}`].movementId, "mv1");
});

test("a display already standing raises nothing for that shop", async () => {
  const shops = storesServedBy(REG, "hub1");
  const rows = {}; for (const s of shops) rows[s] = { p1: { r1: { status: "open", sizeKey: "8" } } };
  const db = fakeDb(seed({ settings: { displayRows: rows } }));
  const r = await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  assert.ok(r.out.every((o) => o.skip === "display_standing"));
  assert.equal(orders(db).length, 0);
});

test("an open display request already there raises nothing", async () => {
  const shops = storesServedBy(REG, "hub1");
  const o = { productId: "p1", destShop: shops[0], requestDisplayPartner: true, status: "display_request", displayRefillScheduledAt: "2026-12-08T09:00:00Z", displayRefillStatus: null };
  const db = fakeDb(seed({ orders: { "042": o }, display_requests_open: { [shops[0]]: { p1: { "042": true } } } }));
  const r = await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  assert.equal(r.out.find((x) => x.store === shops[0]).skip, "request_open");
  assert.equal(orders(db).length, 1 + (shops.length - 1));
});

test("a burst of arrivals for one shoe raises one request per shop, and a retried event none", async () => {
  const db = fakeDb(seed());
  const shops = storesServedBy(REG, "hub1");
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW + 1000 });
  await handleArrival(db, "mv2", { ...ARRIVAL, size: "9" }, { registry: REG, nowMs: NOW + 5 * 60_000 });
  assert.equal(orders(db).length, shops.length);
});

test("sales, counts, refill bookkeeping, stock leaving the hub, Central arrivals and non-sneakers raise nothing", async () => {
  for (const m of [
    { ...ARRIVAL, type: "sold", from: "marathon-pe", to: null },
    { ...ARRIVAL, type: "adjustment", from: null, reason: "stock-take" },
    { ...ARRIVAL, type: "received", from: null, reason: "hub2_refill_uncounted" }, // names another hub
    { ...ARRIVAL, type: "transfer_out", from: "central", to: "in_transit" },
    { ...ARRIVAL, type: "transfer_out", from: "hub1", to: "hub1" },
    { ...ARRIVAL, type: "received", from: null, reason: "display_registration" },
    { ...ARRIVAL, type: "transfer_out", from: "hub1", to: "in_transit" },
    { ...ARRIVAL, to: "central" },
    { ...ARRIVAL, to: "marathon-pe" },
    { ...ARRIVAL, productId: "bag" },
  ]) {
    const db = fakeDb(seed());
    const r = await handleArrival(db, "mvx", m, { registry: REG, nowMs: NOW });
    assert.ok(r.skip, JSON.stringify(m));
    assert.equal(orders(db).length, 0, JSON.stringify(m));
  }
});

test("a supplier receipt INTO a hub counts as an arrival", async () => {
  const db = fakeDb(seed());
  const r = await handleArrival(db, "mv9", { ...ARRIVAL, type: "received", from: null, to: "hub3" }, { registry: REG, nowMs: NOW });
  assert.equal(r.hub, "hub3");
  assert.equal(orders(db).length, storesServedBy(REG, "hub3").length);
});

test("the open-request index follows every order write", () => {
  const open = { productId: "p1", destShop: "trophy", requestDisplayPartner: true, status: "display_request", displayRefillScheduledAt: "x", displayRefillStatus: null };
  assert.deepEqual(openIndexUpdates("042", null, open), { "display_requests_open/trophy/p1/042": true });
  assert.deepEqual(openIndexUpdates("042", open, { ...open, displayRefillStatus: "refilled" }), { "display_requests_open/trophy/p1/042": null });
  assert.equal(openIndexUpdates("042", open, { ...open, updatedAt: "y" }), null);
  assert.equal(openIndexUpdates("043", null, { productId: "p1", destShop: "trophy", status: "incoming" }), null);
});

test("a DIRECT send into a hub (transfer_out central → hub) and an uncounted refill both count as arrivals", async () => {
  for (const m of [
    { ...ARRIVAL, type: "transfer_out", from: "central", to: "hub1" },
    { ...ARRIVAL, type: "transfer_out", from: "hub2", to: "hub1" },
    { ...ARRIVAL, type: "received", from: null, reason: "hub1_refill_uncounted" },
  ]) {
    const db = fakeDb(seed());
    const r = await handleArrival(db, "mvd", m, { registry: REG, nowMs: NOW });
    assert.equal(r.hub, "hub1", JSON.stringify(m));
    assert.equal(orders(db).length, storesServedBy(REG, "hub1").length, JSON.stringify(m));
  }
});

test("a deactivated sneaker raises nothing", async () => {
  const s = seed(); s.products.p1 = { ...SHOE, deactivated: { at: 1 } };
  const db = fakeDb(s);
  assert.equal((await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW })).skip, "deactivated");
});

test("the server order IS the button's wallWalkOrder, plus two provenance fields", async () => {
  const db = fakeDb(seed());
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  const [id, o] = Object.entries(db.root.orders)[0];
  const expected = S.wallWalkOrder({ orderId: id, store: o.destShop, hub: "hub1", product: { ...SHOE, id: "p1" }, nowIso: new Date(NOW).toISOString(), by: null });
  const { raisedVia, autoRaisedFromMovement, raisedByEmail, ...rest } = o;
  assert.deepEqual(rest, expected);
  assert.equal(raisedVia, "arrival");
});

test("the day key matches the app's saTodayKey (0-based month) and a same-day number is never reused", async () => {
  assert.equal(saDayKey(Date.parse("2026-12-08T21:59:00Z")), "2026-11-8");
  assert.equal(saDayKey(Date.parse("2026-12-08T22:01:00Z")), "2026-11-9");
  const shops = storesServedBy(REG, "hub1");
  const day = saDayKey(NOW);
  const s = seed({ orderCounter: { day, counter: 41 }, orders: { "042": { createdAt: new Date(NOW - 60_000).toISOString(), status: "incoming", productId: "x" } } });
  // a store with its own prefix draws elsewhere; the shared counter is the risk
  const db = fakeDb(s);
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  assert.equal(db.root.orders["042"].status, "incoming", "today's customer order untouched");
  assert.equal(orders(db).length, 1 + shops.length);
});

test("the open index is written from the order as it is now (key reuse, out-of-order events)", async () => {
  const open = { productId: "p1", destShop: "trophy", requestDisplayPartner: true, status: "display_request", displayRefillScheduledAt: "x", displayRefillStatus: null };
  // key 042 reused by an unrelated order: the stale entry goes
  let db = fakeDb({ orders: { "042": { productId: "zz", destShop: "trophy", status: "incoming" } }, display_requests_open: { trophy: { p1: { "042": true } } } });
  await syncOpenIndex(db, "042", open, db.root.orders["042"]);
  assert.equal(db.root.display_requests_open?.trophy?.p1?.["042"], undefined);
  // an event saying "closed" delivered after it was reopened: the index keeps it open
  db = fakeDb({ orders: { "043": open } });
  await syncOpenIndex(db, "043", open, { ...open, displayRefillStatus: "refilled" });
  assert.equal(db.root.display_requests_open.trophy.p1["043"], true);
});

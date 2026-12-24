// S32 — stock arriving at a hub raises a display request for the walls it serves.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { crossesSides, handleArrival, openIndexUpdates, syncOpenIndex, saDayKey, divisionOrder } = require("../displayOnArrival/displayOnArrival.js");
const S = require("../displayOnArrival/shared.generated.cjs");
const { normalizeNetwork } = require("../lib/network-registry.cjs");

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
const MARATHON = 2, CONCRETE = 1;

test("arrival at a hub raises ONE request for the division — no shop named, 'Display refill'", async () => {
  const db = fakeDb(seed({ settings: { displayRows: { trophy: { p1: { r1: { status: "closed", closeReason: "sold", sizeKey: "8" } } } } } }));
  const r = await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  assert.equal(r.raised, true);
  assert.equal(r.division, MARATHON);
  const os = orders(db);
  assert.equal(os.length, 1, "one per division, not one per shop");
  const o = os[0];
  assert.equal(o.destShop, null);
  assert.equal(o.displayDivision, MARATHON);
  assert.equal(o.customerName, "Display refill");
  assert.equal(o.status, "display_request");
  assert.equal(o.requestDisplayPartner, true);
  assert.equal(o.displayRefillHub, "hub1");
  assert.equal(o.size, null, "the picker chooses the size");
  assert.equal(db.root.display_requests_auto["mv1_division_2"].orderId, o.id);
  assert.equal(db.root.display_requests_open.division_2.p1[o.id], true);
});

test("Hub 3 arrivals raise for the Concrete division", async () => {
  const db = fakeDb(seed());
  const r = await handleArrival(db, "mv9", { ...ARRIVAL, type: "received", from: null, to: "hub3" }, { registry: REG, nowMs: NOW });
  assert.equal(r.division, CONCRETE);
  assert.equal(orders(db).length, 1);
});

test("a second arrival — same hub, or the division's other hub — does not stack", async () => {
  const db = fakeDb(seed());
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW + 1000 });
  await handleArrival(db, "mv2", { ...ARRIVAL, size: "9" }, { registry: REG, nowMs: NOW + 5 * 60_000 });
  await handleArrival(db, "mv3", { ...ARRIVAL, to: "hub2" }, { registry: REG, nowMs: NOW + 6 * 60_000 });
  assert.equal(orders(db).length, 1);
});

test("a display standing at EITHER shop of the division raises nothing", async () => {
  const db = fakeDb(seed({ settings: { displayRows: { trophy: { p1: { r1: { status: "open", sizeKey: "8" } } } } } }));
  const r = await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "display_standing");
  assert.equal(orders(db).length, 0);
});

test("an open request at either shop, or at the division, raises nothing", async () => {
  const open = { productId: "p1", destShop: "marathon-pe", requestDisplayPartner: true, status: "display_request", displayRefillScheduledAt: "2026-12-08T09:00:00Z", displayRefillStatus: null };
  let db = fakeDb(seed({ orders: { "042": open }, display_requests_open: { "marathon-pe": { p1: { "042": true } } } }));
  assert.equal((await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW })).skip, "request_open");
  const div = { ...open, destShop: null, displayDivision: MARATHON };
  db = fakeDb(seed({ orders: { "043": div }, display_requests_open: { division_2: { p1: { "043": true } } } }));
  assert.equal((await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW })).skip, "request_open");
  assert.equal(orders(db).length, 1);
});

test("sales, counts, refill bookkeeping for another hub, stock leaving the hub, Central/shop arrivals and non-sneakers raise nothing", async () => {
  for (const m of [
    { ...ARRIVAL, type: "sold", from: "marathon-pe", to: null },
    { ...ARRIVAL, type: "adjustment", from: null, reason: "stock-take" },
    { ...ARRIVAL, type: "received", from: null, reason: "hub2_refill_uncounted" },
    { ...ARRIVAL, type: "received", from: null, reason: "display_registration" },
    { ...ARRIVAL, type: "transfer_out", from: "hub1", to: "in_transit" },
    { ...ARRIVAL, type: "transfer_out", from: "central", to: "in_transit" },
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

test("direct sends into a hub and uncounted refills count as arrivals", async () => {
  for (const m of [
    { ...ARRIVAL, type: "transfer_out", from: "central", to: "hub1" },
    { ...ARRIVAL, type: "received", from: null, reason: "hub1_refill_uncounted" },
  ]) {
    const db = fakeDb(seed());
    const r = await handleArrival(db, "mvd", m, { registry: REG, nowMs: NOW });
    assert.equal(r.raised, true, JSON.stringify(m));
  }
});

test("a deactivated sneaker raises nothing", async () => {
  const s = seed(); s.products.p1 = { ...SHOE, deactivated: { at: 1 } };
  assert.equal((await handleArrival(fakeDb(s), "mv1", ARRIVAL, { registry: REG, nowMs: NOW })).skip, "deactivated");
});

test("the order is the button's wallWalkOrder with the shop taken off", async () => {
  const db = fakeDb(seed());
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  const [id, o] = Object.entries(db.root.orders)[0];
  assert.deepEqual(o, divisionOrder({ orderId: id, division: MARATHON, hub: "hub1", product: { ...SHOE, id: "p1" }, nowIso: new Date(NOW).toISOString(), movementId: "mv1" }));
  const base = S.wallWalkOrder({ orderId: id, store: null, hub: "hub1", product: { ...SHOE, id: "p1" }, nowIso: new Date(NOW).toISOString(), by: null });
  for (const k of ["status", "requestDisplayPartner", "displayRefillScheduledAt", "displayRefillHub", "wallWalk", "size"]) assert.deepEqual(o[k], base[k], k);
});

test("the day key matches the app's saTodayKey and a same-day number is never reused", async () => {
  assert.equal(saDayKey(Date.parse("2026-12-08T21:59:00Z")), "2026-11-8");
  assert.equal(saDayKey(Date.parse("2026-12-08T22:01:00Z")), "2026-11-9");
  const day = saDayKey(NOW);
  const db = fakeDb(seed({ orderCounter: { day, counter: 41 }, orders: { "042": { createdAt: new Date(NOW - 60_000).toISOString(), status: "incoming", productId: "x" } } }));
  await handleArrival(db, "mv1", ARRIVAL, { registry: REG, nowMs: NOW });
  assert.equal(db.root.orders["042"].status, "incoming", "today's customer order untouched");
  assert.equal(orders(db).length, 2);
});

test("the open index covers shop requests and division requests, from the order as it is now", async () => {
  const open = { productId: "p1", destShop: "trophy", requestDisplayPartner: true, status: "display_request", displayRefillScheduledAt: "x", displayRefillStatus: null };
  const M = "settings/displayRows_meta/openRequests";
  const entry = { open: true, at: null, due: "x", hub: null };
  assert.deepEqual(openIndexUpdates("042", null, open), { "display_requests_open/trophy/p1/042": true, [`${M}/trophy/p1/042`]: entry });
  assert.deepEqual(openIndexUpdates("044", null, { ...open, destShop: null, displayDivision: 1 }), { "display_requests_open/division_1/p1/044": true, [`${M}/division_1/p1/044`]: entry });
  // Closed: both copies go.
  assert.deepEqual(openIndexUpdates("042", open, { ...open, displayRefillStatus: "refilled" }), { "display_requests_open/trophy/p1/042": null, [`${M}/trophy/p1/042`]: null });
  let db = fakeDb({ orders: { "042": { productId: "zz", destShop: "trophy", status: "incoming" } }, display_requests_open: { trophy: { p1: { "042": true } } } });
  await syncOpenIndex(db, "042", open, db.root.orders["042"]);
  assert.equal(db.root.display_requests_open?.trophy?.p1?.["042"], undefined);
  db = fakeDb({ orders: { "043": open } });
  await syncOpenIndex(db, "043", open, { ...open, displayRefillStatus: "refilled" });
  assert.equal(db.root.display_requests_open.trophy.p1["043"], true);
});

test("syncOpenIndex: an unrelated order update writes nothing; a late 'closed' after a reopen keeps a DIVISION request open", async () => {
  let db = fakeDb({ orders: { "050": { productId: "x", destShop: "trophy", status: "incoming" } } });
  const u = await syncOpenIndex(db, "050", { productId: "x", destShop: "trophy", status: "incoming" }, db.root.orders["050"]);
  assert.deepEqual(u, {});
  assert.equal(db.root.display_requests_open, undefined);
  const div = { productId: "p1", destShop: null, displayDivision: 1, requestDisplayPartner: true, status: "display_request", displayRefillScheduledAt: "x", displayRefillStatus: null };
  db = fakeDb({ orders: { "051": div } });
  await syncOpenIndex(db, "051", div, { ...div, displayRefillStatus: "refilled" });
  assert.equal(db.root.display_requests_open.division_1.p1["051"], true);
  db.root.orders["051"] = { ...div, displayRefillStatus: "refilled" };
  await syncOpenIndex(db, "051", div, db.root.orders["051"]);
  assert.equal(db.root.display_requests_open?.division_1?.p1?.["051"], undefined);
});

test("S68: an order that closes while its entry is being written ends up closed in both copies", async () => {
  const open = { productId: "p1", destShop: null, displayDivision: 1, requestDisplayPartner: true, status: "display_request", displayRefillScheduledAt: "x", displayRefillStatus: null };
  const db = fakeDb({ orders: { "060": open } });
  const real = db.ref.bind(db);
  let closed = false;
  db.ref = (p) => {
    const r = real(p);
    if (p) return r;
    const update = r.update.bind(r);
    r.update = async (u) => {
      // The close lands (and its own event finishes) just before this write.
      if (!closed) { closed = true; db.root.orders["060"] = { ...open, displayRefillStatus: "refilled" }; }
      return update(u);
    };
    return r;
  };
  await syncOpenIndex(db, "060", null, open);
  assert.equal(db.root.display_requests_open?.division_1?.p1?.["060"], undefined);
  assert.equal(db.root.settings?.displayRows_meta?.openRequests?.division_1?.p1?.["060"], undefined);
});

// S78 (11:52 rule, replaces the 08:47 one) — stock that crosses sides asks for a display on the receiving side.
const OPEN_ROW = { status: "open", sizeKey: "8" };
const CROSS = [
  ["Hub 2 -> Hub 3", { ...ARRIVAL, type: "transfer_out", from: "hub2", to: "hub3" }, 1],      // Concrete division
  ["Hub 3 -> Hub 2", { ...ARRIVAL, type: "transfer_out", from: "hub3", to: "hub2" }, 2],      // Marathon division
  ["Hub 1 -> Hub 3", { ...ARRIVAL, type: "transfer_out", from: "hub1", to: "hub3" }, 1],
  ["Hub 3 -> Hub 1", { ...ARRIVAL, type: "transfer_out", from: "hub3", to: "hub1" }, 2],
  ["in-transit Hub 2 -> Hub 3 (origin on the transfer record only)", { ...ARRIVAL, type: "transfer_in", from: "in_transit", link: { transferId: "t1" }, to: "hub3" }, 1],
];
test("a move to the other side, product not registered there: ONE request for the receiving division", async () => {
  for (const [name, m, division] of CROSS) {
    const db = fakeDb(seed({ transfers: { t1: { from: "hub2", to: "hub3" } } }));
    const r = await handleArrival(db, "mvc", m, { registry: REG, nowMs: NOW });
    assert.equal(r.raised, true, name);
    assert.equal(r.division, division, name);
    const o = orders(db);
    assert.equal(o.length, 1, name);
    assert.equal(o[0].destShop, null, name);
    assert.equal(o[0].displayDivision, division, name);
    assert.equal(o[0].displayRefillHub, m.to === "in_transit" ? undefined : (m.to), name);   // the hub that received it
  }
});
test("the same move, already registered at EITHER shop of the receiving side: nothing", async () => {
  for (const [name, m, division] of CROSS) {
    for (const shop of division === 1 ? ["concrete", "marathon-pine"] : ["marathon-pe", "trophy"]) {
      const db = fakeDb(seed({ transfers: { t1: { from: "hub2", to: "hub3" } }, settings: { displayRows: { [shop]: { p1: { r1: OPEN_ROW } } } } }));
      const r = await handleArrival(db, "mvc", m, { registry: REG, nowMs: NOW });
      assert.equal(r.skip, "display_standing", `${name} / ${shop}`);
      assert.equal(orders(db).length, 0, name);
    }
  }
});
test("a registration on the SENDING side does not count; and a second size makes no second request", async () => {
  const db = fakeDb(seed({ settings: { displayRows: { trophy: { p1: { r1: OPEN_ROW } } } } }));   // Marathon side
  const m = { ...ARRIVAL, type: "transfer_out", from: "hub2", to: "hub3" };
  assert.equal((await handleArrival(db, "mvA", m, { registry: REG, nowMs: NOW })).raised, true);
  const again = await handleArrival(db, "mvB", { ...m, size: "9" }, { registry: REG, nowMs: NOW + 5000 });
  assert.ok(again.skip, "second size");
  assert.equal(orders(db).length, 1);
});
test("an open request on the receiving side blocks (even one raised by hand at a shop)", async () => {
  const db = fakeDb(seed({ orders: { 900: { id: "900", productId: "p1", requestDisplayPartner: true, status: "display_request", destShop: "concrete", displayRefillScheduledAt: "2026-12-15T09:00:00Z" } },
    display_requests_open: { concrete: { p1: { 900: true } } } }));
  const r = await handleArrival(db, "mvh", { ...ARRIVAL, type: "transfer_out", from: "hub2", to: "hub3" }, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "request_open");
});
test("inside one side (Hub 1 -> Hub 2) and from Central: behave as before", async () => {
  for (const m of [{ ...ARRIVAL, type: "transfer_out", from: "hub1", to: "hub2" }, { ...ARRIVAL, type: "transfer_out", from: "central", to: "hub3" }]) {
    const db = fakeDb(seed());
    assert.equal((await handleArrival(db, "mvs", m, { registry: REG, nowMs: NOW })).raised, true);
  }
  const db = fakeDb(seed());
  assert.equal(await crossesSides(db, { from: "hub1", to: "hub2" }, "hub2", REG), false);
  assert.equal(await crossesSides(db, { from: "central", to: "hub3" }, "hub3", REG), false);
  assert.equal(await crossesSides(db, { from: "hub2", to: "hub3" }, "hub3", REG), true);
});

// S87 (Junid, 16 Dec 2026): new stock reached Hub 3 and no display was asked for.
const DOA = require("../displayOnArrival/displayOnArrival.js");
const YDAY = NOW - 24 * 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const openReq = (id, extra = {}) => ({ ...divisionOrder({ orderId: id, division: CONCRETE, hub: "hub3", product: { ...SHOE, id: "p1" }, nowIso: iso(YDAY), movementId: "mvOld" }), ...extra });
const CUSTOMER = { id: "001", createdAt: iso(NOW - 1000), status: "incoming", productId: "other", destShop: "trophy" };

test("S87: the Source tab's uncounted send into Hub 3 is an arrival", async () => {
  const db = fakeDb(seed());
  const r = await handleArrival(db, "mvu", { ...ARRIVAL, type: "received", from: null, to: "hub3", reason: "source_uncounted_send" }, { registry: REG, nowMs: NOW });
  assert.equal(r.raised, true);
  assert.equal(orders(db)[0].displayRefillHub, "hub3");
  const shop = fakeDb(seed());
  assert.ok((await handleArrival(shop, "mvu", { ...ARRIVAL, type: "received", from: null, to: "concrete", reason: "source_uncounted_send" }, { registry: REG, nowMs: NOW })).skip);
});

test("S87: the reason string is the one the Source tab writes", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../../src/components/stock/RefillQueue.jsx"), "utf8");
  assert.match(src, /const SOURCE_UNCOUNTED_REASON = "source_uncounted_send";/);
});

test("S87: a request overwritten by the next day's customer order is asked again, once, and the customer's order is untouched", async () => {
  const before = openReq("001");
  const db = fakeDb(seed({ orderCounter: { day: saDayKey(NOW), counter: 1 }, orders: { "001": CUSTOMER } }));
  const r = await DOA.reraiseWiped(db, "001", before, CUSTOMER, { registry: REG, nowMs: NOW });
  assert.equal(r.raised, true);
  assert.equal(r.orderId, "002");
  const o = db.root.orders["002"];
  assert.equal(o.productId, "p1");
  assert.equal(o.displayDivision, CONCRETE);
  assert.equal(o.displayRefillHub, "hub3");
  assert.equal(o.destShop, null);
  assert.equal(o.createdAt, iso(NOW), "today's record, so today's numbers cannot take it");
  assert.equal(o.displayRefillScheduledAt, before.displayRefillScheduledAt, "the first time of asking is kept");
  assert.deepEqual(db.root.orders["001"], CUSTOMER);
  const again = await DOA.reraiseWiped(db, "001", before, CUSTOMER, { registry: REG, nowMs: NOW + 10 * 60_000 });
  assert.ok(again.skip, "a retried event asks for nothing more");
  assert.equal(orders(db).length, 2);
});

test("S87: sent, depleted, cancelled, deleted, or simply updated requests never come back", async () => {
  const b = openReq("001");
  for (const [name, before, after] of [
    ["sent", { ...b, displayRefillStatus: "refilled" }, CUSTOMER],
    ["depleted", { ...b, displayRefillStatus: "stockDepleted" }, CUSTOMER],
    ["cancelled", { ...b, cancelled: true }, CUSTOMER],
    ["deleted", b, null],
    ["being sent", b, { ...b, displayRefillStatus: "refilled" }],
    ["a customer's own order", { ...CUSTOMER, createdAt: iso(YDAY) }, CUSTOMER],
  ]) {
    const db = fakeDb(seed());
    assert.equal((await DOA.reraiseWiped(db, "001", before, after, { registry: REG, nowMs: NOW })).skip, "not_wiped", name);
    assert.equal(orders(db).length, 0, name);
  }
});

test("S87: a wiped request is not asked again when a display now stands, or another request is open", async () => {
  const b = openReq("001");
  let db = fakeDb(seed({ settings: { displayRows: { concrete: { p1: { r1: { status: "open", sizeKey: "8" } } } } } }));
  assert.equal((await DOA.reraiseWiped(db, "001", b, CUSTOMER, { registry: REG, nowMs: NOW })).skip, "display_standing");
  db = fakeDb(seed({ orders: { "050": openReq("050") }, display_requests_open: { division_1: { p1: { "050": true } } } }));
  assert.equal((await DOA.reraiseWiped(db, "001", b, CUSTOMER, { registry: REG, nowMs: NOW })).skip, "request_open");
});

test("S87: a new request never takes a number that still holds an open display request", async () => {
  const held = Object.fromEntries(["001", "002", "003", "004", "005", "006", "007"].map((id) => [id, openReq(id, { productId: `x${id}` })]));
  const db = fakeDb(seed({ orders: held }));
  const r = await handleArrival(db, "mvn", { ...ARRIVAL, to: "hub3" }, { registry: REG, nowMs: NOW });
  assert.equal(r.orderId, "008");
  for (const id of Object.keys(held)) assert.deepEqual(db.root.orders[id], JSON.parse(JSON.stringify(held[id])));
});

test("S87: a lock with no order behind it is tried again; one with an order is settled; a failed re-check frees the lock", async () => {
  const lock = S.requestLockPath("division_1", "p1");
  const m = { ...ARRIVAL, to: "hub3" };
  let db = fakeDb(seed());
  await db.ref(lock).set({ claimAt: NOW - 1000, by: "x", orderId: null });
  const busy = await handleArrival(db, "mvp", m, { registry: REG, nowMs: NOW });
  assert.equal(busy.skip, "lock_held");
  assert.throws(() => DOA.retryIfPending(busy));
  await db.ref(lock).set({ claimAt: NOW - 1000, by: "x", orderId: "009" });
  assert.equal(DOA.retryIfPending(await handleArrival(db, "mvp", m, { registry: REG, nowMs: NOW })).skip, "lock_held");
  // A read that fails after the claim.
  db = fakeDb(seed());
  const real = db.ref.bind(db); let reads = 0;
  db.ref = (p) => { const r = real(p); if (p === "display_requests_open/division_1/p1") { const once = r.once; r.once = async () => { if (++reads === 2) throw new Error("network"); return once(); }; } return r; };
  await assert.rejects(handleArrival(db, "mvq", m, { registry: REG, nowMs: NOW }), /network/);
  assert.equal((await handleArrival(db, "mvq", m, { registry: REG, nowMs: NOW + 1000 })).raised, true, "the retry raises it");
});

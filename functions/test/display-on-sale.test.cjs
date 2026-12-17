// S34 — the wall's replacement display request is raised ONLY when the till
// SELLS the partner order in the display size, never because a partner was sent.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { handlePartnerSale, mightBeSale } = require("../displayOnArrival/displayOnSale.js");
const { normalizeNetwork } = require("../lib/network-registry.cjs");

const REG = normalizeNetwork(null);
const NOW = Date.parse("2026-12-09T10:00:00Z");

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
        update: async (u) => { for (const [k, v] of Object.entries(u)) set(p ? `${p}/${k}` : k, v); },
        transaction: async (fn) => {
          // The REAL Admin SDK: a null guess first; undefined there ABORTS.
          const real = get(p); let nv = fn(null);
          if (nv === undefined) return { committed: false, snapshot: { val: () => get(p) } };
          if (real !== null) nv = fn(real);
          if (nv === undefined) return { committed: false, snapshot: { val: () => get(p) } };
          set(p, nv); return { committed: true, snapshot: { val: () => get(p) } };
        },
      };
    },
  };
}

const SHOE = { name: "Nike Dunk Low Panda", categoryKey: "sneakers" };
const ROW = { status: "open", sizeKey: "8", size: "8", bookedHub: "hub1", openedAt: "2026-12-01T08:00:00.000Z" };
const SLOT = { size: "8", sizeKey: "8", bookedHub: "hub1", source: "registration", at: "2026-12-01T08:00:00.000Z" };
const PARTNER = { requestDisplayPartner: true, displayPairRequest: false, displayAwaitsSale: true, destShop: "trophy",
  productId: "p1", size: "8", sentSize: "8", placedAtHub: "hub1", hub: "hub1", status: "ready",
  createdAt: "2026-12-09T08:00:00.000Z", displayRefillScheduledAt: null, displayRefillStatus: null };
const SOLD = { ...PARTNER, status: "collected", collectedAt: Date.parse("2026-12-09T09:30:00Z"), collectedSaleId: "-SALE1" };
const seed = (order, extra = {}) => ({
  products: { p1: SHOE, bag: { name: "Paper bag", categoryKey: "bags" } },
  orders: { "101": order },
  settings: { displayRows: { trophy: { p1: { r1: ROW } } }, displaySlots: { trophy: { p1: SLOT } } },
  ...extra,
});
const run = (db, order) => handlePartnerSale(db, "101", order, { registry: REG, nowMs: NOW });

test("partner sent + sale in the display size → ONE replacement request, 15-min card path", async () => {
  const db = fakeDb(seed(SOLD));
  assert.equal(mightBeSale({ ...PARTNER }, SOLD), true);
  const r = await run(db, SOLD);
  assert.equal(r.raised, true);
  const o = db.root.orders["101"];
  assert.equal(o.displayRefillScheduledAt, new Date(NOW).toISOString(), "due on the card 15 min after the sale lands");
  assert.equal(o.displayRefillHub, "hub1");
  assert.equal(o.displayRefillStatus, null);
  assert.equal(o.destShop, "trophy", "the replacement keeps its shop");
  assert.equal(o.displaySoldSaleId, "-SALE1");
  assert.equal(db.root.settings.displayRows.trophy.p1.r1.status, "closed");
  assert.equal(db.root.settings.displayRows.trophy.p1.r1.closedReason, "sold");
  assert.equal(db.root.settings.displaySlots.trophy.p1.sizeKey, null);
  assert.equal(Object.keys(db.root.orders).length, 1, "no new order — the same card path as before");
});

test("partner sent, NO sale → nothing raised, the display record stays", async () => {
  const db = fakeDb(seed(PARTNER));
  assert.equal(mightBeSale(null, PARTNER), false);
  const r = await run(db, PARTNER);
  assert.equal(r.skip, "not_sold_at_till");
  assert.equal(db.root.orders["101"].displayRefillScheduledAt, null);
  assert.equal(db.root.settings.displayRows.trophy.p1.r1.status, "open");
  assert.equal(db.root.settings.displaySlots.trophy.p1.sizeKey, "8");
  // and the order coming back out of stock / going stale is not a sale either
  assert.equal(mightBeSale(PARTNER, { ...PARTNER, status: "out_of_stock" }), false);
});

test("sale in a DIFFERENT size → nothing", async () => {
  const other = { ...SOLD, size: "9", sentSize: "9" };
  const db = fakeDb(seed(other));
  const r = await run(db, other);
  assert.equal(r.skip, "different_size");
  assert.equal(db.root.orders["101"].displayRefillScheduledAt, null);
  assert.equal(db.root.settings.displayRows.trophy.p1.r1.status, "open");
  assert.equal(db.root.display_requests_sale, undefined);
});

test("a DOUBLE sale event raises one", async () => {
  const db = fakeDb(seed(SOLD));
  const a = await run(db, SOLD);
  const b = await run(db, SOLD);
  assert.equal(a.raised, true);
  assert.ok(b.skip, "second event raises nothing");
  assert.equal(Object.keys(db.root.display_requests_sale).length, 1);
  // after the first raise the order itself carries the schedule → the gate stops it
  assert.equal(mightBeSale(SOLD, db.root.orders["101"]), false);
});

test("a request already open for the wall (or division) → nothing", async () => {
  const open = { requestDisplayPartner: true, wallWalk: true, status: "display_request", destShop: "trophy", productId: "p1",
    createdAt: "2026-12-09T07:00:00.000Z", displayRefillScheduledAt: "2026-12-09T07:00:00.000Z", displayRefillStatus: null };
  const db = fakeDb(seed(SOLD, { display_requests_open: { trophy: { p1: { "077": true } } } }));
  db.root.orders["077"] = open;
  const r = await run(db, SOLD);
  assert.equal(r.skip, "request_open");
  assert.equal(db.root.orders["101"].displayRefillScheduledAt, null);
});

test("a sale before the request, paper bags, wall-walk and pull orders are not this trigger", async () => {
  const early = { ...SOLD, collectedAt: Date.parse("2026-12-09T07:00:00Z") };
  assert.equal((await run(fakeDb(seed(early)), early)).skip, "sale_before_request");
  const bag = { ...SOLD, productId: "bag" };
  assert.equal((await run(fakeDb(seed(bag)), bag)).skip, "not_sneakers");
  assert.equal(mightBeSale(null, { ...SOLD, wallWalk: true }), false);
  assert.equal(mightBeSale(null, { ...SOLD, displayPairRequest: true }), false);
  assert.equal(mightBeSale(null, { ...SOLD, collectedSaleId: null }), false);
});

test("no display on record → the size sold is what the wall is owed", async () => {
  const db = fakeDb(seed(SOLD));
  db.root.settings = {};
  const r = await run(db, SOLD);
  assert.equal(r.raised, true);
});

test("a request the cleanup closed as noSale still raises if the customer buys after all", async () => {
  const closed = { ...SOLD, displayRefillScheduledAt: "2026-12-09T08:30:00.000Z", displayRefillStatus: "noSale" };
  const db = fakeDb(seed(closed));
  assert.equal(mightBeSale(null, closed), true);
  const r = await run(db, closed);
  assert.equal(r.raised, true);
  assert.equal(db.root.orders["101"].displayRefillStatus, null);
  // an already-SENT request is never re-raised
  const sent = { ...SOLD, displayRefillScheduledAt: "2026-12-09T08:30:00.000Z", displayRefillStatus: "refilled" };
  assert.equal(mightBeSale(null, sent), false);
});

test("a run that crashed after claiming is recovered by a later event once the lease is stale", async () => {
  const db = fakeDb(seed(SOLD));
  const key = `101_${Date.parse(SOLD.createdAt)}`;
  db.root.display_requests_sale = { [key]: { state: "working", atMs: NOW - 60_000 } };
  assert.equal((await run(db, SOLD)).skip, "already_handled", "a fresh lease is respected");
  db.root.display_requests_sale[key].atMs = NOW - 10 * 60_000;
  const r = await run(db, SOLD);
  assert.equal(r.raised, true);
  assert.equal(db.root.display_requests_sale[key].state, "done");
});

test("a row registered AFTER the sale is never closed as sold", async () => {
  const db = fakeDb(seed(SOLD));
  db.root.settings.displayRows.trophy.p1.r1 = { ...ROW, openedAt: "2026-12-09T09:45:00.000Z" };
  db.root.settings.displaySlots.trophy.p1 = { ...SLOT, at: "2026-12-09T09:45:00.000Z" };
  const r = await run(db, SOLD);
  assert.equal(r.raised, true);
  assert.equal(db.root.settings.displayRows.trophy.p1.r1.status, "open");
  assert.equal(db.root.settings.displaySlots.trophy.p1.sizeKey, "8");
});

// S94-DISPLAYSEND: a division send is stored under ONE shop of the division; a sale at the OTHER shop closes it.
test("S94: partner sold at Trophy closes the division-send row stored under Marathon PE", async () => {
  const DROW = { ...ROW, divisionSend: 2, openedAt: "2026-12-01T08:00:00.000Z" };
  const db = fakeDb(seed(SOLD, { settings: { displayRows: { "marathon-pe": { p1: { sv1: DROW } } }, displaySlots: { "marathon-pe": { p1: SLOT } } } }));
  const r = await run(db, SOLD);
  assert.equal(r.raised, true);
  assert.equal(db.root.settings.displayRows["marathon-pe"].p1.sv1.status, "closed");
});
test("S94: a wall-walk row at the OTHER shop (no divisionSend) is not closed by a sale at this shop", async () => {
  const db = fakeDb(seed(SOLD, { settings: { displayRows: { "marathon-pe": { p1: { w1: ROW } } }, displaySlots: {} } }));
  await run(db, SOLD);
  assert.equal(db.root.settings.displayRows["marathon-pe"].p1.w1.status, "open");
});
test("S94 review: sibling division-send row of the SOLD size counts when the local wall has another size; sibling wall-walk row is not closed", async () => {
  const D8 = { ...ROW, divisionSend: 2, sizeKey: "8", size: "8" };
  const W8 = { ...ROW, sizeKey: "8", size: "8", openedAt: "2026-12-01T07:00:00.000Z" };
  const db = fakeDb(seed(SOLD, { settings: { displayRows: { trophy: { p1: { t9: { ...ROW, sizeKey: "9", size: "9" } } }, "marathon-pe": { p1: { w: W8, d: D8 } } }, displaySlots: {} } }));
  const r = await run(db, SOLD);
  assert.equal(r.raised, true);
  assert.equal(db.root.settings.displayRows["marathon-pe"].p1.d.status, "closed");
  assert.equal(db.root.settings.displayRows["marathon-pe"].p1.w.status, "open");
});

// S99 trace (read-only, no live data): a Display Partner request raised for a shoe whose display stands at the
// OTHER shop of the division. It is the ordering shop's own order: it keeps its shop and its hub, and the other
// shop's wall-walk record is never closed by it.
for (const [division, hub, orderShop, otherShop] of [
  ["Marathon", "hub2", "trophy", "marathon-pe"], ["Marathon", "hub1", "marathon-pe", "trophy"],
  ["Concrete", "hub3", "concrete", "marathon-pine"], ["Concrete", "hub3", "marathon-pine", "concrete"],
]) {
  test(`S99 trace: ${division} — request at ${orderShop}, display at ${otherShop}: stays ${orderShop}, hub ${hub}, other wall untouched`, async () => {
    const sold = { ...SOLD, destShop: orderShop, placedAtHub: hub, hub };
    const db = fakeDb(seed(sold, { settings: { displayRows: { [otherShop]: { p1: { w: { ...ROW, bookedHub: hub } } } }, displaySlots: {} } }));
    const r = await handlePartnerSale(db, "101", sold, { registry: REG, nowMs: NOW });
    assert.equal(r.raised, true);
    const o = db.root.orders["101"];
    assert.equal(o.destShop, orderShop);
    assert.equal(o.displayRefillHub, hub);
    assert.equal(db.root.settings.displayRows[otherShop].p1.w.status, "open", "the other shop's wall-walk record is not closed by this order");
  });
}

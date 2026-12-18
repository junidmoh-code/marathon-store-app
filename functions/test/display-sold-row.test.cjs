// S111-HUB3CHECK: a sold Hub 3 display asks for its replacement; an overwritten shop request asks again.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const DOA = require("../displayOnArrival/displayOnArrival.js");
const { soldRowNeedsReplacement, handleSoldRow } = require("../displayOnArrival/displayOnSoldRow.js");
const { normalizeNetwork } = require("../lib/network-registry.cjs");

const REG = normalizeNetwork(null);
const NOW = Date.parse("2026-12-18T10:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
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
const seed = (extra = {}) => ({ products: { p1: SHOE }, stock: { hub3: { p1: { 8: 2, 9: { qty: 1 } } }, hub1: { p1: { 8: 1 } } }, ...extra });
const orders = (db) => Object.values(db.root.orders || {});
const OPEN = { status: "open", sizeKey: "8", bookedHub: "hub3" };
const SOLD = { ...OPEN, status: "closed", closedReason: "sold", closedVia: "pos_sale", closedRef: "ord9" };
const ev = (store, before, after, extra = {}) => ({ store, pid: "p1", rowId: "r1", before, after, nowMs: NOW, registry: REG, ...extra });

test("soldRowNeedsReplacement truth table", () => {
  assert.equal(soldRowNeedsReplacement(OPEN, SOLD), true);
  assert.equal(soldRowNeedsReplacement(OPEN, { ...SOLD, closedVia: "s107_sale_replay" }), true);
  assert.equal(soldRowNeedsReplacement(OPEN, { ...SOLD, closedVia: "partner_sale" }), false);
  assert.equal(soldRowNeedsReplacement(OPEN, { ...SOLD, closedReason: "replaced" }), false);
  assert.equal(soldRowNeedsReplacement(OPEN, { ...SOLD, closedReason: "returned" }), false);
  assert.equal(soldRowNeedsReplacement(SOLD, SOLD), false);
  assert.equal(soldRowNeedsReplacement(OPEN, null), false);
  assert.equal(soldRowNeedsReplacement(null, SOLD), false);
});

test("Hub 3 Concrete sold display raises ONE shopless division request", async () => {
  const db = fakeDb(seed());
  const r = await handleSoldRow(db, ev("concrete", OPEN, SOLD));
  assert.equal(r.raised, true);
  assert.equal(orders(db).length, 1);
  const o = orders(db)[0];
  assert.equal(o.destShop, null);
  assert.equal(o.displayDivision, 1);
  assert.equal(o.raisedVia, "sold_display");
  assert.equal(o.replacesRow, "r1");
  assert.equal(o.replacesStore, "concrete");
  assert.equal(o.displayRefillHub, "hub3");
  const pine = await handleSoldRow(fakeDb(seed()), ev("marathon-pine", OPEN, SOLD));
  assert.equal(pine.raised, true);
});

test("Hub 1 / Hub 2 sold rows are out of scope: no writes", async () => {
  for (const hub of ["hub1", "hub2"]) {
    const db = fakeDb(seed({ stock: { [hub]: { p1: { 8: 3 } } } }));
    const before = JSON.stringify(db.root);
    const r = await handleSoldRow(db, ev("trophy", { ...OPEN, bookedHub: hub }, { ...SOLD, bookedHub: hub }));
    assert.equal(r.skip, "hub_not_in_scope");
    assert.equal(JSON.stringify(db.root), before);
  }
});

test("nothing at Hub 3: skip, no writes", async () => {
  const db = fakeDb(seed({ stock: { hub3: { p1: { 8: 0, 9: { qty: -2 } } } } }));
  const before = JSON.stringify(db.root);
  assert.equal((await handleSoldRow(db, ev("concrete", OPEN, SOLD))).skip, "nothing_at_hub");
  assert.equal(JSON.stringify(db.root), before);
});

test("a display at the sister shop, or an open request, skips", async () => {
  const sister = fakeDb(seed({ settings: { displayRows: { "marathon-pine": { p1: { r2: { status: "open", sizeKey: "9" } } } } } }));
  assert.equal((await handleSoldRow(sister, ev("concrete", OPEN, SOLD))).skip, "display_standing");
  assert.equal(orders(sister).length, 0);
  const db = fakeDb(seed());
  await handleSoldRow(db, ev("concrete", OPEN, SOLD));
  const r = await handleSoldRow(db, ev("concrete", OPEN, { ...SOLD }, { rowId: "r2" }));
  assert.ok(["request_open", "lock_held"].includes(r.skip), r.skip);
  assert.equal(orders(db).length, 1);
});

test("a replayed event raises one request only", async () => {
  const db = fakeDb(seed());
  await handleSoldRow(db, ev("concrete", OPEN, SOLD));
  const again = await handleSoldRow(db, ev("concrete", OPEN, SOLD, { nowMs: NOW + 10 * 60_000 }));
  assert.ok(again.skip);
  assert.equal(orders(db).length, 1);
});

// ── overwritten shop-named request ──
const shopReq = (extra = {}) => ({ id: "001", createdAt: iso(NOW - 86400000), status: "incoming", requestDisplayPartner: true,
  productId: "p1", destShop: "concrete", displayRefillHub: "hub3", customerName: "Jane Customer", customerPhone: "0821234567", customerId: "c77", ...extra });
const NEWORDER = { id: "001", createdAt: iso(NOW - 1000), status: "incoming", productId: "other", destShop: "trophy" };

test("wipedShopRequest: only an open shop request with a different createdAt", () => {
  assert.equal(DOA.wipedShopRequest(shopReq(), NEWORDER), true);
  assert.equal(DOA.wipedShopRequest(shopReq(), { ...NEWORDER, createdAt: shopReq().createdAt }), false);
  assert.equal(DOA.wipedShopRequest(shopReq({ status: "collected" }), NEWORDER), false);
  assert.equal(DOA.wipedShopRequest(shopReq({ displayRefillStatus: "refilled" }), NEWORDER), false);
  assert.equal(DOA.wipedShopRequest(shopReq({ cancelled: true }), NEWORDER), false);
  assert.equal(DOA.wipedShopRequest(shopReq(), null), false);
  assert.equal(DOA.wipedShopRequest(shopReq({ destShop: null }), NEWORDER), false);
});

test("an overwritten Concrete shop request asks once for the division, copying no customer data", async () => {
  const db = fakeDb(seed({ orderCounter: { day: DOA.saDayKey(NOW), counter: 1 }, orders: { "001": NEWORDER } }));
  const r = await DOA.reraiseWipedShop(db, "001", shopReq(), NEWORDER, { registry: REG, nowMs: NOW });
  assert.equal(r.raised, true);
  const o = db.root.orders[r.orderId];
  assert.equal(o.destShop, null);
  assert.equal(o.displayDivision, 1);
  assert.equal(o.raisedVia, "wiped_shop_request");
  assert.equal(o.reraisedFrom, "001");
  assert.ok(!JSON.stringify(o).includes("Jane") && !JSON.stringify(o).includes("0821234567") && !JSON.stringify(o).includes("c77"));
  assert.deepEqual(db.root.orders["001"], NEWORDER);
  const again = await DOA.reraiseWipedShop(db, "001", shopReq(), NEWORDER, { registry: REG, nowMs: NOW + 600000 });
  assert.ok(again.skip);
  assert.equal(orders(db).length, 2);
});

test("Marathon-hub shop requests, not-open, or same-createdAt updates do not re-raise", async () => {
  const stock = { hub1: { p1: { 8: 2 } }, hub2: { p1: { 8: 2 } }, hub3: { p1: { 8: 2 } } };
  for (const [name, b, a] of [
    ["hub1", shopReq({ destShop: "trophy", displayRefillHub: "hub1" }), NEWORDER],
    ["hub2", shopReq({ destShop: "trophy", displayRefillHub: "hub2" }), NEWORDER],
    ["sent", shopReq({ displayRefillStatus: "refilled" }), NEWORDER],
    ["cancelled", shopReq({ cancelled: true }), NEWORDER],
    ["update", shopReq(), { ...shopReq(), customerName: "Edited" }],
  ]) {
    const db = fakeDb(seed({ stock, orders: { "001": a } }));
    const r = await DOA.reraiseWipedShop(db, "001", b, a, { registry: REG, nowMs: NOW });
    assert.ok(r.skip && !r.raised, name);
    assert.equal(orders(db).length, 1, name);
  }
});

test("a wiped Concrete shop request with nothing at Hub 3 asks for nothing", async () => {
  const db = fakeDb(seed({ stock: { hub3: { p1: { 8: 0 } } }, orders: { "001": NEWORDER } }));
  assert.equal((await DOA.reraiseWipedShop(db, "001", shopReq(), NEWORDER, { registry: REG, nowMs: NOW })).skip, "nothing_at_hub");
});

test("a sold row at a Marathon shop booked to Hub 3 is out of the division: skip, no writes", async () => {
  const db = fakeDb(seed());
  const before = JSON.stringify(db.root);
  const r = await handleSoldRow(db, ev("marathon-pe", OPEN, SOLD));
  assert.equal(r.skip, "shop_not_in_division");
  assert.equal(JSON.stringify(db.root), before);
});

test("a wiped Marathon-shop request booked to Hub 3 is out of the division: skip, no writes", async () => {
  const db = fakeDb(seed({ orders: { "001": NEWORDER } }));
  const before = JSON.stringify(db.root);
  const r = await DOA.reraiseWipedShop(db, "001", shopReq({ destShop: "marathon-pe", displayRefillHub: "hub3" }), NEWORDER, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "shop_not_in_division");
  assert.equal(JSON.stringify(db.root), before);
});

test("till close via pos_sale_hub also raises", async () => {
  const db = fakeDb(seed());
  assert.equal((await handleSoldRow(db, ev("concrete", OPEN, { ...SOLD, closedVia: "pos_sale_hub" }))).raised, true);
});

test("a manual close as sold raises too: a sold display asks for its replacement however it was closed", async () => {
  const db = fakeDb(seed());
  assert.equal((await handleSoldRow(db, ev("concrete", OPEN, { ...SOLD, closedVia: "manual" }))).raised, true);
});

test("a partner order already scheduled for the same shop+product: pos_sale close skips, no new order", async () => {
  const partner = { id: "010", createdAt: iso(NOW - 120000), status: "incoming", requestDisplayPartner: true, productId: "p1", destShop: "concrete", displayRefillHub: "hub3", displayRefillScheduledAt: iso(NOW) };
  const db = fakeDb(seed({ orders: { "010": partner }, display_requests_open: { concrete: { p1: { "010": true } } } }));
  const r = await handleSoldRow(db, ev("concrete", OPEN, SOLD));
  assert.equal(r.skip, "request_open");
  assert.equal(orders(db).length, 1);
});

test("hub outside scope costs no read (no registry load)", async () => {
  const db = { ref() { throw new Error("read"); } };
  assert.equal((await handleSoldRow(db, { store: "trophy", pid: "p1", rowId: "r1", before: { ...OPEN, bookedHub: "hub1" }, after: { ...SOLD, bookedHub: "hub1" }, nowMs: NOW })).skip, "hub_not_in_scope");
  assert.equal((await DOA.reraiseWipedShop(db, "001", shopReq({ destShop: "trophy", displayRefillHub: "hub1" }), NEWORDER, { nowMs: NOW })).skip, "hub_not_in_scope");
});

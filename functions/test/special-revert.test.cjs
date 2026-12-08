// S32 — a special goes back to full price when (and only when) supplier stock arrives.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { handleMovement } = require("../specialRevert/specialRevert.js");
const { isSupplierReceipt } = require("../specialRevert/supplierReceipt.cjs");
const { normalizeNetwork, locationOf } = require("../lib/network-registry.cjs");

const REG = normalizeNetwork(null);
const loc = (id) => locationOf(REG, id);

function fakeDb(seed) {
  const root = JSON.parse(JSON.stringify(seed));
  const parts = (p) => p.split("/").filter(Boolean);
  const get = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root) ?? null;
  const set = (p, v) => {
    const ks = parts(p); let o = root;
    for (const k of ks.slice(0, -1)) o = o[k] ??= {};
    if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = JSON.parse(JSON.stringify(v));
  };
  const writes = [];
  return {
    root, writes,
    ref(p = "") {
      return {
        once: async () => ({ val: () => get(p) }),
        set: async (v) => { writes.push([p, v]); set(p, v); },
        update: async (u) => { writes.push(["update", u]); for (const [k, v] of Object.entries(u)) set(p ? `${p}/${k}` : k, v); },
        transaction: async (fn) => { const nv = fn(get(p)); if (nv === undefined) return { committed: false }; set(p, nv); return { committed: true }; },
      };
    },
  };
}

const ENTRY = { name: "AF1 Yellow", price: 450, wasPrice: 750, originalPrice: 750, startedAt: "2026-11-22T10:00:00Z", specialSetAt: 1795300000000 };
const seed = () => ({ specials: { p1: ENTRY }, products: { p1: { name: "AF1 Yellow", retailPrice: 450 } } });
const RECEIPT = { type: "received", productId: "p1", size: "8", qty: 4, from: null, to: "central", ts: "2026-12-08T10:00:00Z" };

test("supplier receipt into Central ends the special at the original price, through the price batch", async () => {
  const db = fakeDb(seed());
  const r = await handleMovement(db, "mv1", RECEIPT, { registry: REG, nowMs: 1796700000000 });
  assert.equal(r.reverted, true);
  assert.equal(db.root.products.p1.retailPrice, 750);
  assert.equal(db.root.specials?.p1, undefined, "special flag cleared");
  const [id] = Object.keys(db.root.price_history);
  const rec = db.root.price_history[id];
  assert.equal(rec.action, "special_end");
  assert.deepEqual(rec.lines.p1, { name: "AF1 Yellow", from: { retailPrice: 450 }, to: { retailPrice: 750 } });
  assert.ok(db.root.price_history_index[id], "index twin written");
  assert.equal(db.root.price_reverts.auto_mv1.toPrice, 750);
  assert.equal(db.root.price_reverts.auto_mv1.movementId, "mv1");
});

test("a transfer into a hub does NOT revert", async () => {
  const db = fakeDb(seed());
  const r = await handleMovement(db, "mv2", { ...RECEIPT, type: "transfer_in", from: "in_transit", to: "hub1" }, { registry: REG });
  assert.equal(r.skip, "not_received");
  assert.equal(db.root.products.p1.retailPrice, 450);
  assert.ok(db.root.specials.p1);
});

test("refill / display bookkeeping 'received' rows, returns, sales and shop receipts do NOT revert", async () => {
  for (const m of [
    { ...RECEIPT, to: "hub2", reason: "hub2_refill_uncounted" },
    { ...RECEIPT, to: "hub3", reason: "display_registration" },
    { ...RECEIPT, reason: "source_uncounted_send" },
    { ...RECEIPT, to: "marathon-pe" },
    { ...RECEIPT, type: "return" },
    { ...RECEIPT, type: "sold", from: "marathon-pe", to: null },
    { ...RECEIPT, type: "adjustment", reason: "stock-take" },
    { ...RECEIPT, type: "opening" },
  ]) {
    const db = fakeDb(seed());
    const r = await handleMovement(db, "mvx", m, { registry: REG });
    assert.ok(r.skip, JSON.stringify(m));
    assert.equal(db.root.products.p1.retailPrice, 450, JSON.stringify(m));
    assert.equal(db.writes.length, 0, JSON.stringify(m));
  }
});

test("one receipt reverts once; a second receipt (or a retry) finds nothing to do", async () => {
  const db = fakeDb(seed());
  await handleMovement(db, "mv1", RECEIPT, { registry: REG, nowMs: 1796700000000 });
  db.root.products.p1.retailPrice = 800; // Junid reprices afterwards
  const again = await handleMovement(db, "mv1", RECEIPT, { registry: REG, nowMs: 1796700001000 });
  const second = await handleMovement(db, "mv3", { ...RECEIPT, to: "hub1" }, { registry: REG, nowMs: 1796700002000 });
  assert.equal(again.skip, "not_on_special");
  assert.equal(second.skip, "not_on_special");
  assert.equal(db.root.products.p1.retailPrice, 800);
  assert.equal(Object.keys(db.root.price_history).length, 1);
});

test("a special with no stored original price is left alone and the skip is logged", async () => {
  const s = seed(); s.specials.p1 = { name: "x", price: 450, wasPrice: null };
  const db = fakeDb(s);
  const r = await handleMovement(db, "mv4", RECEIPT, { registry: REG });
  assert.equal(r.skip, "no_original_price");
  assert.equal(db.root.products.p1.retailPrice, 450);
  assert.ok(db.root.specials.p1, "entry put back");
  assert.equal(db.root.price_reverts.skipped_mv4.why, "no_original_price");
});

test("isSupplierReceipt: hubs and Central only, intake reasons only", () => {
  assert.equal(isSupplierReceipt(RECEIPT, loc), true);
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "hub1", reason: "received" }, loc), true);
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "hub2", reason: "stock-in from Junid's WhatsApp (j)" }, loc), true);
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "in_transit" }, loc), false);
  assert.equal(isSupplierReceipt({ ...RECEIPT, from: "hub1" }, loc), false);
  assert.equal(isSupplierReceipt({ ...RECEIPT, reason: "layby cancel" }, loc), false);
  assert.equal(isSupplierReceipt({ ...RECEIPT, reason: "merge" }, loc), false);
});

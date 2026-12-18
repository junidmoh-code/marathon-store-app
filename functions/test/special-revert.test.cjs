// S32 — a special goes back to full price when (and only when) supplier stock arrives.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { handleMovement } = require("../specialRevert/specialRevert.js");
const { isSupplierReceipt, isPlainReceiveAtBranch } = require("../specialRevert/supplierReceipt.cjs");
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
        // Admin SDK shape: the first run may see a NULL guess; if the guess was
        // wrong the server re-runs with the real value. Abort = undefined.
        transaction: async (fn) => {
          const real = get(p);
          let nv = fn(null);
          if (real !== null) nv = fn(real);
          if (nv === undefined) return { committed: false };
          set(p, nv); return { committed: true };
        },
        remove: async () => { writes.push([p, null]); set(p, null); },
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

test("refill / display bookkeeping 'received' rows, returns and sales do NOT revert", async () => {
  for (const m of [
    { ...RECEIPT, to: "hub2", reason: "hub2_refill_uncounted" },
    { ...RECEIPT, to: "hub3", reason: "display_registration" },
    { ...RECEIPT, reason: "source_uncounted_send" },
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
  const db = fakeDb({ ...seed(), special_revert: { openingUntilMs: { hub1: 0 } } }); // S112: hub1 seeded, opening over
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

test("isSupplierReceipt with openingUntilOf (S112): hubs/shops count only after their opening period", () => {
  const t = Date.parse(RECEIPT.ts);
  const at = (to, reason, until) => isSupplierReceipt({ ...RECEIPT, to, reason }, loc, () => until);
  assert.equal(at("concrete", null, t - 1), true, "shop, opening over");
  assert.equal(at("concrete", null, t), true, "shop, opening ends exactly at receipt");
  assert.equal(at("concrete", null, t + 1), false, "shop, inside opening");
  assert.equal(at("hub3", "received", t + 1), false, "hub, inside opening");
  assert.equal(at("hub1", "received", 0), true);
  assert.equal(at("concrete", null, null), false, "no node: caller starts the period");
  assert.equal(at("concrete", null, undefined), false);
  assert.equal(at("concrete", "stock-in from Junid's WhatsApp (x)", t + 1e9), true, "WhatsApp stock-in always counts");
  assert.equal(at("central", null, t + 1e9), true, "Central always counts");
  assert.equal(at("concrete", "display_registration", 0), false);
  assert.equal(at("concrete", "hub1_refill_uncounted", 0), false);
  // no openingUntilOf: today's behaviour (hubs yes, shops no)
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "concrete" }, loc), false);
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "hub1" }, loc), true);
  assert.equal(isPlainReceiveAtBranch({ ...RECEIPT, to: "concrete" }, loc), true);
  assert.equal(isPlainReceiveAtBranch({ ...RECEIPT, to: "hub1" }, loc), true);
  assert.equal(isPlainReceiveAtBranch(RECEIPT, loc), false, "central");
  assert.equal(isPlainReceiveAtBranch({ ...RECEIPT, to: "concrete", reason: "stock-in from x" }, loc), false);
  assert.equal(isPlainReceiveAtBranch({ ...RECEIPT, to: "concrete", from: "hub1" }, loc), false);
  assert.equal(isPlainReceiveAtBranch({ ...RECEIPT, to: "concrete", reason: "display_registration" }, loc), false);
});

test("a receipt booked BEFORE the special was set does not end it", async () => {
  const db = fakeDb(seed());
  const r = await handleMovement(db, "mv5", { ...RECEIPT, ts: new Date(ENTRY.specialSetAt - 1000).toISOString() }, { registry: REG });
  assert.equal(r.skip, "receipt_before_special");
  assert.equal(db.root.products.p1.retailPrice, 450);
  assert.ok(db.root.specials.p1);
});

test("a live price that is no longer the special price is not overwritten", async () => {
  const s = seed(); s.products.p1.retailPrice = 600;
  const db = fakeDb(s);
  const r = await handleMovement(db, "mv6", RECEIPT, { registry: REG });
  assert.equal(r.skip, "price_changed_since_special");
  assert.equal(db.root.products.p1.retailPrice, 600);
  assert.ok(db.root.specials.p1);
});

test("Set Quantity → Received with a note counts as new stock", async () => {
  const db = fakeDb(seed());
  const r = await handleMovement(db, "mv7", { ...RECEIPT, reason: "received — supplier invoice 123" }, { registry: REG, nowMs: 1796700000000 });
  assert.equal(r.reverted, true);
});

test("two receipts at once revert once (claim marker)", async () => {
  const db = fakeDb(seed());
  const [a, b] = await Promise.all([
    handleMovement(db, "mvA", RECEIPT, { registry: REG, nowMs: 1796700000000 }),
    handleMovement(db, "mvB", { ...RECEIPT, size: "9" }, { registry: REG, nowMs: 1796700000001 }),
  ]);
  assert.equal([a, b].filter((x) => x.reverted).length, 1);
  assert.equal(Object.keys(db.root.price_history).length, 1);
});

test("a failed write after the claim leaves the special intact and releases the claim", async () => {
  const db = fakeDb(seed());
  const realRef = db.ref.bind(db);
  db.ref = (p = "") => (p === "" ? { ...realRef(p), update: async () => { throw new Error("boom"); } } : realRef(p));
  await assert.rejects(handleMovement(db, "mv8", RECEIPT, { registry: REG, nowMs: 1796700000000 }), /boom/);
  assert.ok(db.root.specials.p1, "special still there");
  assert.equal(db.root.products.p1.retailPrice, 450);
  assert.equal(Object.keys(db.root.price_reverts?.claims || {}).length, 0, "claim released");
});

test("an abandoned claim (instance died) is taken over after the TTL; a fresh one is not", async () => {
  const setKey = `p1_${ENTRY.specialSetAt}`;
  let db = fakeDb({ ...seed(), price_reverts: { claims: { [setKey]: { movementId: "dead", atMs: 1796700000000 - 60_000 } } } });
  assert.equal((await handleMovement(db, "mvC", RECEIPT, { registry: REG, nowMs: 1796700000000 })).skip, "already_ended");
  db = fakeDb({ ...seed(), price_reverts: { claims: { [setKey]: { movementId: "dead", atMs: 1796700000000 - 10 * 60_000 } } } });
  const r = await handleMovement(db, "mvC", RECEIPT, { registry: REG, nowMs: 1796700000000 });
  assert.equal(r.reverted, true);
  assert.equal(db.root.price_reverts.claims[setKey].done, true);
});

test("a special replaced while the revert was in flight is left alone", async () => {
  const db = fakeDb(seed());
  const realRef = db.ref.bind(db);
  let swapped = false;
  db.ref = (p = "") => {
    const r = realRef(p);
    if (p.startsWith("price_reverts/claims/") && !swapped) {
      return { ...r, transaction: async (fn) => { const out = await r.transaction(fn); swapped = true;
        db.root.specials.p1 = { ...ENTRY, startedAt: "2026-12-08T11:00:00Z", price: 500 }; db.root.products.p1.retailPrice = 500; return out; } };
    }
    return r;
  };
  const res = await handleMovement(db, "mvR", RECEIPT, { registry: REG, nowMs: 1796700000000 });
  assert.equal(res.skip, "special_changed_during_revert");
  assert.equal(db.root.products.p1.retailPrice, 500);
  assert.equal(db.root.specials.p1.price, 500);
});

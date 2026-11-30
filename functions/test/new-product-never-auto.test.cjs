// ─── A NEW PRODUCT IS NEVER REQUESTED AUTOMATICALLY, ANYWHERE (Junid, 30 Nov 2026) ──
// Run: cd functions && node --test test/new-product-never-auto.test.cjs
//
// "A new product goes to a location only when Junid Solves it there, one
// product at a time. After that, the engine keeps it topped up as normal."
// Every arming branch of resolveTarget now demands that the location already
// holds a cell for the product (storeCarries — the Solve's seed, or a real
// movement), or that a division seat names it there:
//   • category policy  — every leg carried-only (policy-resolve carriedOnlyOf);
//   • explicit row     — a positive row arms only a placed product (placedAt);
//   • central-fed      — carried products only;
//   • footwear / clothing / subcategory rules, policy-follow, the Concrete
//     division — already carriage- or seat-gated, pinned here as controls.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveTarget, computeRefillPlan } = require("../lib/refill-engine.cjs");
const { carriedOnlyOf } = require("../lib/policy-resolve.cjs");
const reg = require("../lib/network-registry.cjs");

const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const cell = (qty, extra = {}) => ({ qty, v: 1, mv: "m", lastType: "count", ...extra });
const seed = () => ({ qty: 0, v: 0, mv: "seed", lastType: "count", state: "live" });

// The live shape of 30 Nov 2026: bags armed at Hub 2 (4) and Trophy (2), the
// Hub 2 leg written before the seating gate existed — no carriedOnly flag.
const CONFIG = {
  routes: { hub1: "central", hub2: "central", "marathon-pe": "hub2", trophy: "hub2" },
  mode: { hub1: "live", hub2: "live", "marathon-pe": "live", trophy: "live" },
  ruleBasedTargets: true, maxIntentsPerRun: 200, maxUnitsPerIntent: 20,
  categoryPolicy: { bags: { hub2: { target: 4, minQty: 2, reorderPoint: 0 }, trophy: { target: 2, minQty: 1, reorderPoint: 0 } } },
};
const BAG = { id: "bagNew", name: "Alo shoulder bag", categoryKey: "bags", productType: "clothing", sizes: ["_"] };
const PRODUCTS = { bagNew: BAG };
const plan = (stock, extra = {}) => computeRefillPlan({
  nowMs: NOW, config: CONFIG, targets: {}, stock, products: PRODUCTS,
  openIndex: {}, refillRequests: {}, orders: {}, movements: [], network: reg.SEED_REGISTRY, ...extra,
});
const bagIntents = (p) => p.intents.filter((i) => i.productId === "bagNew");

test("carriedOnlyOf: every plain-object leg is carried-only — the stored flag no longer widens", () => {
  assert.equal(carriedOnlyOf({ target: 4 }), true);
  assert.equal(carriedOnlyOf({ target: 4, carriedOnly: false }), true);
  assert.equal(carriedOnlyOf({ target: 4, carriedOnly: true }), true);
  assert.equal(carriedOnlyOf(null), false);
  assert.equal(carriedOnlyOf("4"), false);
});

test("THE INCIDENT: a new bag received at Central, Solved nowhere → the scan raises NOTHING, at Hub 2 or Trophy", () => {
  const p = plan({ central: { bagNew: { _: cell(6) } }, hub2: {}, trophy: {}, "marathon-pe": {}, hub1: {} });
  assert.deepEqual(bagIntents(p), []);
  assert.equal(resolveTarget({ targets: {}, config: CONFIG, products: PRODUCTS, stock: { central: { bagNew: { _: cell(6) } } } }, "hub2", "bagNew", "_"), null);
});

test("once Solved to Hub 2 (a seed cell) the engine keeps it topped up there as normal", () => {
  const p = plan({ central: { bagNew: { _: cell(6) } }, hub2: { bagNew: { _: seed() } }, trophy: {}, "marathon-pe": {}, hub1: {} });
  const i = bagIntents(p);
  assert.equal(i.length, 1);
  assert.deepEqual([i[0].dest, i[0].source, i[0].qty], ["hub2", "central", 4]);
});

test("once Solved to Trophy only, Trophy's need is carried through Hub 2 — nothing is asked FOR Hub 2 itself", () => {
  const p = plan({ central: { bagNew: { _: cell(6) } }, hub2: {}, trophy: { bagNew: { _: seed() } }, "marathon-pe": {}, hub1: {} });
  const i = bagIntents(p);
  assert.ok(i.length > 0, "Trophy is placed: its need must be raised");
  for (const x of i) {
    if (x.dest === "hub2") assert.deepEqual(x.forDests, ["trophy"], "a Hub 2 leg here is only ever a pass-through for the placed shop");
  }
  assert.ok(!i.some((x) => x.dest === "hub2" && !x.passThrough), "no Hub 2 buffer request of its own");
});

test("a reversed refill whose Hub 2 cell is cleared is NOT placed: the next scan raises nothing", () => {
  // What scripts/reverse-unsolved-hub2-bags.mjs leaves: Hub 2 holds no node
  // for the bag, Central has its units back, the lock is gone.
  const p = plan({ central: { bagNew: { _: cell(6) } }, hub2: {}, trophy: {}, "marathon-pe": {}, hub1: {} });
  assert.deepEqual(bagIntents(p), []);
  // …whereas a qty-0 cell LEFT BEHIND would still read as placed — the reason
  // the reversal clears the cell it created.
  const leftover = plan({ central: { bagNew: { _: cell(6) } }, hub2: { bagNew: { _: cell(0) } }, trophy: {}, "marathon-pe": {}, hub1: {} });
  assert.equal(bagIntents(leftover).length, 1);
});

test("EXPLICIT ROW: a positive row arms only a placed product; a 0 row is still a stop", () => {
  const ctx = (stock, targets, extra = {}) => ({ targets, config: CONFIG, products: PRODUCTS, stock, ...extra });
  const row = { hub2: { bagNew: { _: { target: 3, minQty: 1 } } } };
  assert.equal(resolveTarget(ctx({}, row), "hub2", "bagNew", "_"), null, "no cell → nothing");
  assert.deepEqual(resolveTarget(ctx({ hub2: { bagNew: { _: cell(0) } } }, row), "hub2", "bagNew", "_"),
    { target: 3, minQty: 1, reorderPoint: null, source: "explicit" });
  const zero = { hub2: { bagNew: { _: { target: 0, minQty: 0 } } } };
  assert.deepEqual(resolveTarget(ctx({}, zero), "hub2", "bagNew", "_"), { target: 0, minQty: 0, reorderPoint: null, source: "explicit" });
});

test("EXPLICIT ROW: a division SEAT with no cell is placed", () => {
  const row = { concrete: { bagNew: { _: { target: 3, minQty: 1 } } } };
  const ctx = { targets: row, config: CONFIG, products: PRODUCTS, stock: {}, division: { seats: { concrete: { bagNew: { via: "solve", at: "2026-11-30T10:00:00.000Z" } } } } };
  assert.equal(resolveTarget(ctx, "concrete", "bagNew", "_").source, "explicit");
  assert.equal(resolveTarget({ ...ctx, division: { seats: { concrete: {} } } }, "concrete", "bagNew", "_"), null);
});

test("EXPLICIT ROW end to end: a stale seed-script row raises nothing for an unplaced product, even with Central stock", () => {
  const targets = { hub2: { bagNew: { _: { target: 3, minQty: 2, batchId: "targets-2026-07-12" } } } };
  const p = plan({ central: { bagNew: { _: cell(6) } }, hub2: {}, trophy: {}, "marathon-pe": {}, hub1: {} }, { targets, config: { ...CONFIG, categoryPolicy: {} } });
  assert.deepEqual(bagIntents(p), []);
});

test("CENTRAL-FED: N per size only for a product the store carries", () => {
  const tee = { id: "tee", name: "Tee", productType: "clothing", categoryKey: "t-shirts", sizes: ["S", "M"] };
  const config = { ...CONFIG, centralFedClothing: { concrete: 4 } };
  const base = { targets: {}, config, products: { tee }, network: reg.SEED_REGISTRY };
  assert.equal(resolveTarget({ ...base, stock: {} }, "concrete", "tee", "M"), null);
  assert.equal(resolveTarget({ ...base, stock: { concrete: { tee: { M: cell(0) } } } }, "concrete", "tee", "M").source, "central_fed");
});

test("CONTROLS: the footwear and clothing rules were already carriage-gated and stay so", () => {
  const shoe = { id: "sh", name: "Shoe", category: "Footwear", sizes: ["8"] };
  const tee = { id: "t", name: "Tee", productType: "clothing", sizes: ["M"] };
  const config = { ...CONFIG, categoryPolicy: {}, footwearTargets: true, footwearRunByLocation: { hub1: { 8: 3 } }, defaultRunByStore: { trophy: { M: 2 } } };
  const ctx = (stock) => ({ targets: {}, config, products: { sh: shoe, t: tee }, stock });
  assert.equal(resolveTarget(ctx({}), "hub1", "sh", "8"), null);
  assert.equal(resolveTarget(ctx({ hub1: { sh: { 8: cell(0) } } }), "hub1", "sh", "8").target, 3);
  assert.equal(resolveTarget(ctx({}), "trophy", "t", "M"), null);
  assert.equal(resolveTarget(ctx({ trophy: { t: { M: cell(0) } } }), "trophy", "t", "M").target, 2);
});

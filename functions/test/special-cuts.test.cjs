// S74 — specials made as plain price cuts (stock + retail) end on new stock too.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { nextCuts, planCutRevert, createdMsOf, MAX_CUT } = require("../specialRevert/cutTracker.cjs");
const { handleBatch } = require("../specialRevert/specialCuts.js");
const { handleMovement } = require("../specialRevert/specialRevert.js");
const { isSupplierReceipt } = require("../specialRevert/supplierReceipt.cjs");
const { normalizeNetwork, locationOf } = require("../lib/network-registry.cjs");

const REG = normalizeNetwork(null);

function fakeDb(seed) {
  const root = JSON.parse(JSON.stringify(seed));
  const parts = (p) => p.split("/").filter(Boolean);
  const get = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root) ?? null;
  const set = (p, v) => {
    const ks = parts(p); let o = root;
    for (const k of ks.slice(0, -1)) o = o[k] ??= {};
    if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = JSON.parse(JSON.stringify(v));
  };
  return {
    root,
    ref(p = "") {
      return {
        once: async () => ({ val: () => get(p) }),
        set: async (v) => set(p, v),
        update: async (u) => { for (const [k, v] of Object.entries(u)) set(p ? `${p}/${k}` : k, v); },
        // Admin SDK shape: a NULL guess first; an abort (undefined) ends it there
        // with no re-run; otherwise, if the guess was wrong, re-run with the real value.
        transaction: async (fn) => {
          const real = get(p);
          let nv = fn(null);
          if (nv === undefined) return { committed: false };
          if (real !== null) { nv = fn(JSON.parse(JSON.stringify(real))); if (nv === undefined) return { committed: false }; }
          set(p, nv); return { committed: true };
        },
        remove: async () => set(p, null),
      };
    },
  };
}

const PID = "p1778147763556"; // created May 2026
const CUT_MS = Date.parse("2026-11-25T14:18:14Z");
const NIZZA_CUT = { name: "Nizza", from: { stockPrice: 650, retailPrice: 700 }, to: { stockPrice: 450, retailPrice: 450 } };

test("createdMsOf reads the id's timestamp", () => {
  assert.equal(createdMsOf(PID), 1778147763556);
  assert.equal(createdMsOf("abc"), null);
});

test("a >=10% single edit on stock and retail is remembered as a special", () => {
  const r = nextCuts({ pid: PID, cur: null, line: NIZZA_CUT, action: "single_edit", atMs: CUT_MS, batchId: "b1" });
  assert.equal(r.changed, true);
  assert.deepEqual(r.value.stockPrice, { original: 650, special: 450, setAtMs: CUT_MS, lastAtMs: CUT_MS, batchId: "b1" });
  assert.deepEqual(r.value.retailPrice, { original: 700, special: 450, setAtMs: CUT_MS, lastAtMs: CUT_MS, batchId: "b1" });
});

test("small cuts, fills, fresh products and raises are not specials", () => {
  assert.equal(nextCuts({ pid: PID, cur: null, line: { from: { stockPrice: 650 }, to: { stockPrice: 600 } }, action: "single_edit", atMs: CUT_MS }).changed, false);
  assert.equal(nextCuts({ pid: PID, cur: null, line: { from: { stockPrice: null }, to: { stockPrice: 450 } }, action: "bulk_fill", atMs: CUT_MS }).changed, false);
  const fresh = "p" + (CUT_MS - 3600_000);
  assert.equal(nextCuts({ pid: fresh, cur: null, line: NIZZA_CUT, action: "single_edit", atMs: CUT_MS }).changed, false);
  assert.equal(nextCuts({ pid: PID, cur: null, line: { from: { stockPrice: 450 }, to: { stockPrice: 650 } }, action: "single_edit", atMs: CUT_MS }).changed, false);
});

test("a further cut keeps the first original; a raise or restore stops tracking", () => {
  const a = nextCuts({ pid: PID, cur: null, line: NIZZA_CUT, action: "single_edit", atMs: CUT_MS, batchId: "b1" }).value;
  const b = nextCuts({ pid: PID, cur: a, line: { from: { stockPrice: 450 }, to: { stockPrice: 430 } }, action: "single_edit", atMs: CUT_MS + 1, batchId: "b2" });
  assert.deepEqual(b.value.stockPrice, { original: 650, special: 430, setAtMs: CUT_MS, lastAtMs: CUT_MS + 1, batchId: "b2" });
  assert.deepEqual(b.value.retailPrice, a.retailPrice, "untouched field kept");
  const c = nextCuts({ pid: PID, cur: b.value, line: { from: { stockPrice: 430 }, to: { stockPrice: 600 } }, action: "single_edit", atMs: CUT_MS + 2 });
  assert.equal(c.value.stockPrice, undefined);
  assert.ok(c.value.retailPrice);
  const d = nextCuts({ pid: PID, cur: c.value, line: { from: { retailPrice: 450 }, to: { retailPrice: 700 } }, action: "restore", atMs: CUT_MS + 3 });
  assert.equal(d.value, null, "node removed when nothing is tracked");
});

test("planCutRevert: only fields still at the special, cut before the receipt", () => {
  const cuts = nextCuts({ pid: PID, cur: null, line: NIZZA_CUT, action: "single_edit", atMs: CUT_MS }).value;
  const p = planCutRevert({ cuts, live: { stockPrice: 450, retailPrice: 450 }, receiptMs: CUT_MS + 1000 });
  assert.deepEqual(p.from, { stockPrice: 450, retailPrice: 450 });
  assert.deepEqual(p.to, { stockPrice: 650, retailPrice: 700 });
  const onlyStock = planCutRevert({ cuts, live: { stockPrice: 450, retailPrice: 500 }, receiptMs: CUT_MS + 1000 });
  assert.deepEqual(onlyStock.fields, ["stockPrice"]);
  assert.equal(planCutRevert({ cuts, live: { stockPrice: 450, retailPrice: 450 }, receiptMs: CUT_MS - 1 }).skip, "receipt_before_special");
  assert.equal(planCutRevert({ cuts, live: { stockPrice: 500, retailPrice: 500 }, receiptMs: CUT_MS + 1 }).skip, "price_changed_since_special");
  assert.equal(planCutRevert({ cuts: null, live: {}, receiptMs: 1 }).skip, "not_on_special");
});

test("trigger: a price batch writes /special_cuts", async () => {
  const db = fakeDb({});
  await handleBatch(db, "pb_1", { action: "single_edit", atMs: CUT_MS, at: "x", lines: { [PID]: NIZZA_CUT } });
  assert.equal(db.root.special_cuts[PID].stockPrice.original, 650);
});

const RECEIPT = { type: "received", productId: PID, size: "4", qty: 7, from: null, to: "central", ts: "2026-12-12T10:36:24.371Z" };

test("receipt into Central puts stock AND retail back, through an undoable price batch", async () => {
  const db = fakeDb({ products: { [PID]: { name: "Nizza", stockPrice: 450, retailPrice: 450 } } });
  await handleBatch(db, "pb_1", { action: "single_edit", atMs: CUT_MS, at: "x", lines: { [PID]: NIZZA_CUT } });
  const r = await handleMovement(db, "mv1", RECEIPT, { registry: REG, nowMs: Date.parse("2026-12-12T10:36:30Z") });
  assert.equal(r.reverted, true);
  assert.equal(db.root.products[PID].stockPrice, 650);
  assert.equal(db.root.products[PID].retailPrice, 700);
  assert.equal(Object.keys(db.root.special_cuts?.[PID] || {}).length, 0, "tracking cleared (RTDB drops the empty parent)");
  const [id] = Object.keys(db.root.price_history);
  assert.equal(db.root.price_history[id].action, "bulk_change");
  assert.deepEqual(db.root.price_history[id].lines[PID].to, { stockPrice: 650, retailPrice: 700 });
  assert.ok(db.root.price_reverts[`autocut_mv1`]);
  // a second receipt does nothing
  const again = await handleMovement(db, "mv2", { ...RECEIPT, size: "5" }, { registry: REG, nowMs: Date.parse("2026-12-12T10:37:00Z") });
  assert.notEqual(again.reverted, true);
  assert.equal(db.root.products[PID].stockPrice, 650);
});

test("transfers and refill bookkeeping never end a special", async () => {
  const db = fakeDb({ products: { [PID]: { name: "Nizza", stockPrice: 450, retailPrice: 450 } } });
  await handleBatch(db, "pb_1", { action: "single_edit", atMs: CUT_MS, at: "x", lines: { [PID]: NIZZA_CUT } });
  await handleMovement(db, "t1", { ...RECEIPT, type: "transfer_in", from: "central", to: "hub2" }, { registry: REG });
  await handleMovement(db, "t2", { ...RECEIPT, to: "hub2", reason: "hub2_refill_uncounted" }, { registry: REG });
  await handleMovement(db, "t3", { ...RECEIPT, to: "marathon-pine", reason: null }, { registry: REG });
  assert.equal(db.root.products[PID].stockPrice, 450);
});

test("Junid's WhatsApp stock-in counts at a shop too", () => {
  const loc = (id) => locationOf(REG, id);
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "trophy", reason: "stock-in from Junid's WhatsApp (x)" }, loc), true);
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "trophy", reason: null }, loc), false);
  assert.equal(isSupplierReceipt({ ...RECEIPT, to: "hub2", reason: null }, loc), true);
});

test("trigger: a raise of a tracked field clears it even with a null first guess", async () => {
  const db = fakeDb({});
  await handleBatch(db, "pb_1", { action: "single_edit", atMs: CUT_MS, at: "x", lines: { [PID]: NIZZA_CUT } });
  await handleBatch(db, "pb_2", { action: "single_edit", atMs: CUT_MS + 5, at: "y", lines: { [PID]: { name: "Nizza", from: { stockPrice: 450 }, to: { stockPrice: 600 } } } });
  assert.equal(db.root.special_cuts[PID].stockPrice, undefined);
  assert.ok(db.root.special_cuts[PID].retailPrice, "the other field stays tracked");
});

test("a revert of one field leaves a newer cut of the other field tracked", async () => {
  const db = fakeDb({ products: { [PID]: { name: "Nizza", stockPrice: 450, retailPrice: 500 } },
    special_cuts: { [PID]: { stockPrice: { original: 650, special: 450, setAtMs: CUT_MS }, retailPrice: { original: 700, special: 400, setAtMs: CUT_MS } } } });
  const r = await handleMovement(db, "mv9", RECEIPT, { registry: REG, nowMs: Date.parse("2026-12-12T10:36:30Z") });
  assert.equal(r.reverted, true);
  assert.equal(db.root.products[PID].stockPrice, 650);
  assert.equal(db.root.products[PID].retailPrice, 500, "retail moved since its cut: left alone");
});

// ── CodeRabbit #1195 follow-ups ─────────────────────────────────────────────
const A = { name: "x", from: { stockPrice: 650 }, to: { stockPrice: 450 } };
const B = { name: "x", from: { stockPrice: 450 }, to: { stockPrice: 400 } };

test("replaying a batch never replaces the original price", () => {
  const a = nextCuts({ pid: PID, cur: null, line: A, action: "single_edit", atMs: CUT_MS, batchId: "A" }).value;
  const b = nextCuts({ pid: PID, cur: a, line: B, action: "single_edit", atMs: CUT_MS + 10, batchId: "B" }).value;
  assert.deepEqual([b.stockPrice.original, b.stockPrice.special], [650, 400]);
  const again = nextCuts({ pid: PID, cur: b, line: B, action: "single_edit", atMs: CUT_MS + 10, batchId: "B" });
  assert.equal(again.changed, false);
  const oldA = nextCuts({ pid: PID, cur: b, line: A, action: "single_edit", atMs: CUT_MS, batchId: "A" });
  assert.equal(oldA.changed, false, "a replay of the older batch changes nothing");
});

test("batches out of order end with the first original and the latest special", () => {
  const b = nextCuts({ pid: PID, cur: null, line: B, action: "single_edit", atMs: CUT_MS + 10, batchId: "B" }).value;
  const a = nextCuts({ pid: PID, cur: b, line: A, action: "single_edit", atMs: CUT_MS, batchId: "A" }).value;
  assert.deepEqual([a.stockPrice.original, a.stockPrice.special, a.stockPrice.setAtMs], [650, 400, CUT_MS]);
  // an older RAISE arriving late does not clear a newer cut
  const raise = nextCuts({ pid: PID, cur: a, line: { from: { stockPrice: 600 }, to: { stockPrice: 650 } }, action: "single_edit", atMs: CUT_MS - 5, batchId: "R" });
  assert.equal(raise.changed, false);
});

test("a delivery that landed before the cut was recorded still ends the special", async () => {
  const cutMs = Date.parse("2026-12-13T08:00:00Z");
  const db = fakeDbWithTs({ products: { [PID]: { name: "Nizza", stockPrice: 450, retailPrice: 450 } },
    stock_movements: { mvEarly: { ...RECEIPT, ts: "2026-12-13T08:00:05Z" } } });
  // the receipt trigger ran first and found nothing
  const first = await handleMovement(db, "mvEarly", { ...RECEIPT, ts: "2026-12-13T08:00:05Z" }, { registry: REG, nowMs: cutMs + 6000 });
  assert.notEqual(first.reverted, true);
  const r = await handleBatch(db, "pb_late", { action: "single_edit", atMs: cutMs, at: "x", lines: { [PID]: NIZZA_CUT } }, { registry: REG, nowMs: cutMs + 20000 });
  assert.deepEqual(r.reconciled, [PID]);
  assert.equal(db.root.products[PID].stockPrice, 650);
  assert.equal(db.root.products[PID].retailPrice, 700);
});

// fakeDb + a ts-ordered query over /stock_movements (what receiptsSince uses)
function fakeDbWithTs(seed) {
  const db = fakeDb(seed);
  const ref = db.ref.bind(db);
  db.ref = (p = "") => {
    const r = ref(p);
    if (p !== "stock_movements") return r;
    return { ...r, orderByChild: () => ({ startAt: (iso) => ({ once: async () => {
      const rows = Object.entries(db.root.stock_movements || {}).filter(([, m]) => String(m.ts) >= iso);
      return { forEach: (fn) => rows.forEach(([key, m]) => fn({ key, val: () => m })) };
    } }) }) };
  };
  return db;
}

test("a backward extension needs a real special: not a fresh-product fix, not a small change", () => {
  const fresh = "p" + Date.parse("2026-12-01T00:00:00Z");
  const B2 = { from: { stockPrice: 650 }, to: { stockPrice: 450 } };
  const A2 = { from: { stockPrice: 1000 }, to: { stockPrice: 650 } };
  const b = nextCuts({ pid: fresh, cur: null, line: B2, action: "single_edit", atMs: Date.parse("2026-12-05T00:00:00Z"), batchId: "B" }).value;
  const a = nextCuts({ pid: fresh, cur: b, line: A2, action: "single_edit", atMs: Date.parse("2026-12-02T00:00:00Z"), batchId: "A" });
  assert.equal(a.changed, false, "a cut made while the product was new does not extend the special");
  const small = nextCuts({ pid: PID, cur: b, line: { from: { stockPrice: 680 }, to: { stockPrice: 650 } }, action: "single_edit", atMs: Date.parse("2026-12-02T00:00:00Z"), batchId: "S" });
  assert.equal(small.changed, false, "a small earlier change does not extend it");
});

test("reconcile goes on after a partial revert: each field ends on its own receipt", async () => {
  const t0 = Date.parse("2026-12-13T08:00:00Z");
  const db = fakeDbWithTs({ products: { [PID]: { name: "Nizza", stockPrice: 450, retailPrice: 450 } },
    special_cuts: { [PID]: { retailPrice: { original: 700, special: 450, setAtMs: t0 + 60000, lastAtMs: t0 + 60000, batchId: "R" } } },
    stock_movements: { m1: { ...RECEIPT, ts: "2026-12-13T08:00:30Z" }, m2: { ...RECEIPT, ts: "2026-12-13T08:02:00Z" } } });
  const r = await handleBatch(db, "S", { action: "single_edit", atMs: t0, at: "x", lines: { [PID]: { name: "Nizza", from: { stockPrice: 650 }, to: { stockPrice: 450 } } } }, { registry: REG, nowMs: t0 + 180000 });
  assert.deepEqual(r.reconciled, [PID]);
  assert.equal(db.root.products[PID].stockPrice, 650, "stock: cut at 08:00, received 08:00:30");
  assert.equal(db.root.products[PID].retailPrice, 700, "retail: cut at 08:01, received 08:02");
});

// ── S112: every receive path, opening-period guard, typo cuts ───────────────
const PAST = Date.parse("2026-11-20T00:00:00Z");
const FUTURE = Date.parse("2027-01-31T00:00:00Z");
const RECV_MS = Date.parse(RECEIPT.ts);
const NOW = Date.parse("2026-12-12T10:36:30Z");
const cutSeed = (extra = {}) => ({
  products: { [PID]: { name: "Nizza", stockPrice: 450, retailPrice: 450 } },
  special_cuts: { [PID]: { stockPrice: { original: 650, special: 450, setAtMs: CUT_MS }, retailPrice: { original: 700, special: 450, setAtMs: CUT_MS } } },
  ...extra,
});
const opening = (o) => ({ special_revert: { openingUntilMs: o } });
async function expectRevert(seed, movement, id = "mvS") {
  const db = fakeDb(seed);
  const r = await handleMovement(db, id, movement, { registry: REG, nowMs: NOW });
  assert.equal(r.reverted, true, JSON.stringify(movement));
  assert.equal(db.root.products[PID].stockPrice, 650);
  assert.equal(db.root.products[PID].retailPrice, 700);
  assert.equal(Object.keys(db.root.special_cuts?.[PID] || {}).length, 0, "special_cuts cleared");
  const [bid] = Object.keys(db.root.price_history);
  assert.equal(db.root.price_history[bid].action, "bulk_change");
  assert.ok(db.root.price_reverts[`autocut_${id}`]);
  return db;
}
const untouched = (db) => {
  assert.equal(db.root.products[PID].stockPrice, 450);
  assert.equal(db.root.products[PID].retailPrice, 450);
  assert.ok(db.root.special_cuts[PID].stockPrice);
  assert.equal(db.root.price_history, undefined);
};

test("S112 a. Central intake/receive (reason absent) reverts", async () => { await expectRevert(cutSeed(), RECEIPT); });
test("S112 b. Set Quantity -> Received at Central, with and without a note, reverts", async () => {
  await expectRevert(cutSeed(), { ...RECEIPT, reason: "received" });
  await expectRevert(cutSeed(), { ...RECEIPT, reason: "received — box 2" });
});
test("S112 c. hub receive (hub1, openingUntilMs 0) reverts", async () => {
  await expectRevert(cutSeed(opening({ hub1: 0 })), { ...RECEIPT, to: "hub1" });
});
test("S112 d. shop receive (concrete, opening in the past) reverts", async () => {
  await expectRevert(cutSeed(opening({ concrete: PAST })), { ...RECEIPT, to: "concrete" });
});
test("S112 e. Set Quantity -> Received at a shop reverts", async () => {
  await expectRevert(cutSeed(opening({ concrete: PAST })), { ...RECEIPT, to: "concrete", reason: "received" });
  await expectRevert(cutSeed(opening({ concrete: PAST })), { ...RECEIPT, to: "concrete", reason: "received — box 2" });
});
test("S112 f. WhatsApp stock-in counts at a shop (even in its opening period) and at a hub", async () => {
  const wa = { ...RECEIPT, reason: "stock-in from Junid's WhatsApp (x)" };
  await expectRevert(cutSeed(opening({ concrete: FUTURE })), { ...wa, to: "concrete" });
  await expectRevert(cutSeed(opening({ hub3: FUTURE })), { ...wa, to: "hub3" });
  await expectRevert(cutSeed(), { ...wa, to: "trophy" }); // no node at all: still counts, no period started
});
test("S112 g. new product initial stock at Central (reason absent) reverts", async () => {
  await expectRevert(cutSeed(), { ...RECEIPT, size: "9", qty: 12 });
});

test("S112 h. shop plain receive during its opening period: skipped, prices untouched, skip logged", async () => {
  const db = fakeDb(cutSeed(opening({ concrete: FUTURE })));
  const r = await handleMovement(db, "mvO", { ...RECEIPT, to: "concrete" }, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "opening_period");
  untouched(db);
  assert.equal(db.root.price_reverts.skipped_mvO_cut.why, "opening_period");
  assert.equal(db.root.special_revert.openingUntilMs.concrete, FUTURE, "period not extended");
});
test("S112 i. first plain receive at a location with no opening node starts a 30 day period and does not count", async () => {
  const db = fakeDb(cutSeed());
  const r = await handleMovement(db, "mvN", { ...RECEIPT, to: "marathon-pe" }, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "opening_period_started");
  assert.equal(db.root.special_revert.openingUntilMs["marathon-pe"], RECV_MS + 30 * 24 * 3600 * 1000);
  untouched(db);
  assert.equal(db.root.price_reverts.skipped_mvN_cut.why, "opening_period_started", "visible for a product on special");
  // the next plain receive there is inside the period
  const r2 = await handleMovement(db, "mvN2", { ...RECEIPT, to: "marathon-pe", ts: "2026-12-13T10:00:00Z" }, { registry: REG, nowMs: NOW });
  assert.equal(r2.skip, "opening_period");
  untouched(db);
});
test("S112 i2. a failed opening-node read fails closed: no revert, no period started", async () => {
  const db = fakeDb(cutSeed(opening({ concrete: PAST })));
  const realRef = db.ref.bind(db);
  db.ref = (path) => (String(path).startsWith("special_revert/") ? { once: async () => { throw new Error("network"); }, transaction: async () => { throw new Error("must not start"); } } : realRef(path));
  const r = await handleMovement(db, "mvF", { ...RECEIPT, to: "concrete" }, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "opening_check_failed");
  untouched(db);
});
test("S112 m2. odd prices at the 75% line: 333.33 -> 83.34 is a special, 333.33 -> 83.32 is a typo", () => {
  assert.equal(nextCuts({ pid: PID, cur: null, line: { from: { retailPrice: 333.33 }, to: { retailPrice: 83.34 } }, action: "single_edit", atMs: CUT_MS }).changed, true);
  assert.equal(nextCuts({ pid: PID, cur: null, line: { from: { retailPrice: 333.33 }, to: { retailPrice: 83.32 } }, action: "single_edit", atMs: CUT_MS }).changed, false);
});
test("S112 j. hub plain receive during the hub's opening period does not revert", async () => {
  const db = fakeDb(cutSeed(opening({ hub3: FUTURE })));
  const r = await handleMovement(db, "mvH", { ...RECEIPT, to: "hub3" }, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "opening_period");
  untouched(db);
});
test("S112 k. transfers, refill/display bookkeeping, returns, adjustments, in_transit never revert", async () => {
  for (const m of [
    { ...RECEIPT, type: "transfer_out", from: "central", to: "hub1" },
    { ...RECEIPT, type: "transfer_in", from: "in_transit", to: "hub1" },
    { ...RECEIPT, to: "hub1", reason: "hub1_refill_uncounted" },
    { ...RECEIPT, to: "concrete", reason: "display_registration" },
    { ...RECEIPT, type: "return" },
    { ...RECEIPT, type: "adjustment", reason: "stock-take" },
    { ...RECEIPT, to: "in_transit" },
    { ...RECEIPT, qty: 0 },
  ]) {
    const db = fakeDb(cutSeed(opening({ hub1: 0, concrete: PAST })));
    const r = await handleMovement(db, "mvK", m, { registry: REG, nowMs: NOW });
    assert.ok(r.skip, JSON.stringify(m));
    untouched(db);
  }
});
test("S112 l. product not on special: Central reads nothing extra; a branch plain receive reads only the opening leaf", async () => {
  const reads = [];
  const spy = (db) => { const ref = db.ref.bind(db); db.ref = (p = "") => { const r = ref(p); const once = r.once; r.once = (...a) => { reads.push(p); return once(...a); }; return r; }; return db; };
  let db = spy(fakeDb({ special_revert: { openingUntilMs: { concrete: PAST } } }));
  await handleMovement(db, "mvL1", RECEIPT, { registry: REG, nowMs: NOW });
  assert.deepEqual(reads.filter((p) => p.startsWith("special_revert")), []);
  reads.length = 0;
  db = spy(fakeDb({ special_revert: { openingUntilMs: { concrete: PAST } } }));
  const r = await handleMovement(db, "mvL2", { ...RECEIPT, to: "concrete" }, { registry: REG, nowMs: NOW });
  assert.equal(r.skip, "not_on_special");
  assert.deepEqual(reads.filter((p) => p.startsWith("special_revert")), ["special_revert/openingUntilMs/concrete"]);
  // in an opening period a product that is not on special logs nothing
  db = fakeDb({ special_revert: { openingUntilMs: { concrete: FUTURE } } });
  assert.equal((await handleMovement(db, "mvL3", { ...RECEIPT, to: "concrete" }, { registry: REG, nowMs: NOW })).skip, "opening_period");
  assert.equal(db.root.price_reverts, undefined);
  // a brand-new location starts its period even for a product that is not on special
  db = fakeDb({});
  assert.equal((await handleMovement(db, "mvL4", { ...RECEIPT, to: "trophy" }, { registry: REG, nowMs: NOW })).skip, "opening_period_started");
  assert.equal(db.root.special_revert.openingUntilMs.trophy, RECV_MS + 30 * 24 * 3600 * 1000);
});

test("S112 m. a typo fix (more than 75% off) is not a special; a 30% cut is; a tracked field cut below 25% of its original stops", () => {
  assert.equal(MAX_CUT, 0.75);
  const typo = nextCuts({ pid: PID, cur: null, line: { from: { retailPrice: 6009 }, to: { retailPrice: 600 } }, action: "single_edit", atMs: CUT_MS });
  assert.equal(typo.changed, false);
  const ok = nextCuts({ pid: PID, cur: null, line: { from: { retailPrice: 650 }, to: { retailPrice: 450 } }, action: "single_edit", atMs: CUT_MS });
  assert.equal(ok.changed, true);
  // exactly 75% off still counts
  assert.equal(nextCuts({ pid: PID, cur: null, line: { from: { retailPrice: 800 }, to: { retailPrice: 200 } }, action: "single_edit", atMs: CUT_MS }).changed, true);
  // typo on a tracked field stops tracking it
  const a = nextCuts({ pid: PID, cur: null, line: NIZZA_CUT, action: "single_edit", atMs: CUT_MS, batchId: "b1" }).value;
  const t1 = nextCuts({ pid: PID, cur: a, line: { from: { retailPrice: 450 }, to: { retailPrice: 45 } }, action: "single_edit", atMs: CUT_MS + 1, batchId: "b2" });
  assert.equal(t1.changed, true);
  assert.equal(t1.value.retailPrice, undefined, "retail no longer tracked (45 < 25% of original 700)");
  assert.ok(t1.value.stockPrice, "other field kept");
  // a further cut that stays above 25% of the original keeps tracking
  const t2 = nextCuts({ pid: PID, cur: a, line: { from: { retailPrice: 450 }, to: { retailPrice: 200 } }, action: "single_edit", atMs: CUT_MS + 1, batchId: "b3" });
  assert.equal(t2.value.retailPrice.special, 200);
  assert.equal(t2.value.retailPrice.original, 700);
  // a deep cut of an already-reduced tracked price vs the NEW from (450 -> 100 is 78% off) is also not a special
  const t3 = nextCuts({ pid: PID, cur: a, line: { from: { stockPrice: 450 }, to: { stockPrice: 100 } }, action: "single_edit", atMs: CUT_MS + 2, batchId: "b4" });
  assert.equal(t3.value.stockPrice, undefined);
});

test("S112 n. reconcile path: a shop plain receive counts outside its opening period, not inside", async () => {
  const t0 = Date.parse("2026-12-13T08:00:00Z");
  const line = { name: "Nizza", from: { stockPrice: 650 }, to: { stockPrice: 450 } };
  const mv = { stock_movements: { m1: { ...RECEIPT, to: "concrete", ts: "2026-12-13T08:00:30Z" } } };
  const base = { products: { [PID]: { name: "Nizza", stockPrice: 450, retailPrice: 450 } }, ...mv };
  let db = fakeDbWithTs({ ...base, ...opening({ concrete: PAST }) });
  let r = await handleBatch(db, "S", { action: "single_edit", atMs: t0, at: "x", lines: { [PID]: line } }, { registry: REG, nowMs: t0 + 60000 });
  assert.deepEqual(r.reconciled, [PID]);
  assert.equal(db.root.products[PID].stockPrice, 650);
  db = fakeDbWithTs({ ...base, ...opening({ concrete: FUTURE }) });
  r = await handleBatch(db, "S", { action: "single_edit", atMs: t0, at: "x", lines: { [PID]: line } }, { registry: REG, nowMs: t0 + 60000 });
  assert.deepEqual(r.reconciled, []);
  assert.equal(db.root.products[PID].stockPrice, 450);
  // missing node: not counting, and the reconcile path never starts a period
  db = fakeDbWithTs(base);
  r = await handleBatch(db, "S", { action: "single_edit", atMs: t0, at: "x", lines: { [PID]: line } }, { registry: REG, nowMs: t0 + 60000 });
  assert.deepEqual(r.reconciled, []);
  assert.equal(db.root.special_revert, undefined);
});

// ─── S50-WATCH-PE — watches are Trophy stock, not Marathon PE's (14 Dec 2026) ──
// Run: cd functions && node --test test/s50-watch-pe.test.cjs
//
// Junid asked for this himself. The fix (scripts/refill/s50-watch-pe.mjs) writes
// one explicit target-0 stop row per watch size at Marathon PE and nothing
// else. This simulates the scan on a fixture shaped like the live case — a
// watch policy that speaks for PE and Trophy, a qty-0 PE cell (carried-only
// arming), open AUTO requests at both — and pins:
//   1. before: the fixture really raises / keeps watch work at PE (the bug);
//   2. after the stop rows: ZERO watch intents at PE, and each open PE watch
//      request is withdrawn on the engine's own path (no_longer_needed, R###
//      card deleted) — no human rejection, no cooldown;
//   3. Trophy's watch intents and requests are byte-for-byte unchanged;
//   4. a non-watch PE request (Nike Tech Fleece) is untouched;
//   5. the script's core refuses anything outside stock_targets/marathon-pe
//      and refuses watches really homed at PE (Junid's stop-and-report case).

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { computeRefillPlan } = require("../lib/refill-engine.cjs");
const core = require("../../scripts/refill/s50-watch-pe-core.cjs");

const NOW = Date.parse("2026-12-14T08:00:00.000Z");
const iso = (hoursAgo) => new Date(NOW - hoursAgo * 3600e3).toISOString();

const CONFIG = {
  enabled: true,
  routes: { "marathon-pe": "hub2", trophy: "hub2", hub2: "central" },
  mode: { "marathon-pe": "live", trophy: "live", hub2: "live" },
  productTypes: { clothing: true },
  defaultRunByStore: { "marathon-pe": { M: 2, L: 2 }, trophy: { M: 2, L: 2 }, hub2: { M: 3, L: 3 } },
  categoryPolicy: { watches: { "marathon-pe": { target: 2 }, trophy: { target: 2 } } },
  maxIntentsPerRun: 75,
  maxUnitsPerIntent: 20,
  ruleBasedTargets: true,
  confirmedOutDays: 14,
};
const W = (id, name) => ({ id, name, productType: "clothing", category: "Accessories", subcategory: "Watches", categoryKey: "watches", sizes: ["_"] });
const PRODUCTS = {
  gw1: W("gw1", "Gucci watch green"),
  gw2: W("gw2", "Gucci watch pink gold"),
  ck1: W("ck1", "Calvin Klein watch brown gold"),
  tf1: { id: "tf1", name: "Nike Tech Fleece", productType: "clothing", category: "Clothing", sizes: ["M", "L"] },
};
const WATCHES = ["gw1", "gw2", "ck1"];

const stock = () => ({
  "marathon-pe": { gw1: { _: { qty: 0 } }, gw2: { _: { qty: 0 } }, ck1: { _: { qty: 0 } }, tf1: { M: { qty: 0 }, L: { qty: 0 } } },
  trophy: { gw1: { _: { qty: 0 } }, gw2: { _: { qty: 0 } }, ck1: { _: { qty: 1 } } },
  hub2: { gw1: { _: { qty: 6 } }, gw2: { _: { qty: 6 } }, ck1: { _: { qty: 6 } }, tf1: { M: { qty: 6 }, L: { qty: 6 } } },
  central: {},
});

// Open AUTO requests: every watch at PE (the bug), gw1 at Trophy (stays), the
// Tech Fleece at PE (stays).
const lock = (id, order) => ({ refillId: id, orderId: order, orderCreatedAt: iso(24), qty: 2, source: "hub2", createdAt: iso(24) });
const order = (pid, size) => ({ customerName: "Shop Refill", autoRefill: true, productId: pid, size, createdAt: iso(24), clothingRefillStatus: null, status: "incoming" });
const req = (pid, size, loc) => ({ status: "open", productId: pid, size, qty: 2, requestingLocation: loc, source: "auto", createdAt: iso(24) });
const INFLIGHT = {
  openIndex: {
    "marathon-pe": { gw1: { _: lock("rpe1", "R101-1") }, gw2: { _: lock("rpe2", "R102-1") }, ck1: { _: lock("rpe3", "R103-1") }, tf1: { M: lock("rpe4", "R104-1") } },
    trophy: { gw1: { _: lock("rtr1", "R105-1") } },
  },
  refillRequests: {
    rpe1: req("gw1", "_", "marathon-pe"), rpe2: req("gw2", "_", "marathon-pe"), rpe3: req("ck1", "_", "marathon-pe"),
    rpe4: req("tf1", "M", "marathon-pe"), rtr1: req("gw1", "_", "trophy"),
  },
  orders: { "R101-1": order("gw1", "_"), "R102-1": order("gw2", "_"), "R103-1": order("ck1", "_"), "R104-1": order("tf1", "M"), "R105-1": order("gw1", "_") },
};

const snapshot = (over = {}) => ({
  nowMs: NOW, config: CONFIG, products: PRODUCTS, targets: {},
  targetDecisions: {}, openIndex: {}, refillRequests: {}, orders: {},
  rejectStreak: {}, retryState: {}, movements: [], stock: stock(),
  ...over,
});

// The fix, exactly as the script builds it: judge each PE watch, write its rows.
function stopRows() {
  const judged = WATCHES.map((pid) => core.judgeWatch({
    pid, product: PRODUCTS[pid], peCells: stock()["marathon-pe"][pid], trophyCells: stock().trophy[pid] || {},
    peLocks: INFLIGHT.openIndex["marathon-pe"][pid], peRequests: core.openPeRequestsByPid(INFLIGHT.refillRequests)[pid] || [],
    peTargets: {}, movementsSeen: {},
  }));
  const upd = core.stopUpdate(judged, iso(0), "run1");
  const targets = {};
  for (const [p, v] of Object.entries(upd)) {
    const [, loc, pid, k] = p.split("/");
    ((targets[loc] ||= {})[pid] ||= {})[k] = v;
  }
  return { judged, upd, targets };
}

const intents = (plan, loc, pids) => (plan.intents || []).filter((i) => i.dest === loc && (!pids || pids.includes(i.productId)));
const strip = (arr) => JSON.stringify((arr || []).map((i) => ({ dest: i.dest, pid: i.productId, size: i.size, qty: i.qty, source: i.source })));

test("before the fix: the fixture really wants watches at Marathon PE (the bug)", () => {
  const plan = computeRefillPlan(snapshot());
  assert.ok(intents(plan, "marathon-pe", WATCHES).length > 0, `expected PE watch intents, got ${strip(plan.intents)}`);
  assert.ok(intents(plan, "trophy", WATCHES).length > 0, "Trophy wants watches too");
  const kept = computeRefillPlan(snapshot(INFLIGHT));
  assert.ok(!(kept.closes || []).some((c) => ["rpe1", "rpe2", "rpe3"].includes(c.refillId || c.id)),
    "open PE watch requests are kept while the policy arms PE");
});

test("the fix writes stop rows at Marathon PE only, one per watch size", () => {
  const { judged, upd } = stopRows();
  assert.deepEqual(judged.map((j) => j.verdict), ["stop", "stop", "stop"]);
  assert.deepEqual(Object.keys(upd).sort(), ["stock_targets/marathon-pe/ck1/_", "stock_targets/marathon-pe/gw1/_", "stock_targets/marathon-pe/gw2/_"]);
  for (const v of Object.values(upd)) {
    assert.equal(v.target, 0); assert.equal(v.minQty, 0); assert.equal(v.source, "excluded"); assert.equal(v.batchId, "S50-WATCH-PE");
  }
});

test("after the fix: the scan raises ZERO watch requests at Marathon PE", () => {
  const { targets } = stopRows();
  const plan = computeRefillPlan(snapshot({ targets }));
  assert.deepEqual(intents(plan, "marathon-pe", WATCHES), [], strip(intents(plan, "marathon-pe", WATCHES)));
});

test("after the fix: each open PE watch request is withdrawn no_longer_needed, its R### card deleted", () => {
  const { targets } = stopRows();
  const plan = computeRefillPlan(snapshot({ ...INFLIGHT, targets }));
  const closes = plan.closes || [];
  for (const [pid, rid, oid] of [["gw1", "rpe1", "R101-1"], ["gw2", "rpe2", "R102-1"], ["ck1", "rpe3", "R103-1"]]) {
    const c = closes.find((x) => x.dest === "marathon-pe" && x.pid === pid);
    assert.ok(c, `${pid}: no close in ${JSON.stringify(closes)}`);
    assert.equal(c.reason, "no_longer_needed");
    assert.equal(c.removeOrderId, oid);
    assert.equal(c.refillId, rid);
  }
});

test("Trophy's watch work and the Tech Fleece request are unchanged", () => {
  const { targets } = stopRows();
  const bare = computeRefillPlan(snapshot());
  const fixed = computeRefillPlan(snapshot({ targets }));
  assert.equal(strip(intents(fixed, "trophy")), strip(intents(bare, "trophy")), "Trophy intents identical");
  assert.equal(strip(intents(fixed, "marathon-pe", ["tf1"])), strip(intents(bare, "marathon-pe", ["tf1"])), "Tech Fleece intents identical");
  const bareIn = computeRefillPlan(snapshot(INFLIGHT));
  const fixedIn = computeRefillPlan(snapshot({ ...INFLIGHT, targets }));
  const notPeWatch = (cs) => JSON.stringify((cs || []).filter((c) => !(c.dest === "marathon-pe" && WATCHES.includes(c.pid))));
  assert.equal(notPeWatch(fixedIn.closes), notPeWatch(bareIn.closes), "no other request closes differently (rtr1, rpe4 untouched)");
  assert.ok(!(fixedIn.closes || []).some((c) => ["rtr1", "rpe4"].includes(c.refillId)), "Trophy gw1 and PE Tech Fleece stay open");
});

test("core: stopUpdate refuses any path outside stock_targets/marathon-pe", () => {
  assert.throws(() => core.stopUpdate([{ verdict: "stop", pid: "a/../../trophy", rowKeys: ["_"] }], iso(0)));
});

test("core: a watch with units at PE that no PE request sent is homed there — stop and report", () => {
  const j = core.judgeWatch({ pid: "gw1", product: PRODUCTS.gw1, peCells: { _: { qty: 2 } }, trophyCells: {}, peLocks: {},
    peRequests: [{ id: "rpe1", size: "_", qty: 2, status: "open" }], peTargets: {}, movementsSeen: {} });
  assert.equal(j.verdict, "homed_at_pe");
  assert.equal(j.requested, true);
  assert.deepEqual(core.stopUpdate([j], iso(0)), {}, "nothing written for it");
});

test("core: a watch already stopped at PE writes nothing", () => {
  const j = core.judgeWatch({ pid: "gw1", product: PRODUCTS.gw1, peCells: { _: { qty: 0 } }, trophyCells: {}, peLocks: {}, peRequests: [], peTargets: { _: { target: 0 } }, movementsSeen: {} });
  assert.equal(j.verdict, "already_stopped");
  assert.equal(j.requested, false);
});

test("core: isWatch follows categoryKey when set; the name only decides when it is empty", () => {
  assert.equal(core.isWatch(PRODUCTS.tf1), false);
  assert.equal(core.isWatch({ name: "Watch Dog Sneaker", category: "Footwear" }), false);
  assert.equal(core.isWatch({ name: "Watch Out tee", categoryKey: "tshirts" }), false);
  assert.equal(core.isWatch({ name: "Gucci watch cream gold" }), true);
  assert.equal(core.isWatch({ name: "Gucci GG", categoryKey: "watches" }), true);
});

test("core: the stop rows always cover the one-size '_' cell", () => {
  const keys = core.stopSizeKeys({ product: { sizes: ["One Size"] }, peCells: { One_Size: { qty: 0 } }, peLocks: {}, peRequests: [] });
  assert.ok(keys.includes("_") && keys.includes("One_Size"), JSON.stringify(keys));
});

test("core: each open PE request gets the right clearing path", () => {
  const j = core.judgeWatch({ pid: "gw1", product: PRODUCTS.gw1, peCells: { _: { qty: 0 } }, trophyCells: {},
    peLocks: { _: { refillId: "rLock", orderId: "R1" } },
    peRequests: [
      { id: "rLock", size: "_", qty: 2, status: "open" },
      { id: "rFree", size: "_", qty: 2, status: "open" },
      { id: "rHold", size: "_", qty: 1, status: "open", createdFrom: { via: "on_hold" } },
      { id: "rShadow", size: "_", qty: 1, status: "open", shadow: true },
    ],
    peTargets: {}, movementsSeen: {}, peOrders: { rLock: { status: "incoming", clothingRefillStatus: null } } });
  const path = Object.fromEntries(j.requests.map((r) => [r.id, r.path]));
  assert.deepEqual(path, { rLock: "scan", rFree: "cancel", rHold: "customer", rShadow: "sweep" });
  assert.deepEqual(core.directCancels([j]).map((c) => c.id), ["rFree"], "only the lock-less AUTO row is cancelled by the script");
});

test("core: a locked request whose R### card has started is left to finish, not counted as clearable", () => {
  const j = core.judgeWatch({ pid: "gw1", product: PRODUCTS.gw1, peCells: { _: { qty: 0 } }, trophyCells: {},
    peLocks: { _: { refillId: "rLock", orderId: "R1" } }, peRequests: [{ id: "rLock", size: "_", qty: 2, status: "open" }],
    peTargets: {}, movementsSeen: {}, peOrders: { rLock: { status: "incoming", clothingPlanGen: 3 } } });
  assert.equal(j.requests[0].path, "in_progress");
  assert.equal(j.verdict, "stop", "the stop row still goes in so it is never raised again");
});

test("scan: an open PE watch request with NO engine lock is not withdrawn by the scan — the script's cancel does it", () => {
  const { targets } = stopRows();
  const lockless = { refillRequests: { rFree: req("gw1", "_", "marathon-pe") } };
  const plan = computeRefillPlan(snapshot({ ...lockless, targets }));
  assert.ok(!(plan.closes || []).some((c) => c.refillId === "rFree"), "the scan leaves a lock-less row alone");
  const nowIso = iso(0);
  const out = core.cancelRequestTxn(lockless.refillRequests.rFree, { nowIso, runId: "run1" });
  assert.equal(out.status, "cancelled"); assert.equal(out.cancelReason, "no_longer_needed");
  assert.equal(out.s50WatchPe.run, "run1");
  assert.equal(core.cancelRequestTxn(null, { nowIso, runId: "run1" }), null, "cold null writes nothing and retries");
  assert.equal(core.cancelRequestTxn({ ...lockless.refillRequests.rFree, sentQty: 1 }, { nowIso, runId: "run1" }), undefined, "touched → left");
  assert.equal(core.cancelRequestTxn(req("gw1", "_", "trophy"), { nowIso, runId: "run1" }), undefined, "never a Trophy row");
});

test("core: rollback restores the row it replaced and survives the cold null", () => {
  const prior = { target: 3, minQty: 1, placedBy: "someone" };
  const ours = { target: 0, batchId: "S50-WATCH-PE", runId: "runA" };
  assert.equal(core.rollbackRowTxn(null, prior, "runA"), null, "cold null does not abort");
  assert.deepEqual(core.rollbackRowTxn(ours, prior, "runA"), prior, "the earlier row comes back");
  assert.equal(core.rollbackRowTxn(ours, null, "runA"), null, "a row that was absent is removed");
  assert.equal(core.rollbackRowTxn({ target: 4 }, prior, "runA"), undefined, "a row someone changed since is left");
  assert.equal(core.rollbackRowTxn({ ...ours, runId: "runB" }, prior, "runA"), undefined, "an old file never undoes a later apply's row");
  const before = req("gw1", "_", "marathon-pe");
  assert.deepEqual(core.rollbackRequestTxn({ ...before, status: "cancelled", s50WatchPe: { run: "run1" } }, before, "run1"), before);
  assert.equal(core.rollbackRequestTxn({ ...before, status: "cancelled" }, before, "run1"), undefined);
});

test("core: a later apply never hides an earlier apply's watch from --return and --verify", () => {
  const a = { judged: [{ pid: "gw1", name: "G", requested: true, verdict: "stop", sizes: ["_"], rowKeys: ["_"], requests: [{ id: "rpe1", qty: 2 }] }] };
  const b = { judged: [{ pid: "gw1", name: "G", requested: false, verdict: "already_stopped", sizes: ["_"], rowKeys: [], requests: [] },
                       { pid: "ck1", name: "C", requested: true, verdict: "stop", sizes: ["_"], rowKeys: ["_"], requests: [{ id: "rpe3", qty: 2 }] }] };
  const m = core.mergeApplies([a, b]);
  const gw = m.find((x) => x.pid === "gw1");
  assert.equal(gw.requested, true); assert.equal(gw.verdict, "stop"); assert.equal(gw.requestedQty, 2);
  assert.deepEqual(gw.rowKeys, ["_"]);
  assert.equal(m.find((x) => x.pid === "ck1").requestedQty, 2);
  assert.equal(core.mergeApplies([a, a])[0].requestedQty, 2, "the same request is counted once");
});

test("core: the return works from the apply record, caps at what was asked for, and never repeats", () => {
  const saved = { pid: "gw1", requested: true, verdict: "stop", requestedQty: 2, sizes: ["_"] };
  const m = core.returnMovements(saved, { _: { qty: 3 } }, {}, { uid: "system:s50", name: "t", role: "admin" });
  assert.equal(m.length, 1);
  assert.equal(m[0].type, "transfer_out"); assert.equal(m[0].from, "marathon-pe"); assert.equal(m[0].to, "trophy");
  assert.equal(m[0].qty, 2, "never more than the S50 requests asked for");
  assert.equal(m[0].movementId, "s50wpe_gw1___1");
  assert.deepEqual(core.returnMovements(saved, { _: { qty: 1 } }, { _: [2] }, {}), [], "already returned → nothing more");
  const later = core.returnMovements({ ...saved, requestedQty: 4 }, { _: { qty: 2 } }, { _: [2] }, {});
  assert.equal(later[0].movementId, "s50wpe_gw1___2", "a later tranche gets its own id");
  assert.equal(later[0].qty, 2);
  assert.deepEqual(core.returnMovements({ ...saved, requested: false }, { _: { qty: 2 } }, {}, {}), [], "a watch found only by its PE cell is never moved");
});

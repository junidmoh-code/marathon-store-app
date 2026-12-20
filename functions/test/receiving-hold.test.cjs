// CENTRAL RECEIVE HOLD (S125, Junid 20 Dec 2026), automatic and per product: a product
// received into Central in the last 2 h has its Central-sourced legs (and the hub cells
// Central credited for it) held. Everything else flows. No session, no flag.
const { test } = require("node:test");
const assert = require("node:assert");
const { computeRefillPlan, encodeSizeKey } = require("../lib/refill-engine.cjs");
const hold = require("../lib/receiving-hold.cjs");
const hub3 = require("../lib/hub3-pull.cjs");

const NOW = Date.parse("2026-12-21T10:00:00.000Z");
const CONFIG = {
  enabled: true, mode: { hub2: "live", "marathon-pe": "live" },
  routes: { "marathon-pe": "hub2", hub2: "central" },
  defaultRunRecentSaleDays: 14, staleIntentHours: 48, maxUnitsPerIntent: 20, maxIntentsPerRun: 200, ruleBasedTargets: true,
};
const cell = (qty) => ({ qty, v: 1 });
const PRODUCTS = {
  pA: { name: "A", productType: "clothing", sizes: ["M"] },   // hub2 short, central has stock -> central->hub2
  pB: { name: "B", productType: "clothing", sizes: ["M"] },   // PE short, hub2 has stock    -> hub2->PE
  pC: { name: "C", productType: "clothing", sizes: ["M"] },   // PE short, hub2 has stock; hub2 cell fed by central this session
};
const base = (over = {}) => ({
  nowMs: NOW, config: CONFIG, products: PRODUCTS,
  targets: {
    hub2: { pA: { M: { target: 5, minQty: 2 } } },
    "marathon-pe": { pB: { M: { target: 4, minQty: 2 } }, pC: { M: { target: 4, minQty: 2 } } },
  },
  stock: {
    hub2: { pA: { M: cell(1) }, pB: { M: cell(20) }, pC: { M: cell(20) } },
    central: { pA: { M: cell(50) } },
    "marathon-pe": { pB: { M: cell(0) }, pC: { M: cell(0) } },
  },
  openIndex: {}, refillRequests: {}, orders: {}, movements: [],
  ...over,
});
const keyOf = (i) => `${i.dest}<-${i.source}:${i.productId}`;
const keys = (plan) => plan.intents.map(keyOf).sort();

test("identity: empty hold sets give exactly today's plan", () => {
  const a = computeRefillPlan(base());
  const b = computeRefillPlan(base({ holdSourcePids: new Set(), holdCells: new Set() }));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
  assert.strictEqual(a.held, undefined, "no hold requested: the plan carries no held key");
  assert.ok(keys(a).includes("hub2<-central:pA") && keys(a).includes("marathon-pe<-hub2:pB"), keys(a).join());
});

test("CREATED / NOT CREATED: shop-from-hub flows, the Central-sourced leg is held", () => {
  const plan = computeRefillPlan(base({ holdSourcePids: new Set(["central|pA"]) }));
  assert.ok(keys(plan).includes("marathon-pe<-hub2:pB"), "shop from hub is raised");
  assert.ok(keys(plan).includes("marathon-pe<-hub2:pC"));
  assert.ok(!keys(plan).some((k) => k.endsWith("<-central:pA")), "nothing sourced from central is planned");
  assert.deepStrictEqual(plan.held.intents.map(keyOf), ["hub2<-central:pA"]);
  assert.strictEqual(plan.held.intents[0].heldReason, "central_receiving_product");
});

test("NOTHING AGAINST A HALF-RECEIVED CELL: a hub cell Central just distributed into is held", () => {
  const movements = [{ type: "transfer_out", from: "central", to: "hub2", productId: "pC", size: "M", qty: 6, ts: "2026-12-21T09:30:00.000Z", reason: "initial_distribution" }];
  const withReceive = [{ type: "received", to: "central", productId: "pC", size: "M", qty: 6, ts: "2026-12-21T09:00:00.000Z" }, ...movements];
  const holdCells = hold.centralFedCells({ movements: withReceive, nowMs: NOW, encodeSizeKey });
  assert.deepStrictEqual([...holdCells], ["hub2|pC|M"]);
  const plan = computeRefillPlan(base({ holdSourcePids: new Set(["central|pC"]), holdCells }));
  assert.ok(keys(plan).includes("marathon-pe<-hub2:pB"), "an untouched hub cell still serves the shop");
  assert.ok(!keys(plan).includes("marathon-pe<-hub2:pC"), "the cell Central fed this session is not asked of");
  const h = plan.held.intents.find((i) => i.productId === "pC");
  assert.strictEqual(h.heldReason, "hub_cell_fed_by_central_receive");
  // a send older than the window, to in_transit, from another hub, or of a product NOT received, does not count
  const rcv = { type: "received", to: "central", productId: "pC", size: "M", qty: 9, ts: "2026-12-21T09:00:00Z" };
  const old = hold.centralFedCells({ movements: [
    rcv,
    { from: "central", to: "hub2", productId: "pC", size: "M", qty: 1, ts: "2026-12-21T07:30:00Z" },
    { from: "central", to: "in_transit", productId: "pC", size: "M", qty: 1, ts: "2026-12-21T09:30:00Z" },
    { from: "hub1", to: "hub2", productId: "pC", size: "M", qty: 1, ts: "2026-12-21T09:30:00Z" },
    { from: "central", to: "hub2", productId: "pZ", size: "M", qty: 1, ts: "2026-12-21T09:30:00Z" },
  ], nowMs: NOW, encodeSizeKey });
  assert.strictEqual(old.size, 0);
});

test("CAPS: held Central legs never take a slot from the work that flows", () => {
  const products = {}, targets = { hub2: {}, "marathon-pe": {} }, stock = { hub2: {}, central: {}, "marathon-pe": {} };
  for (let n = 0; n < 6; n++) { // six central->hub2 legs
    const id = `ca${n}`; products[id] = { name: id, productType: "clothing", sizes: ["M"] };
    targets.hub2[id] = { M: { target: 5, minQty: 2 } }; stock.hub2[id] = { M: cell(1) }; stock.central[id] = { M: cell(50) };
  }
  for (let n = 0; n < 2; n++) { // two hub2->PE legs
    const id = `pe${n}`; products[id] = { name: id, productType: "clothing", sizes: ["M"] };
    targets["marathon-pe"][id] = { M: { target: 4, minQty: 2 } }; stock.hub2[id] = { M: cell(20) }; stock["marathon-pe"][id] = { M: cell(0) };
  }
  const cfg = { ...CONFIG, maxIntentsPerRun: 2 };
  const plain = computeRefillPlan(base({ config: cfg, products, targets, stock }));
  const held = computeRefillPlan(base({ config: cfg, products, targets, stock, holdSourcePids: new Set([...Array(6).keys()].map((n) => `central|ca${n}`)) }));
  assert.strictEqual(held.intents.length, 2);
  assert.ok(held.intents.every((i) => i.source === "hub2"), "both slots go to the shop-from-hub work");
  assert.strictEqual(held.held.intents.length, 6);
  assert.ok(!held.errors.some((e) => /circuit breaker/.test(e)), "the held legs never reach the breaker: " + held.errors.join("|"));
  assert.strictEqual(held.policy.maxIntentsPerRun, plain.policy.maxIntentsPerRun, "the cap itself is unchanged");
});

function lockedWorld(over = {}) {
  // hub2 holds an open Central-sourced request for pA; Central's cell is now empty (mid-receive state),
  // so today's plan would close it awaiting_upstream.
  return base({
    stock: { hub2: { pA: { M: cell(1) }, pB: { M: cell(20) } }, central: { pA: { M: cell(0) } }, "marathon-pe": { pB: { M: cell(0) } } },
    openIndex: { hub2: { pA: { M: { refillId: "r1", source: "central", qty: 4, createdAt: "2026-12-21T07:00:00.000Z" } } } },
    refillRequests: { r1: { status: "open", requestingLocation: "hub2", productId: "pA", size: "M", qty: 4, createdAt: "2026-12-21T07:00:00.000Z", createdFrom: { source: "central" } } },
    ...over,
  });
}
test("a Central-sourced lock is left exactly as it is while Central receives (no close, no replacement)", () => {
  const plain = computeRefillPlan(lockedWorld());
  assert.ok(plain.closes.some((c) => c.refillId === "r1"), "baseline: today's plan closes it (awaiting_upstream)");
  const plan = computeRefillPlan(lockedWorld({ holdSourcePids: new Set(["central|pA"]) }));
  assert.strictEqual(plan.closes.filter((c) => c.refillId === "r1").length, 0, "the close waits for the receive to finish");
  assert.deepStrictEqual(plan.held.closes.map((c) => c.refillId), ["r1"]);
  assert.ok(!plan.intents.some((i) => i.productId === "pA"), "and nothing new is raised for it beside the held lock");
  assert.ok(plan.intents.some((i) => i.productId === "pB" && i.source === "hub2"), "the shop leg still flows");
});

test("NO FALSE STATE: a held intent writes no retry op and a held lock writes no streak op", () => {
  const retryState = { hub2: { pA: { M: { retryCount: 1, firstRejectedAt: "2026-12-20T08:00:00.000Z", lastRejectedAt: "2026-12-20T08:00:00.000Z", nextRetryAt: "2026-12-21T08:00:00.000Z", source: "central", lastRejectionReason: "x" } } } };
  const plain = computeRefillPlan(base({ retryState }));
  assert.ok(plain.retryOps.some((o) => o.op === "retry" && o.dest === "hub2"), "baseline: the retry is recorded when the leg is raised");
  const plan = computeRefillPlan(base({ retryState, holdSourcePids: new Set(["central|pA"]) }));
  assert.strictEqual(plan.retryOps.filter((o) => o.dest === "hub2" && o.productId !== "x").filter((o) => o.pid === "pA").length, 0, "no retry parked 24h on a leg that was only held");
  assert.ok(plan.held.intents.some((i) => i.productId === "pA"));
});

test("held legs are not Hub 3 pull candidates and not 'throttled' (same candidates as a plan with nothing held)", () => {
  const plain = computeRefillPlan(base());
  const plan = computeRefillPlan(base({ holdSourcePids: new Set(["central|pA"]) }));
  assert.deepStrictEqual(plan.hub3PullCandidates, plain.hub3PullCandidates);
});

test("RAISED ONCE AFTER CLOSE: the first plan with no hold raises the held leg; once its lock is in, a third raises nothing", () => {
  const during = computeRefillPlan(base({ holdSourcePids: new Set(["central|pA"]) }));
  assert.ok(!during.intents.some((i) => i.productId === "pA"));
  const after = computeRefillPlan(base());
  const raised = after.intents.filter((i) => i.productId === "pA" && i.source === "central");
  assert.strictEqual(raised.length, 1, "exactly one Central leg for the cell");
  // run 2 applied: lock + open request now exist -> the next run raises nothing for it
  const open = { hub2: { pA: { M: { refillId: "r9", source: "central", qty: raised[0].qty, createdAt: new Date(NOW).toISOString() } } } };
  const rr = { r9: { status: "open", requestingLocation: "hub2", productId: "pA", size: "M", qty: raised[0].qty, createdAt: new Date(NOW).toISOString(), createdFrom: { source: "central" } } };
  const third = computeRefillPlan(base({ openIndex: open, refillRequests: rr }));
  assert.strictEqual(third.intents.filter((i) => i.productId === "pA").length, 0, "no duplicate of what was already raised");
});

test("Hub 3 pull: G2 keeps an open Hub 3 row while Central receives; G1 never pulls from a Hub 3 cell Central fed", () => {
  const products = { s1: { name: "S", category: "sneakers", productType: "footwear", sizes: ["8"], categoryKey: "sneakers" } };
  const mk = (extra = {}) => ({
    nowMs: NOW, config: { hub3Pull: { mode: "live" } }, products,
    stock: { central: { s1: { 8: cell(5) } }, hub1: {}, hub2: {}, hub3: { s1: { 8: cell(5) } } },
    candidates: [], refillRequests: { h1: { status: "open", requestingLocation: "hub1", productId: "s1", size: "8", qty: 2, createdAt: new Date(NOW - 3600e3).toISOString(), createdFrom: { via: "hub3_pull", source: "hub3" } } },
    openIndex: {}, movements: [], reservations: {}, proven: {}, ...extra,
  });
  const plain = hub3.planHub3Pull(mk());
  assert.ok(plain.withdrawals.some((w) => w.refillId === "h1" && w.cancelReason === "central_has_stock"), "baseline: withdrawn because Central 'has stock'");
  const held = hub3.planHub3Pull(mk({ holdPids: new Set(["s1"]) }));
  assert.ok(!held.withdrawals.some((w) => w.refillId === "h1"), "during a receive the row stays");
  const cand = [{ dest: "hub1", pid: "s1", size: "8", sizeKey: "8", have: 0, target: 3, deficit: 3 }];
  const g1 = hub3.planHub3Pull(mk({ refillRequests: {}, stock: { central: {}, hub1: {}, hub2: {}, hub3: { s1: { 8: cell(5) } } }, candidates: cand, holdCells: new Set(["hub3|s1|8"]) }));
  assert.strictEqual(g1.intents.length, 0);
  assert.ok(g1.skipped.hub3_received_from_central_this_session >= 1, JSON.stringify(g1.skipped));
});

test("holdSummary + freezeCentralShadow", () => {
  const plan = computeRefillPlan(base({ holdSourcePids: new Set(["central|pA"]) }));
  const s = hold.holdSummary({ holdPids: new Set(["pA"]), holdCells: new Set(), held: plan.held });
  assert.strictEqual(s.intents, 1); assert.deepStrictEqual(s.byDest, { hub2: 1 }); assert.ok(s.sample.length === 1);
  const node = { hub2: { pX: { M: { qty: 1, source: "hub3" } } } };
  const prev = { hub2: { pX: { M: { qty: 9, source: "central" }, L: { qty: 2, source: "central" } } } };
  assert.strictEqual(hold.freezeCentralShadow(prev, node, new Set(["pX"])), 1, "only the Central entry the run did not recompute is kept");
  assert.strictEqual(hold.freezeCentralShadow(prev, { hub2: {} }, new Set(["pOther"])), 0, "another product is recomputed as normal");
  assert.strictEqual(node.hub2.pX.L.qty, 2); assert.strictEqual(node.hub2.pX.M.source, "hub3");
});

test("a hub-sourced lock never GROWS into a source cell Central's distribution credited this session (shrinking stays allowed)", () => {
  const mk = (over = {}) => base({
    targets: { "marathon-pe": { pB: { M: { target: 10, minQty: 2 } } } },
    stock: { hub2: { pB: { M: cell(20) } }, central: {}, "marathon-pe": { pB: { M: cell(0) } } },
    openIndex: { "marathon-pe": { pB: { M: { refillId: "r5", source: "hub2", qty: 2, createdAt: "2026-12-21T07:00:00.000Z" } } } },
    refillRequests: { r5: { status: "open", requestingLocation: "marathon-pe", productId: "pB", size: "M", qty: 2, createdAt: "2026-12-21T07:00:00.000Z", createdFrom: { source: "hub2" } } },
    ...over,
  });
  const plain = computeRefillPlan(mk());
  const grown = plain.resizes.find((r) => r.refillId === "r5");
  assert.ok(grown, "fixture: today's plan must resize this request, otherwise the test guards nothing: " + JSON.stringify(plain.resizes));
  assert.ok(grown.to > grown.from, "baseline: today's plan grows the request");
  const held = computeRefillPlan(mk({ holdSourcePids: new Set(["central|pB"]), holdCells: new Set(["hub2|pB|M"]) }));
  assert.ok(!held.resizes.some((r) => r.refillId === "r5" && r.to > r.from), "no growth into a cell Central just credited");
});

test("a lock-less Central-sourced open row is left alone while Central receives; a hub-sourced one is still judged", () => {
  const mk = (over = {}) => base({
    stock: { hub2: { pA: { M: cell(9) }, pB: { M: cell(20) } }, central: { pA: { M: cell(50) } }, "marathon-pe": { pB: { M: cell(9) } } },
    refillRequests: {
      rc: { status: "open", requestingLocation: "hub2", productId: "pA", size: "M", qty: 4, createdAt: "2026-12-21T06:00:00.000Z", createdFrom: { source: "central" } },
      rh: { status: "open", requestingLocation: "marathon-pe", productId: "pB", size: "M", qty: 4, createdAt: "2026-12-21T06:00:00.000Z", createdFrom: { source: "hub2" } },
    },
    ...over,
  });
  const plain = computeRefillPlan(mk());
  const ids = (p) => p.satisfiedClosures.map((c) => c.refillId).sort();
  assert.ok(ids(plain).includes("rc"), "fixture: today's plan must satisfy-close this row, otherwise the test guards nothing: " + JSON.stringify(ids(plain)));
  const held = computeRefillPlan(mk({ holdSourcePids: new Set(["central|pA"]) }));
  assert.ok(!ids(held).includes("rc"), "the Central-sourced row stays open");
  assert.deepStrictEqual(held.held.satisfied.map((c) => c.refillId), ["rc"]);
  if (ids(plain).includes("rh")) assert.ok(ids(held).includes("rh"), "the hub-sourced row is still judged");
});

test("Hub 3: no bigger replacement from a Hub 3 cell Central fed, and no pull for a product being received", () => {
  const products = { s1: { name: "S", category: "sneakers", productType: "footwear", sizes: ["8"], categoryKey: "sneakers" } };
  const cand = [{ dest: "hub1", pid: "s1", size: "8", sizeKey: "8", have: 0, target: 3, deficit: 3 }];
  const mk = (extra = {}) => ({
    nowMs: NOW, config: { hub3Pull: { mode: "live" } }, products,
    stock: { central: {}, hub1: {}, hub2: {}, hub3: { s1: { 8: cell(5) } } },
    candidates: cand, refillRequests: {}, openIndex: {}, movements: [], reservations: {}, proven: {}, ...extra,
  });
  const plain = hub3.planHub3Pull(mk());
  assert.ok(!plain.skipped.central_receiving_this_product, "baseline: the product is not skipped for this reason");
  const rec = hub3.planHub3Pull(mk({ holdPids: new Set(["s1"]) }));
  assert.strictEqual(rec.intents.length, 0);
  assert.ok(rec.skipped.central_receiving_this_product >= 1);
  assert.deepStrictEqual([...hold.receivedPids({ movements: [
    { type: "received", to: "central", productId: "s1", ts: "2026-12-21T09:00:00Z" },
    { type: "received", to: "hub2", productId: "s2", ts: "2026-12-21T09:00:00Z" },
    { type: "received", to: "central", productId: "s3", ts: "2026-12-21T07:00:00Z" },
  ], nowMs: NOW })], ["s1"]);
});

test("Hub 3 zero-size SUPERSEDE honours the hold: no bigger replacement from a Hub 3 cell Central fed, or for a product being received", () => {
  const products = { s1: { name: "S", category: "sneakers", productType: "footwear", sizes: ["8", "9"], categoryKey: "sneakers" } };
  const mk = (extra = {}) => ({
    nowMs: NOW, config: { hub3Pull: { mode: "live", zeroSize: "live" } }, products,
    stock: { central: {}, hub1: { s1: { 9: cell(3) } }, hub2: {}, hub3: { s1: { 8: cell(6) } } },
    candidates: [],
    refillRequests: { h1: { status: "open", requestingLocation: "hub1", productId: "s1", size: "8", qty: 1, createdAt: new Date(NOW - 3600e3).toISOString(), createdFrom: { via: "hub3_pull", source: "hub3", step: 1, target: 4 } } },
    openIndex: {}, movements: [], reservations: {}, proven: {}, ...extra,
  });
  const plain = hub3.planHub3Pull(mk());
  assert.ok(plain.intents.some((i) => i.supersedes === "h1"), "fixture: today's plan raises a bigger replacement: " + JSON.stringify(plain.intents));
  const fed = hub3.planHub3Pull(mk({ holdCells: new Set(["hub3|s1|8"]) }));
  assert.ok(!fed.intents.some((i) => i.supersedes === "h1"), "a Hub 3 cell Central fed this session is not pulled from");
  const rec = hub3.planHub3Pull(mk({ holdPids: new Set(["s1"]) }));
  assert.ok(!rec.intents.some((i) => i.supersedes === "h1"), "nor a product Central is receiving");
});

test("the streak RESET is not written when Central (the denier) is held", () => {
  // marathon-pe was refused by hub2 (a human reject); hub2's cell now reads empty -> resetWorthy.
  const mk = (over = {}) => base({
    targets: { "marathon-pe": { pB: { M: { target: 4, minQty: 2 } } } },
    stock: { hub2: { pB: { M: cell(20) } }, central: {}, "marathon-pe": { pB: { M: cell(0) } } },
    rejectStreak: { "marathon-pe": { pB: { M: { count: 1, by: "central", lastAt: "2026-12-20T08:00:00.000Z", lastHas: 5 } } } },
    ...over,
  });
  const plain = computeRefillPlan(mk());
  const resets = (p) => p.streakOps.filter((o) => o.op === "reset" && o.dest === "marathon-pe");
  assert.ok(resets(plain).length >= 1, "fixture: today's plan resets the streak: " + JSON.stringify(plain.streakOps));
  assert.strictEqual(resets(computeRefillPlan(mk({ holdSourcePids: new Set(["central|pB"]) }))).length, 0, "no strike state moves while the denier is mid-receive");
});

test("PER PRODUCT: a product received in the window is held; every other Central leg flows", () => {
  // pA is Central-sourced for hub2; pD is another Central-sourced product that was NOT received.
  const products = { ...PRODUCTS, pD: { name: "D", productType: "clothing", sizes: ["M"] } };
  const mk = (over = {}) => base({ products,
    targets: { hub2: { pA: { M: { target: 5, minQty: 2 } }, pD: { M: { target: 5, minQty: 2 } } }, "marathon-pe": { pB: { M: { target: 4, minQty: 2 } } } },
    stock: { hub2: { pA: { M: cell(1) }, pD: { M: cell(1) }, pB: { M: cell(20) } }, central: { pA: { M: cell(50) }, pD: { M: cell(50) } }, "marathon-pe": { pB: { M: cell(0) } } },
    ...over });
  const plain = computeRefillPlan(mk());
  assert.ok(keys(plain).includes("hub2<-central:pA") && keys(plain).includes("hub2<-central:pD"), keys(plain).join());
  const held = computeRefillPlan(mk({ holdSourcePids: hold.holdSourcePids(hold.receivedPids({ movements: [{ type: "received", to: "central", productId: "pA", ts: "2026-12-21T09:30:00Z" }], nowMs: NOW })) }));
  assert.ok(!keys(held).includes("hub2<-central:pA"), "the just-received product waits");
  assert.ok(keys(held).includes("hub2<-central:pD"), "a Central leg for an untouched product is still raised");
  assert.ok(keys(held).includes("marathon-pe<-hub2:pB"));
  assert.deepStrictEqual(held.held.intents.map(keyOf), ["hub2<-central:pA"]);
});

test("WINDOW: 2 h from the product's LATEST receive; the edge is pinned", () => {
  const mv = (ts, extra = {}) => ({ type: "received", to: "central", productId: "pA", ts, ...extra });
  const at = (ms) => new Date(ms).toISOString();
  assert.strictEqual(hold.HOLD_WINDOW_MS, 2 * 3600e3);
  assert.deepStrictEqual([...hold.receivedPids({ movements: [mv(at(NOW - 2 * 3600e3))], nowMs: NOW })], ["pA"], "exactly 2 h ago is still held");
  assert.deepStrictEqual([...hold.receivedPids({ movements: [mv(at(NOW - 2 * 3600e3 - 1))], nowMs: NOW })], [], "a millisecond past 2 h is released");
  assert.deepStrictEqual([...hold.receivedPids({ movements: [mv(at(NOW - 3 * 3600e3)), mv(at(NOW - 600e3))], nowMs: NOW })], ["pA"], "a later receive extends the hold");
  assert.deepStrictEqual([...hold.receivedPids({ movements: [mv(at(NOW + 3600e3))], nowMs: NOW })], ["pA"], "a future-dated receive holds (safe direction)");
  assert.deepStrictEqual([...hold.receivedPids({ movements: [mv(at(NOW - 600e3), { to: "hub2" }), mv(at(NOW - 600e3), { type: "transfer_out" })], nowMs: NOW })], [], "only a `received` INTO central counts");
});

test("a sale-driven Central send (no receive of that product in the window) holds nothing: the no-receive plan is untouched", () => {
  const movements = [{ type: "transfer_out", from: "central", to: "hub2", productId: "pA", size: "M", qty: 4, ts: "2026-12-21T09:30:00Z", reason: "hub2_auto_refill" }];
  assert.strictEqual(hold.centralFedCells({ movements, nowMs: NOW, encodeSizeKey }).size, 0);
  assert.strictEqual(hold.receivedPids({ movements, nowMs: NOW }).size, 0);
  const a = computeRefillPlan(base({ movements }));
  const b = computeRefillPlan(base({ movements, holdSourcePids: hold.holdSourcePids(hold.receivedPids({ movements, nowMs: NOW })), holdCells: hold.centralFedCells({ movements, nowMs: NOW, encodeSizeKey }) }));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
});

test("Hub 3 withdraws a Hub 3 row as central_has_stock for an UNTOUCHED product, keeps it for a received one", () => {
  const products = { s1: { name: "S", category: "sneakers", productType: "footwear", sizes: ["8"], categoryKey: "sneakers" }, s2: { name: "S2", category: "sneakers", productType: "footwear", sizes: ["8"], categoryKey: "sneakers" } };
  const row = (pid) => ({ status: "open", requestingLocation: "hub1", productId: pid, size: "8", qty: 2, createdAt: new Date(NOW - 3600e3).toISOString(), createdFrom: { via: "hub3_pull", source: "hub3" } });
  const p = hub3.planHub3Pull({ nowMs: NOW, config: { hub3Pull: { mode: "live" } }, products,
    stock: { central: { s1: { 8: cell(5) }, s2: { 8: cell(5) } }, hub1: {}, hub2: {}, hub3: { s1: { 8: cell(5) }, s2: { 8: cell(5) } } },
    candidates: [], refillRequests: { h1: row("s1"), h2: row("s2") }, openIndex: {}, movements: [], reservations: {}, proven: {}, holdPids: new Set(["s1"]) });
  assert.ok(p.withdrawals.some((w) => w.refillId === "h2" && w.cancelReason === "central_has_stock"), "the untouched product is withdrawn as normal");
  assert.ok(!p.withdrawals.some((w) => w.refillId === "h1"), "the received product's row stays");
});

test("IDENTITY: a send from Central 1 h ago of a product received 2.5 h ago holds nothing (no receive inside the window)", () => {
  const at = (ms) => new Date(ms).toISOString();
  const movements = [
    { type: "received", to: "central", productId: "pC", size: "M", qty: 9, ts: at(NOW - 2.5 * 3600e3) },
    { type: "transfer_out", from: "central", to: "hub2", productId: "pC", size: "M", qty: 3, ts: at(NOW - 3600e3) },
  ];
  assert.strictEqual(hold.centralFedCells({ movements, nowMs: NOW, encodeSizeKey }).size, 0);
  assert.strictEqual(hold.receivedPids({ movements, nowMs: NOW }).size, 0);
});

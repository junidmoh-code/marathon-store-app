// S70-DIVISION (Junid, 11 Dec 2026): every save asks "Marathon or Trophy?"
// first; Marathon → Marathon PE then Concrete, Trophy → Trophy then Pine;
// sneakers then choose Hub 1 or Hub 2, and Hub 3 follows; clothing keeps Hub 2.
// Every confirm moves stock on the spot and no Source request is ever written.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const ia = require("../lib/intake-autosolve.cjs");

const NOW = 1_796_940_000_000;
const pol = (n) => ({ target: n, minQty: 1 });
const cells = (m) => Object.fromEntries(Object.entries(m).map(([k, q]) => [k, { qty: q }]));
const RUN = { "6": 3, "7": 3, "8": 3, "9": 3 };
const tee = (x = {}) => ({ name: "Test tee", brand: "Boss", category: "Clothing", productType: "clothing", categoryKey: "t-shirts", sizes: ["S", "M", "L"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...x });
const shoe = (x = {}) => ({ name: "Test runner", brand: "Nike", category: "Footwear", productType: "sneaker", categoryKey: "sneakers", sizes: ["6", "7", "8", "9"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...x });
const world = (extra = {}) => makeFakeDb({
  users: { u1: { permissions: ["product_admin"] } },
  config: { refillEngine: {
    enabled: true, ruleBasedTargets: true,
    categoryPolicy: {
      "t-shirts": { perSize: true, "marathon-pe": pol(2), trophy: pol(2), concrete: pol(2), "marathon-pine": pol(2), hub2: pol(3) },
      sneakers: { perSize: true, "marathon-pe": pol(1), trophy: pol(1), concrete: pol(1), "marathon-pine": pol(1) },
    },
    footwearRunByLocation: { hub1: RUN, hub2: RUN },
    policyGroups: { "footwear-all": { policy: { hub3: { target: 2 } } } },
  } },
  ...extra,
});
const held = (db, loc, pid) => Object.entries(readAt(db.state.root, `stock/${loc}/${pid}`) || {}).reduce((t, [k, c]) => t + (k === "_meta" ? 0 : Math.max(Number(c?.qty) || 0, 0)), 0);
const noRequests = (db) => {
  assert.equal(readAt(db.state.root, "refill_requests") ?? null, null, "intake wrote a refill request");
  assert.equal(readAt(db.state.root, "refill_engine/open") ?? null, null, "intake wrote an engine lock");
};
const rec = (db, pid) => readAt(db.state.root, `settings/autosolve/intake/${pid}`);
let t = 0;
/** Tap every size of a step; returns units moved. */
async function tapStep(db, pid, step) {
  const r = rec(db, pid);
  let moved = 0;
  for (const k of Object.keys(r.steps?.[step]?.lines || {})) {
    // eslint-disable-next-line no-await-in-loop
    const res = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid, step, key: k }, nowMs: NOW + (++t) * 61000 });
    moved += res.qty || 0;
  }
  return moved;
}
const centralTotal = (db, pid) => held(db, "central", pid);

async function run({ product, pid, central, division, hub }) {
  const db = world({ products: { [pid]: product }, stock: { central: { [pid]: cells(central) } } });
  const start = Object.values(central).reduce((a, b) => a + b, 0);
  const d = await ia.decideIntake({ db, pid, product, nowMs: NOW });
  assert.equal(d.decided, "ask", "every save asks first");
  assert.equal(rec(db, pid).status, "ask"); assert.equal(rec(db, pid).flow, "division");
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid, shop: division }, nowMs: NOW });
  const r1 = rec(db, pid);
  const [shop, side] = division === "trophy" ? ["trophy", "marathon-pine"] : ["marathon-pe", "concrete"];
  assert.equal(r1.steps.s1.loc, shop); assert.equal(r1.steps.s2.loc, side);
  const moved = { [shop]: await tapStep(db, pid, "s1") };
  moved[side] = await tapStep(db, pid, "s2");
  if (product.category === "Footwear") {
    assert.equal(rec(db, pid).status, "pending", "a sneaker waits for its hub choice");
    assert.equal(rec(db, pid).steps.s3 ?? null, null, "no hub step before the choice");
    await ia.chooseSneakerHub({ db, uid: "u1", data: { pid, hub }, nowMs: NOW + (++t) * 61000 });
    const r3 = rec(db, pid);
    assert.equal(r3.steps.s3.loc, hub); assert.equal(r3.steps.s4.loc, "hub3");
    moved[hub] = await tapStep(db, pid, "s3");
    moved.hub3 = await tapStep(db, pid, "s4");
    assert.equal(rec(db, pid).steps.s5 ?? null, null);
  } else {
    const r3 = rec(db, pid);
    assert.equal(r3.steps.s4 ?? null, null, "clothing never gets Hub 3");
    if (r3.steps.s3) { assert.equal(r3.steps.s3.loc, "hub2", "clothing keeps Hub 2"); moved.hub2 = await tapStep(db, pid, "s3"); }
    assert.equal(readAt(db.state.root, `stock/hub1/${pid}`) ?? null, null, "clothing never goes to Hub 1");
  }
  for (const [loc, n] of Object.entries(moved)) assert.equal(held(db, loc, pid), n, `${loc} holds what moved`);
  const out = Object.values(moved).reduce((a, b) => a + b, 0);
  assert.equal(centralTotal(db, pid), start - out, "Central lost exactly what moved");
  assert.equal(rec(db, pid).status, "done");
  noRequests(db);
  return { db, moved, start };
}

test("Marathon clothing, 100 units: Marathon PE, Concrete, Hub 2 at its OWN policy (3 less Marathon PE's 2 = 1 a size, Junid 13 Dec); rest stays at Central", async () => {
  const { moved } = await run({ product: tee(), pid: "pmc", central: { S: 34, M: 33, L: 33 }, division: "marathon-pe" });
  assert.deepEqual(moved, { "marathon-pe": 6, concrete: 6, hub2: 3 });
});
test("Trophy clothing, 3 units: Trophy and Pine only, capped by Central", async () => {
  const { moved } = await run({ product: tee({ brand: "Zara" }), pid: "ptc", central: { S: 1, M: 1, L: 1 }, division: "trophy" });
  assert.equal(moved.trophy + moved["marathon-pine"], 3);
  assert.equal(moved["marathon-pe"], undefined); assert.equal(moved.concrete, undefined);
});
test("Marathon sneaker, Hub 1, 100 pairs: shops 1/size, Hub 1 its run, Hub 3 its run", async () => {
  const { moved } = await run({ product: shoe(), pid: "pms", central: { 6: 25, 7: 25, 8: 25, 9: 25 }, division: "marathon-pe", hub: "hub1" });
  assert.deepEqual(moved, { "marathon-pe": 4, concrete: 4, hub1: 12, hub3: 8 });
});
test("Trophy sneaker, Hub 2, 100 pairs: Trophy, Pine, Hub 2, then Hub 3", async () => {
  const { moved } = await run({ product: shoe({ brand: "Adidas" }), pid: "pts", central: { 6: 25, 7: 25, 8: 25, 9: 25 }, division: "trophy", hub: "hub2" });
  assert.deepEqual(moved, { trophy: 4, "marathon-pine": 4, hub2: 12, hub3: 8 });
});
test("Trophy sneaker, Hub 2, 3 pairs: shops first, the hub and Hub 3 get only what is left", async () => {
  const { moved } = await run({ product: shoe(), pid: "pt3", central: { 6: 1, 7: 1, 8: 1, 9: 0 }, division: "trophy", hub: "hub2" });
  assert.equal(Object.values(moved).reduce((a, b) => a + b, 0), 3);
  assert.equal((moved.hub2 || 0) + (moved.hub3 || 0), 0);
});
test("Marathon sneaker, Hub 1, 3 pairs of one size: Marathon PE 1, Concrete 1, Hub 1 the last", async () => {
  const { moved } = await run({ product: shoe(), pid: "pm3", central: { 6: 3 }, division: "marathon-pe", hub: "hub1" });
  assert.deepEqual(moved, { "marathon-pe": 1, concrete: 1, hub1: 1, hub3: 0 });
});

test("hub choice waits for the shop steps; a bad hub is refused; Hub 3 is never a choice", async () => {
  const p = shoe();
  const db = world({ products: { pw: p }, stock: { central: { pw: cells({ 6: 10 }) } } });
  await ia.decideIntake({ db, pid: "pw", product: p, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "pw", shop: "trophy" }, nowMs: NOW });
  await assert.rejects(ia.chooseSneakerHub({ db, uid: "u1", data: { pid: "pw", hub: "hub1" }, nowMs: NOW }), /first, then the hub/);
  await assert.rejects(ia.chooseSneakerHub({ db, uid: "u1", data: { pid: "pw", hub: "hub3" }, nowMs: NOW }), /Which product and hub/);
  assert.equal(rec(db, "pw").hubChoice ?? null, null, "a refused choice leaves no claim");
  noRequests(db);
});

test("a record opened before S70 (no flow) still finishes on its old steps", async () => {
  const p = shoe();
  const db = world({ products: { po: p }, stock: { central: { po: cells({ 6: 10 }) } },
    settings: { autosolve: { intake: { po: { pid: "po", kind: "sneaker", status: "pending", hub: "hub1", steps: { s1: { loc: "hub1", lines: { "6": { size: "6", qty: 3, want: 3 } } }, s2: { loc: "hub3", lines: { "6": { size: "6", qty: 2, want: 2 } } } } } } } } });
  await tapStep(db, "po", "s1"); await tapStep(db, "po", "s2");
  assert.equal(held(db, "hub1", "po"), 3); assert.equal(held(db, "hub3", "po"), 2);
  assert.equal(rec(db, "po").status, "done");
  noRequests(db);
});

test("planHubThenHub3: chosen hub first, Hub 3 from what is left", () => {
  const out = ia.planHubThenHub3({ product: { sizes: ["6", "7"] }, free: { 6: 4, 7: 1 }, hubRun: { 6: 3, 7: 3 }, hub3Run: { 6: 2, 7: 2 } });
  assert.deepEqual(out.hub.map((l) => l.qty), [3, 1]); assert.deepEqual(out.hub3.map((l) => l.qty), [1]);
});

test("a hub choice whose claim another device took over never overwrites that plan", async () => {
  const p = shoe();
  const db = world({ products: { pr: p }, stock: { central: { pr: cells({ 6: 10 }) } } });
  await ia.decideIntake({ db, pid: "pr", product: p, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "pr", shop: "marathon-pe" }, nowMs: NOW });
  await tapStep(db, "pr", "s1"); await tapStep(db, "pr", "s2");
  const later = NOW + 10 * 3600e3;
  await ia.chooseSneakerHub({ db, uid: "u1", data: { pid: "pr", hub: "hub2" }, nowMs: later });
  assert.equal(rec(db, "pr").hub, "hub2");
  const again = await ia.chooseSneakerHub({ db, uid: "u1", data: { pid: "pr", hub: "hub1" }, nowMs: later + 1 });
  assert.equal(again.already, true); assert.equal(rec(db, "pr").hub, "hub2");
  noRequests(db);
});

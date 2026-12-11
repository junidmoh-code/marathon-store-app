// S66-AUTOSOLVE (Junid, 10 Dec 2026 22:22 + 22:29): sneakers solved at intake.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const ia = require("../lib/intake-autosolve.cjs");
ia.HUB_LEG_WAIT.tries = 0;   // no first-batch trigger runs in the fake

const NOW = 1_796_940_000_000;
const RUN = { "3": 2, "4": 2, "5": 2, "6": 3, "7": 2, "8": 2, "9": 2, "10": 2, "11": 1, "5_5": 2 };
const shoe = (extra = {}) => ({ name: "Timberland 6 inch wheat", brand: "Timberland", category: "Footwear", productType: "sneaker", sizes: ["6", "7", "8", "9"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...extra });
const cells = (m) => Object.fromEntries(Object.entries(m).map(([k, q]) => [k, { qty: q }]));
const world = (extra = {}) => makeFakeDb({
  users: { u1: { permissions: ["product_admin"] }, nobody: { permissions: ["sales"] } },
  config: { refillEngine: { footwearRunByLocation: { hub1: RUN, hub2: RUN }, policyGroups: { "footwear-all": { policy: { hub3: { target: 2 } } } },
    categoryPolicy: { "kids-shoes": { hub1: { sizes: { "30": { target: 2 }, "31": { target: 2 } } }, hub3: { sizes: { "30": { target: 2 }, "31": { target: 2 } } } } } } },
  settings: { autosolve: { patterns: { sneakers: { timberland: { hub: "hub1", n: 43, of: 43 }, nike: { hub: "hub1", n: 281, of: 291 }, alo: { hub: "hub2", n: 4, of: 4 } } } } },
  ...extra,
});
let seq = 0;
const newId = () => `rq${++seq}`;

test("decision: kids always Hub 1, whatever the brand", () => {
  const d = ia.sneakerDecision({ product: shoe({ brand: "Nike", name: "Nike AF1 kids white", sizes: ["30", "31"] }), pattern: { hub: "hub2", n: 1, of: 9 } });
  assert.equal(d.auto, true); assert.equal(d.hub, "hub1"); assert.equal(d.kids, true);
});
test("decision: 100% at one hub with ≥5 products auto-solves; split, small, new, undone do not", () => {
  assert.deepEqual(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub1", n: 43, of: 43 } }).hub, "hub1");
  assert.match(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub1", n: 43, of: 43 } }).reason, /Timberland to Hub 1, 43 of 43/);
  // S67 (Junid, 11 Dec): split, small and new brands now follow the existing
  // routing (majority hub, else the registry's Marathon sneaker hub) and get
  // the pop-up; only Junid's own undo still sends a brand to him.
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub1", n: 281, of: 291 } }).hub, "hub1");
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub2", n: 4, of: 4 } }).hub, "hub2");
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: null }).hub, "hub1");
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: null, defaultHub: "hub2" }).hub, "hub2");
  assert.equal(ia.sneakerDecision({ product: shoe({ brand: "" }), pattern: null }).auto, true);
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub1", n: 43, of: 43 }, blocked: { at: 1 } }).auto, false);
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub3", n: 9, of: 9 } }).hub, "hub1");
});

test("split: enough for both → each gets its policy, the rest stays at Central", () => {
  const sp = ia.splitTwo([{ size: "6", key: "6", avail: 10, wantA: 3, wantB: 2 }]);
  assert.equal(sp.mode, "full");
  assert.deepEqual(sp.a.map((l) => l.qty), [3]); assert.deepEqual(sp.b.map((l) => l.qty), [2]);
});
test("split: short → even between the sides, odd pairs alternate, never above policy, never above Central", () => {
  // 16 pairs over 8 sizes, policies 3+2 per size = 40 → 8 and 8.
  const lines = ["3", "4", "5", "6", "7", "8", "9", "10"].map((s) => ({ size: s, key: s, avail: 2, wantA: 3, wantB: 2 }));
  const sp = ia.splitTwo(lines, "a");
  const ta = sp.a.reduce((t, l) => t + l.qty, 0), tb = sp.b.reduce((t, l) => t + l.qty, 0);
  assert.equal(sp.mode, "even"); assert.equal(ta, 8); assert.equal(tb, 8);
  // odd units alternate across sizes
  const odd = ia.splitTwo([1, 1, 1, 1].map((n, i) => ({ size: String(i + 3), key: String(i + 3), avail: 3, wantA: 3, wantB: 3 })), "a");
  assert.deepEqual(odd.a.map((l) => l.qty), [2, 1, 2, 1]); assert.deepEqual(odd.b.map((l) => l.qty), [1, 2, 1, 2]);
  for (const l of [...sp.a, ...sp.b]) assert.ok(l.qty <= l.want);
});
test("split: stock that covers only one side's policy goes whole to one side, alternating", () => {
  const lines = [{ size: "6", key: "6", avail: 2, wantA: 3, wantB: 2 }, { size: "7", key: "7", avail: 2, wantA: 2, wantB: 2 }];
  const a = ia.splitTwo(lines, "a", { wholeWhenOneCovers: true }), b = ia.splitTwo(lines, "b", { wholeWhenOneCovers: true });
  assert.equal(ia.splitTwo(lines, "a").mode, "even");   // sneakers: always even
  assert.equal(a.mode, "whole"); assert.equal(a.b.length, 0); assert.equal(a.a.reduce((t, l) => t + l.qty, 0), 4);
  assert.equal(b.a.length, 0); assert.equal(b.b.reduce((t, l) => t + l.qty, 0), 4);
});
test("split: a size with nothing is left out (empty sizes are never shown)", () => {
  const sp = ia.splitTwo([{ size: "6", key: "6", avail: 0, wantA: 3, wantB: 2 }, { size: "7", key: "7", avail: 1, wantA: 2, wantB: 2 }], "b");
  assert.deepEqual(sp.a.map((l) => l.size).concat(sp.b.map((l) => l.size)), ["7"]);
});

test("decideIntake: a qualifying brand gets a two-step plan; free stock only", async () => {
  const db = world({ products: { p1: shoe() }, stock: { central: { p1: cells({ 6: 5, 7: 1, 8: 0, 9: 4 }) } } });
  const r = await ia.decideIntake({ db, pid: "p1", product: shoe(), nowMs: NOW });
  assert.equal(r.decided, "pending");
  const rec = readAt(db.state.root, "settings/autosolve/intake/p1");
  assert.equal(rec.hub, "hub1"); assert.equal(rec.steps.s1.loc, "hub1"); assert.equal(rec.steps.s2.loc, "hub3");
  assert.deepEqual(rec.steps.s1.lines["6"], { size: "6", qty: 3, want: 3 });
  assert.deepEqual(rec.steps.s2.lines["6"], { size: "6", qty: 2, want: 2 });
  assert.equal(rec.steps.s1.lines["8"], undefined); assert.equal(rec.steps.s2.lines["8"], undefined);   // nothing there
  const tot = (s) => Object.values(rec.steps[s].lines).reduce((t, l) => t + l.qty, 0);
  assert.ok(tot("s1") + tot("s2") <= 10);
});
test("decideIntake: split brand → the majority hub's pop-up (S67); undone brand → Missing Products; non-fresh / clothing / no stock → nothing", async () => {
  const nike = shoe({ brand: "Nike" });
  const db = world({ products: { p2: nike, p2b: shoe({ brand: "Puma" }) }, stock: { central: { p2: cells({ 6: 5 }), p2b: cells({ 6: 5 }) } } });
  assert.equal((await ia.decideIntake({ db, pid: "p2", product: nike, nowMs: NOW })).decided, "pending");
  const recN = readAt(db.state.root, "settings/autosolve/intake/p2");
  assert.equal(recN.hub, "hub1"); assert.equal(recN.steps.s1.title, "Marathon — Hub 1 refill required"); assert.equal(recN.steps.s2.title, "Concrete — Hub 3 refill required");
  await db.ref("settings/autosolve/blocked/sneakers/puma").set({ at: 1 });
  assert.equal((await ia.decideIntake({ db, pid: "p2b", product: shoe({ brand: "Puma" }), nowMs: NOW })).decided, "missing");
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/p2b").steps, undefined);
  const old = shoe({ createdBy: { uid: "u1", at: NOW - 3_600_000 } });
  assert.ok((await ia.decideIntake({ db, pid: "p3", product: old, nowMs: NOW })).skipped);
  assert.ok((await ia.decideIntake({ db, pid: "p4", product: { ...shoe(), category: "Clothing" }, nowMs: NOW })).skipped);
  assert.ok((await ia.decideIntake({ db, pid: "p5", product: shoe(), nowMs: NOW })).skipped);   // no Central stock
});

test("confirm: one size per tap, Hub 1 before Hub 3, capped at what is free, raised once on a double tap", async () => {
  const p = shoe();
  const db = world({ products: { p1: p }, stock: { central: { p1: cells({ 6: 5, 7: 1, 9: 4 }) } } });
  await ia.decideIntake({ db, pid: "p1", product: p, nowMs: NOW });
  await assert.rejects(ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s2", key: "6" }, nowMs: NOW, newId }), /Hub 1 first/);
  await assert.rejects(ia.confirmIntakeSize({ db, uid: "nobody", data: { pid: "p1", step: "s1", key: "6" }, nowMs: NOW, newId }), /access/);
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s1", key: "6" }, nowMs: NOW, newId });
  assert.equal(r.qty, 3);
  const rq = readAt(db.state.root, `refill_requests/${r.requestId}`);
  assert.equal(rq.requestingLocation, "hub1"); assert.equal(rq.requestSource, "solve"); assert.equal(rq.createdFrom.via, "missing_sneakers");
  assert.ok(rq.earlyRelease && rq.earlyRelease.reason);
  const again = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s1", key: "6" }, nowMs: NOW, newId });
  assert.equal(again.already, true);
  // Someone took Central's last size-9 pairs meanwhile: the tap raises nothing.
  await db.ref("stock/central/p1/9").set({ qty: 0 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/p1");
  for (const k of Object.keys(rec.steps.s1.lines)) if (k !== "6") await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s1", key: k }, nowMs: NOW, newId });
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/p1/done/hub1/9").qty, 0);
  // Hub 3 now: seat + seeds land with its first raised size.
  const recNow = readAt(db.state.root, "settings/autosolve/intake/p1");
  for (const k of Object.keys(recNow.steps.s2.lines)) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s2", key: k }, nowMs: NOW, newId });
  const fin = readAt(db.state.root, "settings/autosolve/intake/p1");
  assert.equal(fin.status, "done");
  assert.ok(fin.historyKey);
  const hist = readAt(db.state.root, `settings/missingProductsSolved/${fin.historyKey}`);
  assert.equal(hist.kind, "autosolve"); assert.match(hist.msg, /Timberland to Hub 1, 43 of 43/); assert.equal(hist.blockPath, "settings/autosolve/blocked/sneakers/timberland");
  if (readAt(db.state.root, "refill_engine/seats/hub3/p1")) assert.ok(readAt(db.state.root, "stock/hub3/p1/6"));
});

// ── CLOTHING ─────────────────────────────────────────────────────────────────
const tee = (extra = {}) => ({ name: "Boss tee white", brand: "Boss", category: "Clothing", productType: "clothing", categoryKey: "t-shirts", sizes: ["S", "M", "L", "XL", "XXL"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...extra });
const pol = (n) => ({ target: n, minQty: 1 });
const clothingWorld = (extra = {}) => makeFakeDb({
  users: { u1: { permissions: ["product_admin"] } },
  config: { refillEngine: { enabled: true, ruleBasedTargets: true, categoryPolicy: { "t-shirts": { perSize: true, "marathon-pe": pol(2), trophy: pol(2), concrete: pol(2), "marathon-pine": pol(2), hub2: pol(3) } } } },
  settings: { autosolve: { patterns: { clothing: { "boss__t-shirts": { shop: "marathon-pe", n: 155, of: 155 } } } } },
  ...extra,
});

test("clothing decision: 100% one shop with ≥5 → auto; split / new / undone → staff choose", () => {
  assert.equal(ia.clothingDecision({ product: tee(), pattern: { shop: "marathon-pe", n: 155, of: 155 } }).shop, "marathon-pe");
  assert.equal(ia.clothingDecision({ product: tee(), pattern: { shop: "marathon-pe", n: 9, of: 10 } }).auto, false);
  assert.equal(ia.clothingDecision({ product: tee(), pattern: null }).auto, false);
  assert.equal(ia.clothingDecision({ product: tee(), pattern: { shop: "trophy", n: 9, of: 9 }, blocked: { at: 1 } }).auto, false);
  assert.equal(ia.SIDE_OF.trophy, "marathon-pine"); assert.equal(ia.SIDE_OF["marathon-pe"], "concrete");
});

test("clothing: 20 pieces → the shop's policy, then Concrete's, the rest stays for Hub 2", async () => {
  const p = tee();
  const db = clothingWorld({ products: { c1: p }, stock: { central: { c1: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  const r = await ia.decideIntake({ db, pid: "c1", product: p, nowMs: NOW });
  assert.equal(r.decided, "pending"); assert.equal(r.side, "concrete");
  const rec = readAt(db.state.root, "settings/autosolve/intake/c1");
  const tot = (s) => Object.values(rec.steps[s].lines).reduce((t, l) => t + l.qty, 0);
  assert.equal(rec.steps.s1.loc, "marathon-pe"); assert.equal(rec.steps.s2.loc, "concrete");
  assert.equal(tot("s1"), 10); assert.equal(tot("s2"), 10);   // 2 per size each, 20 − 20 = 0 left
});

test("clothing short: split evenly between the shop and the Concrete side; one side's worth goes whole, alternating", async () => {
  const p = tee();
  const db = clothingWorld({ products: { c2: p, c3: p }, stock: { central: { c2: cells({ S: 2, M: 2, L: 2, XL: 2, XXL: 2 }), c3: cells({ S: 1, M: 1, L: 1, XL: 1, XXL: 1 }) } } });
  await ia.decideIntake({ db, pid: "c2", product: p, nowMs: NOW });
  const a = readAt(db.state.root, "settings/autosolve/intake/c2");
  const tot = (rec, s) => Object.values(rec.steps[s].lines || {}).reduce((t, l) => t + l.qty, 0);
  // 10 pieces, 10 + 10 wanted: covers exactly one side → whole to one side
  assert.equal(a.mode, "whole"); assert.equal(tot(a, "s1") + tot(a, "s2"), 10);
  await ia.decideIntake({ db, pid: "c3", product: p, nowMs: NOW });
  const b = readAt(db.state.root, "settings/autosolve/intake/c3");
  assert.notEqual(tot(a, "s1") > 0, tot(b, "s1") > 0);   // the next one goes to the other side
});

test("clothing ask → two-tap answer → plan; confirm writes the first-batch shape with seeds", async () => {
  const p = tee({ brand: "Zara" });
  const db = clothingWorld({ products: { c4: p }, stock: { central: { c4: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  assert.equal((await ia.decideIntake({ db, pid: "c4", product: p, nowMs: NOW })).decided, "ask");
  const ch = await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "c4", shop: "trophy" }, nowMs: NOW });
  assert.equal(ch.side, "marathon-pine");
  assert.equal(readAt(db.state.root, "settings/autosolve/answers/clothing/c4").shop, "trophy");
  const rec = readAt(db.state.root, "settings/autosolve/intake/c4");
  assert.equal(rec.status, "pending"); assert.match(rec.reason, /staff chose Trophy/);
  // Size by size on DIFFERENT clocks: nothing is raised until the last size,
  // then every Trophy row lands in one write with one stamp, after its seeds.
  const keys = Object.keys(rec.steps.s1.lines);
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c4", step: "s1", key: keys[0] }, nowMs: NOW, newId });
  assert.equal(r.requestId, null);
  assert.equal(readAt(db.state.root, "stock/hub2/c4/M") ?? null, null);
  let last;
  for (const [i, k] of keys.slice(1).entries()) last = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c4", step: "s1", key: k }, nowMs: NOW + (i + 1) * 60000, newId });
  assert.ok(last.requestId);
  const done = readAt(db.state.root, "settings/autosolve/intake/c4/done/trophy");
  const rows = keys.map((k) => readAt(db.state.root, `refill_requests/${done[k].requestId}`));
  assert.equal(new Set(rows.map((x) => x.createdAt)).size, 1);
  const rq = rows[0];
  assert.equal(rq.requestingLocation, "trophy"); assert.equal(rq.createdFrom.firstBatch, true); assert.equal(rq.createdFrom.hub, "hub2");
  assert.equal(rq.createdFrom.via, "missing_products_solve"); assert.equal(rq.requestSource, "solve");
  const seed = readAt(db.state.root, "stock/hub2/c4/M");
  assert.ok(seed); assert.equal(seed.updatedAt, rq.createdAt); assert.ok(readAt(db.state.root, "stock/trophy/c4/S"));
  // The real first-batch trigger keeps EVERY size's row (none withdrawn as "Hub 2 present").
  // …even with Trophy switched off for first batches (S27, 5 Dec): the
  // intake rows carry the server-only marker and go straight to the shop.
  for (const k of keys) assert.deepEqual(readAt(db.state.root, `refill_engine/autosolve/intakeRows/${done[k].requestId}`).loc, "trophy");
  db.state.root.config.refillEngine.firstBatchOffStores = { trophy: true, "marathon-pe": true };
  const { processFirstBatchRequest } = require("../lib/first-batch.cjs");
  for (const k of keys) await processFirstBatchRequest({ db, requestId: done[k].requestId, nowIso: rq.createdAt });
  for (const k of keys) assert.equal(readAt(db.state.root, `refill_requests/${done[k].requestId}`).status, "open", `size ${k} withdrawn`);
  const k2 = Object.keys(rec.steps.s2.lines)[0];
  const r2 = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c4", step: "s2", key: k2 }, nowMs: NOW, newId });
  const rq2 = readAt(db.state.root, `refill_requests/${r2.requestId}`);
  assert.equal(rq2.requestingLocation, "marathon-pine"); assert.equal(rq2.createdFrom.direct, true); assert.equal(rq2.createdFrom.hub ?? null, null);
});

test("adult hub run: the armed footwear-all group wins over the legacy run", () => {
  const product = { brand: "Timberland", category: "Footwear", subcategory: "Sneakers", sizes: ["6", "7", "12"] };
  const pol = ia.sneakerPolicies({ product, hub: "hub1", kids: false,
    footwearRun: { hub1: { "6": 3, "7": 2, "12": 0 } },
    groupPolicy: { hub1: { sizes: { "7": { target: 3 }, "12": { target: 2 } } } }, hub3Leg: { target: 2 } });
  assert.deepEqual(pol.hubRun, { "6": 3, "7": 3, "12": 2 });
  assert.deepEqual(pol.hub3Run, { "6": 2, "7": 2, "12": 2 });
});

test("confirm caps at the policy less what the destination already holds", async () => {
  const p = { name: "Timberland boot", brand: "Timberland", category: "Footwear", subcategory: "Sneakers", sizes: ["6"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 } };
  const db = makeFakeDb({
    users: { u1: { permissions: ["product_admin"] } },
    settings: { autosolve: { intake: { q1: { pid: "q1", kind: "sneaker", status: "pending", hub: "hub1", steps: { s1: { loc: "hub1", lines: { "6": { size: "6", qty: 3, want: 3 } } } } } } } },
    config: { refillEngine: { policyGroups: { "footwear-all": { armed: true, policy: { hub1: { sizes: { "6": { target: 3 } } }, hub3: { target: 2 } } } } } },
    products: { q1: p },
    stock: { central: { q1: { "6": { qty: 5 } } }, hub1: { q1: { "6": { qty: 2 } } } },
  });
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "q1", step: "s1", key: "6" }, nowMs: NOW, newId });
  assert.equal(r.qty, 1);
});

test("patterns: Junid's 60-day manual solves weigh above where stock sits", () => {
  const ia = require("../lib/intake-autosolve.cjs");
  const P = (brand) => ({ brand, category: "Footwear", productType: "sneaker", name: `${brand} runner`, sizes: ["8", "9"] });
  const cellQ = (q) => ({ "8": { qty: q } });
  const products = {}; const hub1 = {}; const hub2 = {};
  // Nike: 5 at Hub 2, 1 old one still at Hub 1 → split on stock alone…
  for (let i = 0; i < 5; i++) { products[`n${i}`] = P("Nike"); hub2[`n${i}`] = cellQ(1); }
  products.nOld = P("Nike"); hub1.nOld = cellQ(1);
  // …but Junid solved two Nikes to Hub 2 in the last 60 days → Hub 2, certain.
  const manual = { n0: { hub1: 0, hub2: 1 }, n1: { hub1: 0, hub2: 1 } };
  // Puma: 6 at Hub 1 on stock, Junid solved one to each hub → split.
  for (let i = 0; i < 6; i++) { products[`p${i}`] = P("Puma"); hub1[`p${i}`] = cellQ(1); }
  manual.p0 = { hub1: 1, hub2: 0 }; manual.p1 = { hub1: 0, hub2: 1 };
  // Vans: no manual solves, 5 at Hub 1 → stock decides.
  for (let i = 0; i < 5; i++) { products[`v${i}`] = P("Vans"); hub1[`v${i}`] = cellQ(1); }
  const pt = ia.buildSneakerPatterns({ hubRows: { hub1, hub2 }, products, manual });
  assert.equal(pt.nike.hub, "hub2"); assert.equal(pt.nike.by, "manual"); assert.equal(ia.qualifies(pt.nike), true); assert.equal(pt.nike.of, 5);
  assert.equal(ia.qualifies(pt.puma), false);
  assert.equal(pt.vans.by, "stock"); assert.equal(ia.qualifies(pt.vans), true);
  // 1 solve to Hub 1 never beats 100 at Hub 2 (Reebok; Adidas is forced since 11 Dec) (architect review).
  const p2 = {}; const h1 = {}; const h2 = {};
  for (let i = 0; i < 4; i++) { p2[`a1${i}`] = P("Reebok"); h1[`a1${i}`] = cellQ(1); }
  for (let i = 0; i < 100; i++) { p2[`a2${i}`] = P("Reebok"); h2[`a2${i}`] = cellQ(1); }
  const few = ia.buildSneakerPatterns({ hubRows: { hub1: h1, hub2: h2 }, products: p2, manual: { a10: { hub1: 1, hub2: 0 } } });
  assert.ok(few.reebok); assert.equal(ia.qualifies(few.reebok), false);
  // Without manual evidence Nike would be split.
  const plain = ia.buildSneakerPatterns({ hubRows: { hub1, hub2 }, products });
  assert.equal(ia.qualifies(plain.nike), false);
  assert.match(ia.sneakerDecision({ product: P("Nike"), pattern: pt.nike }).reason, /Junid's solves/);
});

test("manual solves: day-paged createdAt read; undone and seat-refused solves do not count; products without hub stock are found", async () => {
  const ia = require("../lib/intake-autosolve.cjs");
  const NOWMS = Date.parse("2026-12-11T00:00:00.000Z");
  const rows = {
    a: { productId: "x1", requestingLocation: "hub2", createdAt: "2026-12-01T10:00:00.000Z", status: "open", createdFrom: { via: "missing_sneakers" } },
    b: { productId: "x2", requestingLocation: "hub1", createdAt: "2026-12-02T10:00:00.000Z", status: "cancelled", cancelReason: "seated_at_other_marathon_hub", createdFrom: { via: "missing_sneakers" } },
    c: { productId: "x3", requestingLocation: "hub1", createdAt: "2026-12-03T10:00:00.000Z", status: "cancelled", cancelReason: "solve_undone", createdFrom: { via: "missing_sneakers" } },
    d: { productId: "x4", requestingLocation: "hub2", createdAt: "2026-12-04T10:00:00.000Z", status: "open", createdFrom: { via: "missing_sneakers", intake: true } },
    e: { productId: "x5", requestingLocation: "hub1", createdAt: "2026-09-01T10:00:00.000Z", status: "open", createdFrom: { via: "missing_sneakers" } },
    f: { productId: "x6", requestingLocation: "hub1", createdAt: "2026-12-05T10:00:00.000Z", status: "fulfilled", createdFrom: { via: "missing_sneakers" } },
  };
  let calls = 0;
  const db = { ref: () => ({ orderByChild: () => ({ startAt: (a) => ({ endAt: (b) => ({ once: async () => { calls++; return { val: () => Object.fromEntries(Object.entries(rows).filter(([, r]) => r.createdAt >= a && r.createdAt <= b)) }; } }) }) }) }) };
  const m = await ia.manualSneakerSolves({ db, nowMs: NOWMS });
  assert.deepEqual(m, { x1: { hub1: 0, hub2: 1 }, x6: { hub1: 1, hub2: 0 } });
  assert.equal(calls, 60);
});

// ─── S66 corrections (Junid, 11 Dec 2026 07:19) ─────────────────────────────
test("§3 Adidas: adult sneakers forced to Hub 2 even when the pattern is split; kids Adidas still Hub 1", () => {
  const adult = ia.sneakerDecision({ product: shoe({ brand: "Adidas", name: "Adidas campus", sizes: ["6", "7"] }), pattern: { hub: "hub2", n: 48, of: 49 } });
  assert.equal(adult.auto, true); assert.equal(adult.hub, "hub2"); assert.equal(adult.forced, true);
  assert.match(adult.reason, /Adidas adult sneakers always go to Hub 2/);
  assert.equal(ia.sneakerDecision({ product: shoe({ brand: " adidas ", sizes: ["8"] }), pattern: null }).hub, "hub2", "no pattern at all, any spelling");
  const kids = ia.sneakerDecision({ product: shoe({ brand: "Adidas", name: "Kids Adidas campus grey", sizes: ["30", "31"] }), pattern: { hub: "hub2", n: 48, of: 48 } });
  assert.equal(kids.hub, "hub1"); assert.equal(kids.kids, true);
  assert.equal(ia.sneakerDecision({ product: shoe({ brand: "Adidas" }), pattern: null, blocked: true }).auto, false, "Junid's own Undo still blocks");
  assert.equal(ia.qualifies({ hub: "hub2", n: 1, of: 3, forced: "hub2" }), true);
});

const sneakerP = (brand) => ({ brand, category: "Footwear", productType: "sneaker", sizes: ["8", "9"], name: `${brand} shoe` });
test("§4 a lone stray pair at one hub while the other holds 20+ of that product never splits the brand", () => {
  const products = {}; const hub1 = {}; const hub2 = {};
  for (let i = 0; i < 5; i++) { products[`v${i}`] = sneakerP("Vans"); hub2[`v${i}`] = cells({ 8: 2, 9: 2 }); }
  hub2.v0 = cells({ 8: 10, 9: 10 });   // 20 at Hub 2
  hub1.v0 = cells({ 8: 1 });           // the one stray at Hub 1
  const pt = ia.buildSneakerPatterns({ hubRows: { hub1, hub2 }, products }).vans;
  assert.equal(pt.hub, "hub2"); assert.equal(pt.n, 5); assert.equal(pt.of, 5); assert.equal(pt.strays, 1);
  assert.equal(ia.qualifies(pt), true);
  // not strays: 2 pairs beside 20, or 1 beside 19
  hub1.v0 = cells({ 8: 2 });
  assert.equal(ia.qualifies(ia.buildSneakerPatterns({ hubRows: { hub1, hub2 }, products }).vans), false);
  hub1.v0 = cells({ 8: 1 }); hub2.v0 = cells({ 8: 10, 9: 9 });
  assert.equal(ia.qualifies(ia.buildSneakerPatterns({ hubRows: { hub1, hub2 }, products }).vans), false);
});
test("§4 a Solve that sent a lone stray to the other hub is not one of Junid's solves", () => {
  const products = {}; const hub2 = {};
  for (let i = 0; i < 5; i++) { products[`n${i}`] = sneakerP("Puma"); hub2[`n${i}`] = cells({ 8: 2 }); }
  hub2.n0 = cells({ 8: 10, 9: 10 });
  const hub1 = { n0: cells({ 9: 1 }) };
  const pt = ia.buildSneakerPatterns({ hubRows: { hub1, hub2 }, products, manual: { n0: { hub1: 1, hub2: 0 }, n1: { hub1: 0, hub2: 1 } } }).puma;
  assert.equal(pt.hub, "hub2"); assert.equal(pt.manual1, 0); assert.equal(ia.qualifies(pt), true);
});
test("§4 brand level: one Solve to one hub beside 20+ to the other is dropped (the Adidas case); 1 beside 19 is not", () => {
  const build = (n2) => {
    const products = {}; const hub2 = {}; const manual = {};
    for (let i = 0; i < n2; i++) { products[`a${i}`] = sneakerP("Asics"); hub2[`a${i}`] = cells({ 8: 2 }); manual[`a${i}`] = { hub1: 0, hub2: 1 }; }
    products.x = sneakerP("Asics"); manual.x = { hub1: 1, hub2: 0 };
    return ia.buildSneakerPatterns({ hubRows: { hub1: {}, hub2 }, products, manual }).asics;
  };
  const p20 = build(20);
  assert.equal(p20.hub, "hub2"); assert.equal(p20.manual1, 0); assert.equal(p20.strays, 1); assert.equal(ia.qualifies(p20), true);
  assert.equal(ia.qualifies(build(19)), false, "1 vs 19 is a real split");
});
test("§4 clothing: a lone stray at the other shop never splits a brand + category", () => {
  const products = {}; const pe = {}; const tr = {};
  for (let i = 0; i < 5; i++) { products[`c${i}`] = { brand: "Nike", category: "Clothing", productType: "clothing", categoryKey: "t-shirts" }; pe[`c${i}`] = cells({ M: 2 }); }
  pe.c0 = cells({ S: 10, M: 10 }); tr.c0 = cells({ M: 1 });
  const pt = ia.buildClothingPatterns({ shopRows: { "marathon-pe": pe, trophy: tr }, products })["nike__t-shirts"];
  assert.equal(pt.shop, "marathon-pe"); assert.equal(pt.n, 5); assert.equal(pt.of, 5); assert.equal(pt.strays, 1);
});

test("§2 a one-size watch is asked about its \"_\" cell: Trophy's watch policy reaches the intake plan, and Pine follows Trophy", () => {
  const engine = require("../lib/refill-engine.cjs");
  const watch = { name: "Watch", brand: "Casio", category: "Accessories", productType: "clothing", categoryKey: "watches", subcategory: "Watches", sizes: ["_"] };
  const config = { enabled: true, ruleBasedTargets: true, subcategoryRunByLocation: { trophy: { Watches: 3 } }, policyFollow: { "marathon-pine": "trophy" } };
  const want = (loc) => ia.clothingWantsForTest({ engine, config, network: null, product: watch, pid: "w1", loc, centralRow: { _: { qty: 9 } } });
  assert.deepEqual(want("trophy"), { _: { size: "_", want: 3 } });
  assert.deepEqual(want("marathon-pine"), { _: { size: "_", want: 3 } });
});
test("§4 brand level: one Solve to Hub 1 while 20+ of the brand's products are STOCKED at Hub 2 (no Solves there) is a stray", () => {
  const products = {}; const hub2 = {};
  for (let i = 0; i < 25; i++) { products[`s${i}`] = sneakerP("Saucony"); hub2[`s${i}`] = cells({ 8: 2 }); }
  products.x = sneakerP("Saucony");
  const pt = ia.buildSneakerPatterns({ hubRows: { hub1: { x: cells({ 8: 2, 9: 1 }) }, hub2 }, products, manual: { x: { hub1: 1, hub2: 0 } } }).saucony;
  // the Solve is dropped, then the lone product at Hub 1 beside 25 at Hub 2 is a stray too
  assert.equal(pt.manual1, 0); assert.equal(pt.strays, 2);
  assert.equal(pt.hub, "hub2"); assert.equal(pt.n, 25); assert.equal(pt.of, 25); assert.equal(ia.qualifies(pt), true);
});
test("§4 clothing brand level: one Trophy product beside 20+ STOCKED at PE is a stray; beside 20 empty seeds it is not", () => {
  const mk = (q) => {
    const products = {}; const pe = {}; const tr = {};
    for (let i = 0; i < 20; i++) { products[`c${i}`] = { brand: "Alo", category: "Clothing", productType: "clothing", categoryKey: "leggings" }; pe[`c${i}`] = cells({ M: q }); }
    products.t = { brand: "Alo", category: "Clothing", productType: "clothing", categoryKey: "leggings" }; tr.t = cells({ M: 5 });
    return ia.buildClothingPatterns({ shopRows: { "marathon-pe": pe, trophy: tr }, products }).alo__leggings;
  };
  const stocked = mk(2);
  assert.equal(stocked.n, 20); assert.equal(stocked.of, 20); assert.equal(stocked.strays, 1);
  const seeds = mk(0);
  assert.equal(seeds.of, 21); assert.equal(seeds.strays, undefined);
});

// ── S67 THE HUB 2 LEG AT INTAKE (Junid, 11 Dec 2026) ───────────────────────────
// After Marathon PE and Concrete, whatever remains raises Hub 2 up to Hub 2's
// engine policy, capped by what is left.
async function runClothing(db, pid, p) {
  await ia.decideIntake({ db, pid, product: p, nowMs: NOW });
  let t = NOW;
  for (const step of ["s1", "s2"]) {
    const rec = readAt(db.state.root, `settings/autosolve/intake/${pid}`);
    for (const k of Object.keys(rec.steps[step].lines || {})) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid, step, key: k }, nowMs: (t += 1000), newId });
  }
  const rec = readAt(db.state.root, `settings/autosolve/intake/${pid}`);
  const rows = Object.entries(readAt(db.state.root, "refill_requests") || {}).filter(([, r]) => r.productId === pid);
  return { rec, rows, hub2: rows.filter(([, r]) => r.requestingLocation === "hub2") };
}
test("S67 clothing: 3 remain after Marathon PE + Concrete → Hub 2 gets exactly those 3", async () => {
  const p = tee();
  // S/M/L: 5 each → 2 PE + 2 Concrete + 1 left; XL/XXL: 4 each → nothing left. 3 remain.
  const db = clothingWorld({ products: { h3: p }, stock: { central: { h3: cells({ S: 5, M: 5, L: 5, XL: 4, XXL: 4 }) } } });
  const { rec, hub2 } = await runClothing(db, "h3", p);
  assert.equal(hub2.reduce((t, [, r]) => t + r.qty, 0), 3);
  assert.deepEqual(hub2.map(([, r]) => r.size).sort(), ["L", "M", "S"]);
  for (const [id, r] of hub2) {
    assert.equal(r.requestSource, "solve"); assert.equal(r.createdFrom.via, "first_batch_hub2_leg"); assert.equal(r.createdFrom.firstBatch, true);
    assert.equal(r.createdFrom.store, "marathon-pe"); assert.ok(r.earlyRelease);
    const lock = readAt(db.state.root, `refill_engine/open/hub2/h3/${r.size}`);
    assert.equal(lock.refillId, id); assert.equal(lock.runId, "first_batch:in_h3"); assert.equal(lock.source, "central");
  }
  assert.equal(rec.status, "done"); assert.equal(rec.hubLeg.hub, "hub2"); assert.equal(rec.hubLeg.units, 3);
  const hist = readAt(db.state.root, `settings/missingProductsSolved/${rec.historyKey}`);
  assert.match(hist.msg, /3 to Hub 2/);
});
test("S67 clothing: 100 remain → Hub 2 gets only its policy (3 a size), the rest stays at Central", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h4: p }, stock: { central: { h4: cells({ S: 24, M: 24, L: 24, XL: 24, XXL: 24 }) } } });
  const { rec, hub2, rows } = await runClothing(db, "h4", p);
  const by = (loc) => rows.filter(([, r]) => r.requestingLocation === loc).reduce((t, [, r]) => t + r.qty, 0);
  assert.equal(by("marathon-pe"), 10); assert.equal(by("concrete"), 10);
  assert.equal(hub2.length, 5); assert.equal(by("hub2"), 15);
  for (const [, r] of hub2) assert.equal(r.qty, 3);
  assert.equal(rec.status, "done");
});
test("S67 clothing: Hub 2's stock and an engine-held Hub 2 size count; the pick of the shop row raises no second leg", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h5: p }, stock: { central: { h5: cells({ S: 24, M: 24, L: 24, XL: 24, XXL: 24 }) }, hub2: { h5: cells({ S: 2 }) } },
    refill_engine: { open: { hub2: { h5: { M: { qty: 3, source: "central", runId: "2026-12-11T07-00", refillId: "engineRow", createdAt: "2026-12-11T07:00:00.000Z" } } } } } });
  const { hub2, rows } = await runClothing(db, "h5", p);
  const q = Object.fromEntries(hub2.map(([, r]) => [r.size, r.qty]));
  assert.equal(q.S, 1);          // policy 3 − 2 already at Hub 2
  assert.equal(q.M, undefined);  // the engine already bookkeeps Hub 2's M
  assert.equal(q.L, 3);
  // Central picks the Marathon PE row for L: the first-batch trigger sees its own finished lock.
  const { processFirstBatchRequest } = require("../lib/first-batch.cjs");
  const [peId, pe] = rows.find(([, r]) => r.requestingLocation === "marathon-pe" && r.size === "L");
  await db.ref(`refill_requests/${peId}`).update({ status: "fulfilled", sentQty: pe.qty });
  const res = await processFirstBatchRequest({ db, requestId: peId, nowIso: new Date(NOW + 60_000).toISOString() });
  assert.notEqual(res.raised, true);
  const after = Object.values(readAt(db.state.root, "refill_requests")).filter((r) => r.productId === "h5" && r.requestingLocation === "hub2" && r.size === "L");
  assert.equal(after.length, 1);
});
test("S67 clothing: nothing planned for the shop or Concrete → Hub 2 still raised at once, no tap", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h6: p }, stock: { central: { h6: cells({ S: 6 }) } } });
  db.state.root.config.refillEngine.categoryPolicy["t-shirts"]["marathon-pe"] = { target: 0 };
  db.state.root.config.refillEngine.categoryPolicy["t-shirts"].concrete = { target: 0 };
  const r = await ia.decideIntake({ db, pid: "h6", product: p, nowMs: NOW });
  assert.equal(r.decided, "nothing");
  const rec = readAt(db.state.root, "settings/autosolve/intake/h6");
  const hub2 = Object.values(readAt(db.state.root, "refill_requests") || {}).filter((x) => x.productId === "h6" && x.requestingLocation === "hub2");
  assert.equal(hub2.length, 1); assert.equal(hub2[0].qty, 3); assert.equal(hub2[0].size, "S"); assert.ok(rec.hubLeg.at);
});
test("S67 hubLegLines: min(policy − on hand, free, cap); bookkept sizes skipped", () => {
  const wants = { S: { size: "S", want: 3 }, M: { size: "M", want: 3 }, L: { size: "L", want: 30 } };
  const out = ia.hubLegLines({ wants, hubRow: { S: { qty: 1 } }, free: { S: 100, M: 1, L: 100 }, queued: new Set(["M"]), cap: 20 });
  assert.deepEqual(out.map((l) => [l.key, l.qty]), [["S", 2], ["L", 20]]);
});

// ── S67 SNEAKERS: the clothing pop-up's flow — Marathon (its hub), then Concrete (Hub 3) ──
async function runSneaker(db, pid, p) {
  const d = await ia.decideIntake({ db, pid, product: p, nowMs: NOW });
  let t = NOW;
  for (const step of ["s1", "s2"]) {
    const rec = readAt(db.state.root, `settings/autosolve/intake/${pid}`);
    for (const k of Object.keys(rec.steps?.[step]?.lines || {})) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid, step, key: k }, nowMs: (t += 1000), newId });
  }
  const rows = Object.values(readAt(db.state.root, "refill_requests") || {}).filter((r) => r.productId === pid);
  const by = (loc) => rows.filter((r) => r.requestingLocation === loc).reduce((s, r) => s + r.qty, 0);
  return { d, rec: readAt(db.state.root, `settings/autosolve/intake/${pid}`), rows, by };
}
test("S67 sneaker, 100 pairs: Marathon's hub gets its policy, Hub 3 its policy, the rest stays at Central", async () => {
  const p = shoe({ brand: "Nike" });   // split brand: before S67 this went to Missing Products with no pop-up
  const db = world({ products: { s100: p }, stock: { central: { s100: cells({ 6: 25, 7: 25, 8: 25, 9: 25 }) } } });
  const { d, rec, by } = await runSneaker(db, "s100", p);
  assert.equal(d.decided, "pending"); assert.equal(rec.hub, "hub1");
  assert.equal(by("hub1"), 3 + 2 + 2 + 2);   // RUN 6:3 7:2 8:2 9:2
  assert.equal(by("hub3"), 8);               // 2 a size
  assert.equal(rec.status, "done");
});
test("S67 sneaker, 3 pairs: all 3 go out, split between Marathon's hub and Hub 3, never above policy", async () => {
  const p = shoe({ brand: "Puma" });   // new brand: the registry's Marathon sneaker hub
  const db = world({ products: { s3: p }, stock: { central: { s3: cells({ 6: 1, 7: 1, 8: 1 }) } } });
  const { rec, by, rows } = await runSneaker(db, "s3", p);
  assert.equal(rec.hub, "hub1");
  assert.equal(by("hub1") + by("hub3"), 3);
  assert.ok(by("hub1") > 0 && by("hub3") > 0);
  for (const r of rows) assert.equal(r.requestSource, "solve");
  assert.equal(rec.status, "done");
});

test("S67 review: a crashed earlier attempt's pending lock is finished, not skipped; nothing-records close with History", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h7: p }, stock: { central: { h7: cells({ S: 24, M: 24, L: 24, XL: 24, XXL: 24 }) } },
    refill_engine: { open: { hub2: { h7: { S: { qty: 3, source: "central", runId: "first_batch:in_h7", pending: true, createdAt: "x" } } } } } });
  const { hub2 } = await runClothing(db, "h7", p);
  assert.equal(hub2.find(([, r]) => r.size === "S")[1].qty, 3);
  assert.equal(readAt(db.state.root, "refill_engine/open/hub2/h7/S").refillId, hub2.find(([, r]) => r.size === "S")[0]);
  const p2 = tee();
  const db2 = clothingWorld({ products: { h8: p2 }, stock: { central: { h8: cells({ S: 6 }) } } });
  db2.state.root.config.refillEngine.categoryPolicy["t-shirts"]["marathon-pe"] = { target: 0 };
  db2.state.root.config.refillEngine.categoryPolicy["t-shirts"].concrete = { target: 0 };
  await ia.decideIntake({ db: db2, pid: "h8", product: p2, nowMs: NOW });
  const rec = readAt(db2.state.root, "settings/autosolve/intake/h8");
  assert.equal(rec.status, "done"); assert.match(readAt(db2.state.root, `settings/missingProductsSolved/${rec.historyKey}`).msg, /3 to Hub 2/);
  assert.equal(rec.seeds.hub2.S, true);
});
test("S67 review: with the product-index flag ON the leg waits for the trigger to judge the shop rows, so none is withdrawn", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h9: p }, stock: { central: { h9: cells({ S: 5, M: 5 }) } } });
  db.state.root.config.refillEngine.refillRequestsProductIdIndex = true;
  db.state.root.config.refillEngine.categoryPolicy["t-shirts"].concrete = { target: 0 };
  await ia.decideIntake({ db, pid: "h9", product: p, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/h9");
  ia.HUB_LEG_WAIT.tries = 0;   // first: confirm every size, the batch lands, the leg is skipped by a held claim
  await db.ref("settings/autosolve/intake/h9/hubLeg").set({ claiming: true, at: NOW + 999_999_999 });
  for (const k of Object.keys(rec.steps.s1.lines)) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "h9", step: "s1", key: k }, nowMs: NOW + 1000, newId });
  await db.ref("settings/autosolve/intake/h9/hubLeg").remove();
  const { processFirstBatchRequest } = require("../lib/first-batch.cjs");
  const shopRows = () => Object.entries(readAt(db.state.root, "refill_requests")).filter(([, r]) => r.productId === "h9" && r.requestingLocation === "marathon-pe");
  let slept = 0;
  const sleep = async () => { slept++; for (const [id, r] of shopRows()) await processFirstBatchRequest({ db, requestId: id, nowIso: r.createdAt }); };
  const after = readAt(db.state.root, "settings/autosolve/intake/h9");
  await ia.raiseHubLeg({ db, pid: "h9", rec: after, product: p, uid: "u1", nowMs: NOW + 2000, newId, waitTries: 5, waitMs: 0, sleep });
  assert.equal(slept, 1);   // waited once, until every shop row held its lock
  for (const [id] of shopRows()) { await processFirstBatchRequest({ db, requestId: id, nowIso: new Date(NOW + 3000).toISOString() }); assert.equal(readAt(db.state.root, `refill_requests/${id}`).status, "open"); }
  const hub2 = Object.values(readAt(db.state.root, "refill_requests")).filter((r) => r.productId === "h9" && r.requestingLocation === "hub2");
  assert.equal(hub2.reduce((t, r) => t + r.qty, 0), 6);   // 3 left a size, Hub 2 policy 3
});
test("S67 CodeRabbit: flag ON and the shop rows still unjudged when the wait ends → no Hub 2 row (the scan raises it later)", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h10: p }, stock: { central: { h10: cells({ S: 5 }) } } });
  db.state.root.config.refillEngine.refillRequestsProductIdIndex = true;
  db.state.root.config.refillEngine.categoryPolicy["t-shirts"].concrete = { target: 0 };
  const { hub2, rec } = await runClothing(db, "h10", p);
  assert.equal(hub2.length, 0);
  assert.equal(rec.hubLeg.none, "shop_rows_unjudged");
  assert.equal(rec.status, "done");
});

// S66-AUTOSOLVE (Junid, 10 Dec 2026 22:22 + 22:29): sneakers solved at intake.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const ia = require("../lib/intake-autosolve.cjs");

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
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub1", n: 281, of: 291 } }).auto, false);
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub2", n: 4, of: 4 } }).auto, false);
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: null }).auto, false);
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub1", n: 43, of: 43 }, blocked: { at: 1 } }).auto, false);
  assert.equal(ia.sneakerDecision({ product: shoe(), pattern: { hub: "hub3", n: 9, of: 9 } }).auto, false);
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
test("decideIntake: split brand → Missing Products record, no plan; non-fresh / clothing / no stock → nothing", async () => {
  const nike = shoe({ brand: "Nike" });
  const db = world({ products: { p2: nike }, stock: { central: { p2: cells({ 6: 5 }) } } });
  assert.equal((await ia.decideIntake({ db, pid: "p2", product: nike, nowMs: NOW })).decided, "missing");
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/p2").steps, undefined);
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
  assert.equal(hist.kind, "autosolve"); assert.match(hist.msg, /Timberland to Hub 1, 43 of 43/);
  if (readAt(db.state.root, "refill_engine/seats/hub3/p1")) assert.ok(readAt(db.state.root, "stock/hub3/p1/6"));
});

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
  settings: { autosolve: { divisionAsk: false, patterns: { sneakers: { timberland: { hub: "hub1", n: 43, of: 43 }, nike: { hub: "hub1", n: 281, of: 291 }, alo: { hub: "hub2", n: 4, of: 4 } } } } },
  ...extra,
});
let seq = 0;
const newId = () => `rq${++seq}`;
// S68: what a place now holds of a product, and "no request was written".
const held = (db, loc, pid) => Object.entries(readAt(db.state.root, `stock/${loc}/${pid}`) || {}).reduce((t, [k, c]) => t + (k === "_meta" ? 0 : Math.max(Number(c?.qty) || 0, 0)), 0);
const noRequests = (db) => {
  assert.equal(readAt(db.state.root, "refill_requests") ?? null, null, "intake wrote a refill request");
  assert.equal(readAt(db.state.root, "refill_engine/open") ?? null, null, "intake wrote an engine lock");
  assert.equal(readAt(db.state.root, "refill_engine/autosolve/intakeRows") ?? null, null, "intake wrote an intake-row marker");
};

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
  assert.equal(recN.hub, "hub1"); assert.equal(recN.steps.s1.title, "Marathon — take to Hub 1 now"); assert.equal(recN.steps.s2.title, "Concrete — take to Hub 3 now");
  await db.ref("settings/autosolve/blocked/sneakers/puma").set({ at: 1 });
  assert.equal((await ia.decideIntake({ db, pid: "p2b", product: shoe({ brand: "Puma" }), nowMs: NOW })).decided, "missing");
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/p2b").steps, undefined);
  const old = shoe({ createdBy: { uid: "u1", at: NOW - 3_600_000 } });
  assert.ok((await ia.decideIntake({ db, pid: "p3", product: old, nowMs: NOW })).skipped);
  assert.ok((await ia.decideIntake({ db, pid: "p4", product: { ...shoe(), category: "Clothing" }, nowMs: NOW })).skipped);
  assert.ok((await ia.decideIntake({ db, pid: "p5", product: shoe(), nowMs: NOW })).skipped);   // no Central stock
});

test("S68 confirm: each tap MOVES that size Central → Hub 1 on the spot, Hub 1 before Hub 3, capped at Central, moved once on a double tap, never a request", async () => {
  const p = shoe();
  const db = world({ products: { p1: p }, stock: { central: { p1: cells({ 6: 5, 7: 1, 9: 4 }) } } });
  await ia.decideIntake({ db, pid: "p1", product: p, nowMs: NOW });
  await assert.rejects(ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s2", key: "6" }, nowMs: NOW }), /Hub 1 first/);
  await assert.rejects(ia.confirmIntakeSize({ db, uid: "nobody", data: { pid: "p1", step: "s1", key: "6" }, nowMs: NOW }), /access/);
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s1", key: "6" }, nowMs: NOW });
  assert.equal(r.qty, 3); assert.equal(r.movementId, "intake_p1_hub1_6");
  assert.equal(readAt(db.state.root, "stock/hub1/p1/6").qty, 3);
  assert.equal(readAt(db.state.root, "stock/central/p1/6").qty, 2);
  const mv = readAt(db.state.root, "stock_movements/intake_p1_hub1_6");
  assert.equal(mv.type, "transfer_out"); assert.equal(mv.from, "central"); assert.equal(mv.to, "hub1"); assert.equal(mv.qty, 3); assert.equal(mv.reason, ia.MOVE_REASON);
  const again = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s1", key: "6" }, nowMs: NOW });
  assert.equal(again.already, true);
  assert.equal(readAt(db.state.root, "stock/hub1/p1/6").qty, 3);   // never twice
  // Someone took Central's last size-9 pairs meanwhile: the tap moves nothing.
  await db.ref("stock/central/p1/9").set({ qty: 0 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/p1");
  for (const k of Object.keys(rec.steps.s1.lines)) if (k !== "6") await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s1", key: k }, nowMs: NOW });
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/p1/done/hub1/9").qty, 0);
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/p1/done/hub1/9").none, "nothing free at Central");
  const recNow = readAt(db.state.root, "settings/autosolve/intake/p1");
  for (const k of Object.keys(recNow.steps.s2.lines)) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p1", step: "s2", key: k }, nowMs: NOW });
  const fin = readAt(db.state.root, "settings/autosolve/intake/p1");
  assert.equal(fin.status, "done");
  const hist = readAt(db.state.root, `settings/missingProductsSolved/${fin.historyKey}`);
  assert.equal(hist.kind, "autosolve"); assert.match(hist.msg, /Timberland to Hub 1, 43 of 43\. Moved on the spot/); assert.equal(hist.blockPath, "settings/autosolve/blocked/sneakers/timberland");
  assert.equal((hist.requestIds || []).length, 0); assert.ok(hist.movementIds.includes("intake_p1_hub1_6"));
  for (const [k, c] of Object.entries(readAt(db.state.root, "stock/hub3/p1") || {})) assert.ok(c.qty > 0, `hub3 ${k} is an empty seed`);
  assert.equal(readAt(db.state.root, "refill_requests") ?? null, null);
});

test("S68 a tap whose bookkeeping failed after the move landed records what really moved, never a second move", async () => {
  const p = shoe();
  const db = world({ products: { p9: p }, stock: { central: { p9: cells({ 6: 5 }) } } });
  await ia.decideIntake({ db, pid: "p9", product: p, nowMs: NOW });
  // The move landed (an earlier tap) but its done-marker did not.
  const m = await ia.moveNow(db, { pid: "p9", size: "6", key: "6", qty: 3, loc: "hub1", uid: "u1", nowIso: new Date(NOW).toISOString() });
  assert.equal(m.ok, true);
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "p9", step: "s1", key: "6" }, nowMs: NOW });
  assert.equal(r.qty, 3);
  assert.equal(readAt(db.state.root, "stock/hub1/p9/6").qty, 3);
  assert.equal(readAt(db.state.root, "stock/central/p9/6").qty, 2);
});

test("S68 the moved cell is trusted as a Solve placement (solved-only places refill and deduct it); a failed move leaves no cell", async () => {
  const p = shoe();
  const db = world({ products: { p8: p }, stock: { central: { p8: cells({ 6: 5 }) } } });
  const iso = new Date(NOW).toISOString();
  const ok = await ia.moveNow(db, { pid: "p8", size: "6", key: "6", qty: 2, loc: "marathon-pine", uid: "u1", nowIso: iso });
  assert.equal(ok.ok, true);
  const c = readAt(db.state.root, "stock/marathon-pine/p8/6");
  assert.equal(c.qty, 2); assert.equal(c.trusted, true); assert.equal(c.trustedVia, "solve");
  const bad = await ia.moveNow(db, { pid: "p8", size: "7", key: "7", qty: 2, loc: "marathon-pine", uid: "u1", nowIso: iso });
  assert.equal(bad.ok, false); assert.equal(bad.reason, "insufficient_stock");
  assert.equal(readAt(db.state.root, "stock/marathon-pine/p8/7") ?? null, null);
});

test("S68 CodeRabbit: an existing EMPTY untrusted cell gets the Solve trust; a cell holding uncounted units does not", async () => {
  const p = shoe();
  const db = world({ products: { p7: p }, stock: { central: { p7: cells({ 6: 5, 7: 5 }) }, "marathon-pine": { p7: { 6: { qty: 0, v: 3, mv: "x" }, 7: { qty: 4, v: 2, mv: "y" } } } } });
  const iso = new Date(NOW).toISOString();
  await ia.moveNow(db, { pid: "p7", size: "6", key: "6", qty: 2, loc: "marathon-pine", uid: "u1", nowIso: iso });
  await ia.moveNow(db, { pid: "p7", size: "7", key: "7", qty: 2, loc: "marathon-pine", uid: "u1", nowIso: iso });
  assert.equal(readAt(db.state.root, "stock/marathon-pine/p7/6").trusted, true);
  assert.equal(readAt(db.state.root, "stock/marathon-pine/p7/7").trusted ?? false, false);
  assert.equal(readAt(db.state.root, "stock/marathon-pine/p7/7").qty, 6);
});

test("S68 Sonnet: a failed move takes back the trust it put on an existing empty cell", async () => {
  const p = shoe();
  const db = world({ products: { p8: p }, stock: { central: { p8: cells({ 6: 0 }) }, "marathon-pine": { p8: { 6: { qty: 0, v: 3, mv: "x" } } } } });
  const r = await ia.moveNow(db, { pid: "p8", size: "6", key: "6", qty: 2, loc: "marathon-pine", uid: "u1", nowIso: new Date(NOW).toISOString() });
  assert.equal(r.ok, false);
  const c = readAt(db.state.root, "stock/marathon-pine/p8/6");
  assert.equal(c.trusted ?? false, false);
  assert.equal(c.v, 3);   // the cell itself is kept
});

test("S68 CodeRabbit round 2: a hand transfer that lands on the empty cell during the move leaves it untrusted", async () => {
  const p = shoe();
  const db = world({ products: { p9: p }, stock: { central: { p9: cells({ 6: 5 }) }, "marathon-pine": { p9: { 6: { qty: 0, v: 3, mv: "x" } } } } });
  const am = require("../lib/admin-movement.cjs");
  const real = am.applyMovementAdmin;
  am.applyMovementAdmin = async (...a) => {
    const r = await real(...a);
    const c = readAt(db.state.root, "stock/marathon-pine/p9/6");
    await db.ref("stock/marathon-pine/p9/6").set({ ...c, qty: c.qty + 3, mv: "hand_1" });   // uncounted units arrive
    return r;
  };
  try {
    const r = await ia.moveNow(db, { pid: "p9", size: "6", key: "6", qty: 2, loc: "marathon-pine", uid: "u1", nowIso: new Date(NOW).toISOString() });
    assert.equal(r.ok, true);
  } finally { am.applyMovementAdmin = real; }
  const c = readAt(db.state.root, "stock/marathon-pine/p9/6");
  assert.equal(c.qty, 5);
  assert.equal(c.trusted ?? false, false);
});

test("S68 CodeRabbit: a writer that throws takes its fresh seed back and the error reaches the tap", async () => {
  const p = shoe();
  const db = world({ products: { p6: p }, stock: { central: { p6: cells({ 6: 5 }) } } });
  const am = require("../lib/admin-movement.cjs");
  const real = am.applyMovementAdmin;
  am.applyMovementAdmin = async () => { throw new Error("boom"); };
  try {
    await assert.rejects(ia.moveNow(db, { pid: "p6", size: "6", key: "6", qty: 2, loc: "hub1", uid: "u1", nowIso: new Date(NOW).toISOString() }), /boom/);
  } finally { am.applyMovementAdmin = real; }
  assert.equal(readAt(db.state.root, "stock/hub1/p6/6") ?? null, null);
});

test("S68 CodeRabbit: an explicit /stock_targets row reaches the intake plan", async () => {
  const p = tee();
  const db = clothingWorld({ products: { t1: p }, stock: { central: { t1: cells({ S: 9 }) } }, stock_targets: { hub2: { t1: { S: { target: 5 } } } } });
  const wants = ia.clothingWantsForTest({ engine: require("../lib/refill-engine.cjs"), config: db.state.root.config.refillEngine, network: await require("../lib/network-load.cjs").loadNetwork(db), product: p, pid: "t1", loc: "hub2", centralRow: { S: { qty: 9 } }, targetRow: { S: { target: 5 } } });
  assert.equal(wants.S.want, 5);   // the explicit row (5), not the category policy (3)
});

test("S68 open refill requests reserve nothing: Central's whole shelf is free to the intake plan", () => {
  const free = ia.freeAtCentral({ S: { qty: 5 }, M: { qty: -1 }, _meta: { x: 1 } }, [{ status: "open", size: "S", qty: 4 }]);
  assert.deepEqual(free, { S: 5, M: 0 });
});

// ── CLOTHING ─────────────────────────────────────────────────────────────────
const tee = (extra = {}) => ({ name: "Boss tee white", brand: "Boss", category: "Clothing", productType: "clothing", categoryKey: "t-shirts", sizes: ["S", "M", "L", "XL", "XXL"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...extra });
const pol = (n) => ({ target: n, minQty: 1 });
const clothingWorld = (extra = {}) => makeFakeDb({
  users: { u1: { permissions: ["product_admin"] } },
  config: { refillEngine: { enabled: true, ruleBasedTargets: true, categoryPolicy: { "t-shirts": { perSize: true, "marathon-pe": pol(2), trophy: pol(2), concrete: pol(2), "marathon-pine": pol(2), hub2: pol(3) } } } },
  settings: { autosolve: { divisionAsk: false, patterns: { clothing: { "boss__t-shirts": { shop: "marathon-pe", n: 155, of: 155 } } } } },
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

test("S68 clothing ask → two-tap answer → plan; each tap moves to Trophy then Pine on the spot; no request, no seed", async () => {
  const p = tee({ brand: "Zara" });
  const db = clothingWorld({ products: { c4: p }, stock: { central: { c4: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  assert.equal((await ia.decideIntake({ db, pid: "c4", product: p, nowMs: NOW })).decided, "ask");
  const ch = await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "c4", shop: "trophy" }, nowMs: NOW });
  assert.equal(ch.side, "marathon-pine");
  assert.equal(readAt(db.state.root, "settings/autosolve/answers/clothing/c4").shop, "trophy");
  const rec = readAt(db.state.root, "settings/autosolve/intake/c4");
  assert.equal(rec.status, "pending"); assert.match(rec.reason, /staff chose Trophy/);
  assert.equal(rec.steps.s1.title, "Take to Trophy now");
  const keys = Object.keys(rec.steps.s1.lines);
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c4", step: "s1", key: keys[0] }, nowMs: NOW });
  assert.equal(r.qty, 2);
  assert.equal(readAt(db.state.root, `stock/trophy/c4/${keys[0]}`).qty, 2);   // moved at the tap, not at the end
  for (const [i, k] of keys.slice(1).entries()) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c4", step: "s1", key: k }, nowMs: NOW + (i + 1) * 60000 });
  assert.equal(held(db, "trophy", "c4"), 10);
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/c4/batch/trophy").moved, true);   // older pop-ups wait for this marker
  assert.equal(readAt(db.state.root, "stock/hub2/c4") ?? null, null);   // no seed anywhere
  const k2 = Object.keys(rec.steps.s2.lines)[0];
  const r2 = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c4", step: "s2", key: k2 }, nowMs: NOW });
  assert.equal(r2.movementId, `intake_c4_marathon-pine_${k2}`);
  assert.equal(readAt(db.state.root, `stock/marathon-pine/c4/${k2}`).qty, 2);
  noRequests(db);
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

// ── THE HUB 2 LEG AT INTAKE (S67; step 3 on the spot since S68) ────────────────
// After Marathon PE and Concrete, whatever remains goes to Hub 2 up to Hub 2's
// engine policy, capped by what is left — confirmed and moved like any step.
async function runClothing(db, pid, p) {
  await ia.decideIntake({ db, pid, product: p, nowMs: NOW });
  let t = NOW;
  for (const step of ["s1", "s2", "s3"]) {
    const rec = readAt(db.state.root, `settings/autosolve/intake/${pid}`);
    for (const k of Object.keys(rec.steps?.[step]?.lines || {})) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid, step, key: k }, nowMs: (t += 1000) });
  }
  return { rec: readAt(db.state.root, `settings/autosolve/intake/${pid}`) };
}
test("S68 clothing: 3 remain after Marathon PE + Concrete → step 3 moves exactly those 3 to Hub 2", async () => {
  const p = tee();
  // S/M/L: 5 each → 2 PE + 2 Concrete + 1 left; XL/XXL: 4 each → nothing left. 3 remain.
  const db = clothingWorld({ products: { h3: p }, stock: { central: { h3: cells({ S: 5, M: 5, L: 5, XL: 4, XXL: 4 }) } } });
  const { rec } = await runClothing(db, "h3", p);
  assert.equal(rec.steps.s3.loc, "hub2"); assert.equal(rec.steps.s3.title, "Take to Hub 2 now");
  assert.deepEqual(Object.keys(rec.steps.s3.lines).sort(), ["L", "M", "S"]);
  assert.equal(held(db, "marathon-pe", "h3"), 10); assert.equal(held(db, "concrete", "h3"), 10); assert.equal(held(db, "hub2", "h3"), 3);
  assert.equal(held(db, "central", "h3"), 0);
  assert.equal(rec.status, "done");
  const hist = readAt(db.state.root, `settings/missingProductsSolved/${rec.historyKey}`);
  assert.match(hist.msg, /3 to Hub 2/);
  noRequests(db);
});
test("S68 clothing: 100 remain → Hub 2 gets only its OWN policy (target 3 less Marathon PE's 2 = 1 a size), the rest stays at Central", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h4: p }, stock: { central: { h4: cells({ S: 24, M: 24, L: 24, XL: 24, XXL: 24 }) } } });
  const { rec } = await runClothing(db, "h4", p);
  assert.equal(held(db, "marathon-pe", "h4"), 10); assert.equal(held(db, "concrete", "h4"), 10); assert.equal(held(db, "hub2", "h4"), 5);
  assert.equal(held(db, "central", "h4"), 120 - 25);
  assert.equal(rec.steps.s3.lines.S.want, 1);
  assert.equal(rec.status, "done");
  noRequests(db);
});
test("S68 + 15 Dec: Hub 2's own stock AND an open Hub 2 request count against its policy (Junid 15 Dec 14:15 replaces 11 Dec 'holds nothing back')", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h5: p }, stock: { central: { h5: cells({ S: 24, M: 24, L: 24, XL: 24, XXL: 24 }) }, hub2: { h5: cells({ S: 2 }) } },
    refill_requests: { engineRow: { productId: "h5", size: "M", qty: 3, requestingLocation: "hub2", status: "open", createdFrom: { engine: true } } } });
  const { rec } = await runClothing(db, "h5", p);
  const q = Object.fromEntries(Object.entries(rec.steps.s3.lines).map(([k, l]) => [k, l.qty]));
  assert.equal(q.S, undefined);   // own policy 1 (3 − Marathon PE's 2), and Hub 2 already holds 2
  assert.equal(q.M, undefined);   // an open request already brings M (never the same stock twice)
  assert.equal(q.L, 1);
  assert.equal(readAt(db.state.root, "refill_requests/engineRow").status, "open");   // intake never touches a request
});
test("S68 clothing: nothing for the shop or Concrete → only step 3, and nothing moves until someone confirms carrying it", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h6: p }, stock: { central: { h6: cells({ S: 6 }) } } });
  db.state.root.config.refillEngine.categoryPolicy["t-shirts"]["marathon-pe"] = { target: 0 };
  db.state.root.config.refillEngine.categoryPolicy["t-shirts"].concrete = { target: 0 };
  const r = await ia.decideIntake({ db, pid: "h6", product: p, nowMs: NOW });
  assert.equal(r.decided, "pending");
  assert.equal(held(db, "hub2", "h6"), 0);   // the server moves nothing on its own
  const rec = readAt(db.state.root, "settings/autosolve/intake/h6");
  assert.deepEqual(rec.steps.s3.lines.S, { size: "S", qty: 3, want: 3 });
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "h6", step: "s3", key: "S" }, nowMs: NOW });
  assert.equal(held(db, "hub2", "h6"), 3);
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/h6").status, "done");
  noRequests(db);
});
test("S68 step 3 waits for steps 1 and 2", async () => {
  const p = tee();
  const db = clothingWorld({ products: { h7: p }, stock: { central: { h7: cells({ S: 5 }) } } });
  await ia.decideIntake({ db, pid: "h7", product: p, nowMs: NOW });
  await assert.rejects(ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "h7", step: "s3", key: "S" }, nowMs: NOW }), /Marathon PE first/);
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
    for (const k of Object.keys(rec.steps?.[step]?.lines || {})) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid, step, key: k }, nowMs: (t += 1000) });
  }
  return { d, rec: readAt(db.state.root, `settings/autosolve/intake/${pid}`), by: (loc) => held(db, loc, pid) };
}
test("S68 sneaker, 100 pairs: Marathon's hub gets its policy, Hub 3 its policy, moved on the spot; the rest stays at Central", async () => {
  const p = shoe({ brand: "Nike" });
  const db = world({ products: { s100: p }, stock: { central: { s100: cells({ 6: 25, 7: 25, 8: 25, 9: 25 }) } } });
  const { d, rec, by } = await runSneaker(db, "s100", p);
  assert.equal(d.decided, "pending"); assert.equal(rec.hub, "hub1");
  assert.equal(by("hub1"), 3 + 2 + 2 + 2);   // RUN 6:3 7:2 8:2 9:2
  assert.equal(by("hub3"), 8);               // 2 a size
  assert.equal(by("central"), 100 - 17);
  assert.equal(rec.status, "done");
  assert.equal(readAt(db.state.root, "refill_requests") ?? null, null);
  // Only real stock lands: no qty-0 seed at either hub for any size (a seed reads as "placed, 0 on hand").
  for (const loc of ["hub1", "hub3"]) for (const [k, c] of Object.entries(readAt(db.state.root, `stock/${loc}/s100`) || {})) assert.ok(c.qty > 0, `${loc} ${k} is an empty seed`);
});
test("S68 sneaker, 3 pairs: all 3 go out, split between Marathon's hub and Hub 3, never above policy", async () => {
  const p = shoe({ brand: "Puma" });
  const db = world({ products: { s3: p }, stock: { central: { s3: cells({ 6: 1, 7: 1, 8: 1 }) } } });
  const { rec, by } = await runSneaker(db, "s3", p);
  assert.equal(rec.hub, "hub1");
  assert.equal(by("hub1") + by("hub3"), 3);
  assert.ok(by("hub1") > 0 && by("hub3") > 0);
  assert.equal(by("central"), 0);
  assert.equal(rec.status, "done");
  assert.equal(readAt(db.state.root, "refill_requests") ?? null, null);
});

// ── S69 (Opus review of #1178) ──────────────────────────────────────────────
test("S69 an old pop-up's HELD shop sizes (done qty, no request, no move) are moved when the step finishes", async () => {
  const p = tee({ brand: "Zara" });
  const db = clothingWorld({ products: { c9: p }, stock: { central: { c9: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  await ia.decideIntake({ db, pid: "c9", product: p, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "c9", shop: "trophy" }, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/c9");
  const keys = Object.keys(rec.steps.s1.lines);
  // The OLD code held the first sizes' confirms: done {qty} with no request.
  for (const k of keys.slice(0, -1)) await db.ref(`settings/autosolve/intake/c9/done/trophy/${k}`).set({ qty: rec.steps.s1.lines[k].qty, at: NOW, by: "u1" });
  // The last size is tapped after the deploy.
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c9", step: "s1", key: keys.at(-1) }, nowMs: NOW + 1000 });
  assert.equal(held(db, "trophy", "c9"), 10);   // every confirmed size moved, not only the last
  for (const k of keys) assert.equal(readAt(db.state.root, `settings/autosolve/intake/c9/done/trophy/${k}`).movementId, `intake_c9_trophy_${k}`);
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/c9/batch/trophy").heldMoved, 8);
  noRequests(db);
});

test("S69 a tap that died after Central's leg resumes with its PLANNED qty — no units lost", async () => {
  const p = tee({ brand: "Zara" });
  const db = clothingWorld({ products: { c8: p }, stock: { central: { c8: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  await ia.decideIntake({ db, pid: "c8", product: p, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "c8", shop: "trophy" }, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/c8");
  const k = Object.keys(rec.steps.s1.lines)[0];
  const mvId = `intake_c8_trophy_${k}`;
  // State left by a crash: claim with plan 2, Central's leg applied and stamped (and a sale since took
  // one more, so Central shows 1), Trophy not credited, no ledger row. Re-judged, only 1 would move.
  await db.ref(`settings/autosolve/intake/c8/done/trophy/${k}`).set({ claiming: true, at: NOW - 120000, by: "u1", plan: { qty: 2 } });
  await db.ref(`stock/central/c8/${k}`).set({ qty: 1, v: 2, mv: "sale1", relMv: mvId, relBefore: 4 });
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c8", step: "s1", key: k }, nowMs: NOW });
  assert.equal(r.qty, 2);
  assert.equal(readAt(db.state.root, `stock/central/c8/${k}`).qty, 1);    // Central's leg not applied twice
  assert.equal(readAt(db.state.root, `stock/trophy/c8/${k}`).qty, 2);     // Trophy gets the planned 2
  assert.equal(readAt(db.state.root, `stock_movements/${mvId}`).qty, 2);
});

test("S69 the intake move writes the central_dispatch row a manual transfer writes", async () => {
  const p = tee({ brand: "Zara", stockPrice: 150 });
  const db = clothingWorld({ products: { c7: p }, stock: { central: { c7: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  await ia.decideIntake({ db, pid: "c7", product: p, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "c7", shop: "trophy" }, nowMs: NOW });
  const k = Object.keys(readAt(db.state.root, "settings/autosolve/intake/c7").steps.s1.lines)[0];
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c7", step: "s1", key: k }, nowMs: NOW });
  const row = readAt(db.state.root, `central_dispatch/intake_c7_trophy_${k}`);
  assert.equal(row.from, "central"); assert.equal(row.to, "trophy"); assert.equal(row.qty, 2); assert.equal(row.costValue, 300);
});

test("S69 a held-size batch that died after Central's leg resumes with the held qty", async () => {
  const p = tee({ brand: "Zara" });
  const db = clothingWorld({ products: { c6: p }, stock: { central: { c6: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  await ia.decideIntake({ db, pid: "c6", product: p, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "c6", shop: "trophy" }, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/c6");
  const keys = Object.keys(rec.steps.s1.lines);
  for (const k of keys.slice(0, -1)) await db.ref(`settings/autosolve/intake/c6/done/trophy/${k}`).set({ qty: rec.steps.s1.lines[k].qty, at: NOW, by: "u1" });
  const k0 = keys[0], mvId = `intake_c6_trophy_${k0}`;
  // Central's leg for k0 already applied (and a sale since leaves 0), Trophy not credited.
  await db.ref(`stock/central/c6/${k0}`).set({ qty: 0, v: 3, mv: "sale9", relMv: mvId, relBefore: 4 });
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c6", step: "s1", key: keys.at(-1) }, nowMs: NOW + 1000 });
  assert.equal(readAt(db.state.root, `stock/trophy/c6/${k0}`).qty, rec.steps.s1.lines[k0].qty);
  assert.equal(readAt(db.state.root, `stock/central/c6/${k0}`).qty, 0);
});

test("S69 a retried move whose dispatch row was lost writes it on the retry", async () => {
  const db = clothingWorld({ products: { c5: tee({ brand: "Zara" }) }, stock: { central: { c5: cells({ S: 4 }) } } });
  const r1 = await ia.moveNow(db, { pid: "c5", size: "S", key: "S", qty: 2, loc: "trophy", uid: "u1", nowIso: new Date(NOW).toISOString() });
  await db.ref(`central_dispatch/${r1.movementId}`).remove();
  const r2 = await ia.moveNow(db, { pid: "c5", size: "S", key: "S", qty: 2, loc: "trophy", uid: "u1", nowIso: new Date(NOW).toISOString() });
  assert.equal(r2.idempotent, true);
  assert.equal(readAt(db.state.root, `central_dispatch/${r1.movementId}`).qty, 2);
  assert.equal(readAt(db.state.root, "stock/trophy/c5/S").qty, 2);
});

test("S69 a held-size resume never moves more than Central held before the first run", async () => {
  const p = tee({ brand: "Zara" });
  const db = clothingWorld({ products: { c4b: p }, stock: { central: { c4b: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) } } });
  await ia.decideIntake({ db, pid: "c4b", product: p, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "c4b", shop: "trophy" }, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/c4b");
  const keys = Object.keys(rec.steps.s1.lines);
  for (const k of keys.slice(0, -1)) await db.ref(`settings/autosolve/intake/c4b/done/trophy/${k}`).set({ qty: 2, at: NOW, by: "u1" });
  const k0 = keys[0], mvId = `intake_c4b_trophy_${k0}`;
  await db.ref(`stock/central/c4b/${k0}`).set({ qty: 0, v: 1, mv: mvId, relMv: mvId, relBefore: 1 });   // first run moved 1 (Central had 1)
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "c4b", step: "s1", key: keys.at(-1) }, nowMs: NOW + 1000 });
  assert.equal(readAt(db.state.root, `stock/trophy/c4b/${k0}`).qty, 1);
});

// ── S69 RESTOCK AT CENTRAL (Junid 11 Dec 12:36) ─────────────────────────────
const OLD = NOW - 30 * 24 * 3600e3;
test("S69 restock of an existing clothing product: same pop-up, round 1, own movement ids; what the shop holds counts", async () => {
  const p = tee({ createdBy: { uid: "u1", deviceId: "d1", at: OLD } });
  const db = clothingWorld({ products: { r1: p }, stock: { central: { r1: cells({ S: 4, M: 4, L: 4, XL: 4, XXL: 4 }) }, "marathon-pe": { r1: cells({ S: 2, M: 1 }) } },
    settings: { autosolve: { divisionAsk: false, patterns: { clothing: { "boss__t-shirts": { shop: "marathon-pe", n: 155, of: 155 } } }, intake: { r1: { pid: "r1", kind: "clothing", status: "done", at: OLD + 1000 } } } },
    stock_movements: Object.fromEntries(["S", "M", "L", "XL", "XXL"].map((z) => [`rcv_${z}`, { type: "received", to: "central", productId: "r1", size: z, qty: 4, ts: new Date(NOW - 60e3).toISOString() }])) });
  const out = await ia.restockIntake({ db, uid: "u1", data: { pid: "r1", deviceId: "dev-123456" }, nowMs: NOW });
  assert.equal(out.round, 1);
  const rec = readAt(db.state.root, "settings/autosolve/intake/r1");
  assert.equal(rec.status, "pending"); assert.equal(rec.round, 1); assert.equal(rec.by.deviceId, "dev-123456");
  assert.equal(readAt(db.state.root, `settings/autosolve/intakeArchive/r1/${OLD + 1000}`).status, "done");
  assert.equal(rec.steps.s1.lines.S, undefined);            // Marathon PE already holds its 2 S
  assert.equal(rec.steps.s1.lines.M.qty, 1);                 // holds 1 M of 2
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "r1", step: "s1", key: "M" }, nowMs: NOW + 1000 });
  assert.equal(r.movementId, "intake_r1_r1_marathon-pe_M");
  assert.equal(readAt(db.state.root, "stock/marathon-pe/r1/M").qty, 2);
  noRequests(db);
});
test("S69 restock: a fresh save is the trigger's; a waiting record is left alone; a non-intake kind is skipped", async () => {
  const db = clothingWorld({ products: { f1: tee(), w1: tee({ createdBy: { at: OLD } }), x1: { name: "No category at all", createdBy: { at: OLD } } },
    stock: { central: { f1: cells({ S: 4 }), w1: cells({ S: 4 }), x1: cells({ _: 3 }) } },
    settings: { autosolve: { intake: { w1: { status: "pending", at: OLD } } } } });
  assert.match((await ia.restockIntake({ db, uid: "u1", data: { pid: "f1" }, nowMs: NOW })).skipped, /trigger/);
  assert.match((await ia.restockIntake({ db, uid: "u1", data: { pid: "w1" }, nowMs: OLD + 3600e3 })).skipped, /waiting/);
  assert.match((await ia.restockIntake({ db, uid: "u1", data: { pid: "x1" }, nowMs: NOW })).skipped, /not a sneaker/);
});
test("S69 restock of a sneaker: the hub's and Hub 3's stock counts against their runs", async () => {
  const p = shoe({ createdBy: { uid: "u1", deviceId: "d1", at: OLD } });
  const db = world({ products: { k1: p }, stock: { central: { k1: cells({ 6: 6, 7: 6 }) }, hub1: { k1: cells({ 6: 3 }) } } });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "k1" }, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/k1");
  assert.equal(rec.hub, "hub1"); assert.equal(rec.round, 1);           // a restock is always round 1+
  assert.equal(rec.steps.s1.lines["6"], undefined);                    // Hub 1 already holds its 3 of size 6
  assert.equal(rec.steps.s1.lines["7"].qty, 2);
});
test("S69 restock lists the product for the pop-up and prunes entries older than 6 h", async () => {
  const db = clothingWorld({ products: { r2: tee({ createdBy: { at: OLD } }) }, stock: { central: { r2: cells({ S: 4, M: 4 }) } },
    settings: { autosolve: { divisionAsk: false, patterns: { clothing: { "boss__t-shirts": { shop: "marathon-pe", n: 155, of: 155 } } }, intakeRestocks: { old1: { at: NOW - 7 * 3600e3 } } } } });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "r2", deviceId: "dca2c759-317b-4d38" }, nowMs: NOW });
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intakeRestocks/r2"), { at: NOW, deviceId: "dca2c759-317b-4d38" });
  assert.equal(readAt(db.state.root, "settings/autosolve/intakeRestocks/old1") ?? null, null);
});
test("S69 restock: the round never goes back (a decide that writes nothing still spends it); a left or stale record is archived", async () => {
  const p = tee({ createdBy: { at: OLD } });
  const db = clothingWorld({ products: { r3: p }, stock: { central: { r3: cells({ S: 4, M: 4 }) } },
    settings: { autosolve: { divisionAsk: false, patterns: { clothing: { "boss__t-shirts": { shop: "marathon-pe", n: 155, of: 155 } } }, intake: { r3: { status: "pending", left: true, at: NOW - 60e3, round: 2 } }, intakeRound: { r3: 2 } } } });
  const a = await ia.restockIntake({ db, uid: "u1", data: { pid: "r3" }, nowMs: NOW });
  assert.equal(a.round, 3); assert.equal(readAt(db.state.root, "settings/autosolve/intake/r3").round, 3);
  assert.equal(readAt(db.state.root, `settings/autosolve/intakeArchive/r3/${NOW - 60e3}`).left, true);
  // the live record vanishes and Central empties: nothing written, yet the next round is 5, never 0/1
  db.state.root.settings.autosolve.intake.r3.status = "done"; db.state.root.stock.central.r3 = cells({ S: 0 });
  assert.ok((await ia.restockIntake({ db, uid: "u1", data: { pid: "r3" }, nowMs: NOW + 1 })).skipped);
  db.state.root.stock.central.r3 = cells({ S: 4 });
  assert.equal((await ia.restockIntake({ db, uid: "u1", data: { pid: "r3" }, nowMs: NOW + 2 })).round, 5);
});

// ─── Hub 2's OWN policy at intake (Junid, 13 Dec 2026 15:23) ────────────────
test("hubOwnWants: Hub 2's target less the chosen shop's policy, never below 0; sizes without a shop policy keep Hub 2's whole target", () => {
  const out = ia.hubOwnWants({ _: { size: "_", want: 10 }, S: { size: "S", want: 2 }, M: { size: "M", want: 3 }, XS: { size: "XS", want: 2 } }, { _: { want: 5 }, S: { want: 2 }, M: { want: 2 } });
  assert.deepEqual(out, { _: { size: "_", want: 5, target: 10 }, M: { size: "M", want: 1, target: 3 }, XS: { size: "XS", want: 2, target: 2 } });
});
const hat = (extra = {}) => ({ name: "Lacoste bucket hat khaki", brand: "Lacoste", category: "Clothing", productType: "clothing", categoryKey: "caps-beanies", sizes: ["_"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...extra });
const hatWorld = (pid, centralQty, extra = {}) => {
  const db = clothingWorld({ products: { [pid]: hat() }, stock: { central: { [pid]: cells({ _: centralQty }) } }, ...extra });
  // the live caps-beanies policy (11 Dec): Hub 2 10 (the old combined number), Marathon PE 5; Concrete 5 per design (division)
  db.state.root.config.refillEngine.categoryPolicy["caps-beanies"] = { hub2: pol(10), "marathon-pe": pol(5), concrete: pol(5) };
  db.state.root.settings.autosolve.patterns.clothing["lacoste__caps-beanies"] = { shop: "marathon-pe", n: 20, of: 20 };
  return db;
};
test("THE KHAKI BUCKET HAT: 19 arrive → Marathon PE 5, Concrete 5, Hub 2 its own 5 (not 9), 4 stay at Central", async () => {
  const db = hatWorld("hat1", 19);
  const { rec } = await runClothing(db, "hat1", hat());
  assert.equal(held(db, "marathon-pe", "hat1"), 5); assert.equal(held(db, "concrete", "hat1"), 5);
  assert.equal(rec.steps.s3.lines._.qty, 5); assert.equal(rec.steps.s3.lines._.want, 5);
  assert.equal(held(db, "hub2", "hat1"), 5); assert.equal(held(db, "central", "hat1"), 4);
  noRequests(db);
});
test("hat, short: 12 arrive → Marathon PE 5, Concrete 5, Hub 2 the 2 left", async () => {
  const db = hatWorld("hat2", 12);
  await runClothing(db, "hat2", hat());
  assert.equal(held(db, "hub2", "hat2"), 2); assert.equal(held(db, "central", "hat2"), 0);
});
test("a pop-up planned before the fix (step 3 says 9) moves only Hub 2's own 5 at the tap", async () => {
  const db = hatWorld("hat3", 19);
  await ia.decideIntake({ db, pid: "hat3", product: hat(), nowMs: NOW });
  let t = NOW;
  for (const step of ["s1", "s2"]) for (const k of Object.keys(readAt(db.state.root, `settings/autosolve/intake/hat3`).steps[step].lines)) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "hat3", step, key: k }, nowMs: (t += 1000) });
  db.state.root.settings.autosolve.intake.hat3.steps.s3 = { loc: "hub2", title: "Take to Hub 2 now", lines: { _: { size: "_", qty: 9, want: 10 } } };
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "hat3", step: "s3", key: "_" }, nowMs: (t += 1000) });
  assert.equal(held(db, "hub2", "hat3"), 5); assert.equal(held(db, "central", "hat3"), 4);
});
test("planHubLeg without a shop policy (the S69 repair script) still gives Hub 2 only its own part", async () => {
  const db = hatWorld("hat4", 19);
  const engineCfg = db.state.root.config.refillEngine;
  const leg = await ia.planHubLeg({ db, pid: "hat4", product: hat(), shop: "marathon-pe", central: { _: { qty: 19 } }, plannedOut: {}, config: { ...engineCfg, mode: undefined }, network: null });
  if (leg.lines) assert.deepEqual(leg.lines.map((l) => [l.key, l.qty, l.want]), [["_", 5, 5]]);
  else assert.fail(`no lines: ${leg.none}`);
});

// ─── ONLY WHAT REALLY EXISTS (Junid, 13 Dec 2026 15:56) ──────────────────────
const rcv = (pid, size, qty, atMs, extra = {}) => ({ type: "received", to: "central", productId: pid, size, qty, ts: new Date(atMs).toISOString(), ...extra });
const oldHat = () => hat({ createdBy: { uid: "u1", deviceId: "d1", at: OLD } });
const hatRestockWorld = (pid, { centralQty, movements }) => {
  const db = hatWorld(pid, centralQty, { stock_movements: movements });
  db.state.root.products[pid] = oldHat();
  db.state.root.settings.autosolve.divisionAsk = false;
  return db;
};
test("THE KHAKI HAT, REAL STOCK: Central shows 19 (4 old on paper + 15 received) → only the 15 are split: PE 5, Concrete 5, Hub 2 5; the 4 old stay at Central", async () => {
  const db = hatRestockWorld("hk", { centralQty: 19, movements: { m1: rcv("hk", "_", 15, NOW - 2000), old: rcv("hk", "_", 15, NOW - 24 * 864e5) } });
  const out = await ia.restockIntake({ db, uid: "u1", data: { pid: "hk" }, nowMs: NOW });
  assert.equal(out.decided, "pending");
  let rec = readAt(db.state.root, "settings/autosolve/intake/hk");
  assert.deepEqual(rec.budget, { _: 15 }); assert.equal(rec.units, 15); assert.equal(rec.centralUnits, 19);
  assert.equal(rec.steps.s1.lines._.qty, 5); assert.equal(rec.steps.s2.lines._.qty, 5); assert.equal(rec.steps.s3.lines._.qty, 5);
  let t = NOW;
  for (const step of ["s1", "s2", "s3"]) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "hk", step, key: "_" }, nowMs: (t += 1000) });
  assert.equal(held(db, "marathon-pe", "hk"), 5); assert.equal(held(db, "concrete", "hk"), 5); assert.equal(held(db, "hub2", "hk"), 5);
  assert.equal(held(db, "central", "hk"), 4);
  rec = readAt(db.state.root, "settings/autosolve/intake/hk");
  assert.equal(rec.status, "done");
});
test("real stock: 12 received onto 4 old → PE 5, Concrete 5, Hub 2 only the 2 left of the 12 (never the old 4)", async () => {
  const db = hatRestockWorld("hk2", { centralQty: 16, movements: { m1: rcv("hk2", "_", 12, NOW - 2000) } });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "hk2" }, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/hk2");
  assert.equal(rec.steps.s3.lines._.qty, 2);
});
test("real stock: no receipt found → nothing is split, Central keeps everything", async () => {
  const db = hatRestockWorld("hk3", { centralQty: 19, movements: { m1: rcv("hk3", "_", 15, NOW - 5 * 3600e3), x: rcv("other", "_", 15, NOW - 2000), t: { type: "transfer_out", from: "hub2", to: "central", productId: "hk3", size: "_", qty: 5, ts: new Date(NOW - 1000).toISOString() } } });
  const out = await ia.restockIntake({ db, uid: "u1", data: { pid: "hk3" }, nowMs: NOW });
  assert.equal(out.decided, "nothing");
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/hk3").status, "nothing");
  assert.equal(held(db, "central", "hk3"), 19);
});
test("real stock: receipts already split by the previous record are not counted again", async () => {
  const db = hatRestockWorld("hk4", { centralQty: 25, movements: { a: rcv("hk4", "_", 15, NOW - 3600e3), b: rcv("hk4", "_", 6, NOW - 1000) } });
  (db.state.root.settings.autosolve.intake ||= {}).hk4 = { pid: "hk4", kind: "clothing", status: "done", at: NOW - 3500e3, doneAt: NOW - 3000e3 };
  db.state.root.stock_movements.c = rcv("hk4", "_", 3, NOW - 3200e3);   // received while that record was still open: new
  db.state.root.stock_movements.d = rcv("hk4", "_", 2, NOW + 30e3);     // a phone clock 30 s ahead
  await ia.restockIntake({ db, uid: "u1", data: { pid: "hk4" }, nowMs: NOW });
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/hk4").budget, { _: 11 });
});
test("real stock at the tap: a stale plan asking more than is left of the budget moves only what is left", async () => {
  const db = hatRestockWorld("hk5", { centralQty: 19, movements: { m1: rcv("hk5", "_", 15, NOW - 2000) } });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "hk5" }, nowMs: NOW });
  let t = NOW;
  for (const step of ["s1", "s2"]) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "hk5", step, key: "_" }, nowMs: (t += 1000) });
  db.state.root.settings.autosolve.intake.hk5.steps.s3.lines._ = { size: "_", qty: 9, want: 10 };
  db.state.root.config.refillEngine.categoryPolicy["caps-beanies"].hub2 = pol(20);   // even with a bigger policy
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "hk5", step: "s3", key: "_" }, nowMs: (t += 1000) });
  assert.equal(held(db, "hub2", "hk5"), 5); assert.equal(held(db, "central", "hk5"), 4);
});
test("a NEW product's budget is its opening stock at the Save", async () => {
  const db = hatWorld("hn", 19);
  await ia.decideIntake({ db, pid: "hn", product: hat(), nowMs: NOW });
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/hn").budget, { _: 19 });
});
test("real stock: a 'nothing' record (receipt not yet landed) does not hide the receipt from the next restock", async () => {
  const db = hatRestockWorld("hk6", { centralQty: 19, movements: { m1: rcv("hk6", "_", 15, NOW - 5000) } });
  (db.state.root.settings.autosolve.intake ||= {}).hk6 = { pid: "hk6", kind: "clothing", status: "nothing", units: 0, at: NOW - 2000 };
  await ia.restockIntake({ db, uid: "u1", data: { pid: "hk6" }, nowMs: NOW });
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/hk6").budget, { _: 15 });
});

// ─── BELTS: TROPHY WAS NEVER ASKED (Junid, 14 Dec 2026 12:05) ────────────────
// The live belts policy is "per size" (Trophy 1, Hub 2 5) and the engine
// refuses a one-size belt's "_" cell under it, so Trophy resolved nothing and
// only Pine was asked. The intake reads the flat number per design.
const belt = (extra = {}) => ({ name: "Belt Lacoste L-brown 110cm", brand: "Lacoste", category: "Accessories", subcategory: "Belts", productType: "clothing", categoryKey: "belts", sizes: ["_"], createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...extra });
const beltWorld = (pid, centralQty) => {
  const db = clothingWorld({ products: { [pid]: belt() }, stock: { central: { [pid]: cells({ _: centralQty }) } } });
  // the live belts policy (Trophy 1, Hub 2 5, "per size"); Pine is the Concrete division's 5 per design
  db.state.root.config.refillEngine.categoryPolicy.belts = { perSize: true, hub2: { ...pol(5), minQty: 3 }, trophy: pol(1) };
  db.state.root.config.refillEngine.concreteDivision = { shopOnly: { oneSize: 5, perSize: 2 } };
  db.state.root.settings.autosolve.patterns.clothing["lacoste__belts"] = { shop: "trophy", n: 20, of: 20 };
  return db;
};
test("BELTS: a one-size belt under a per-size policy → Trophy asked its own 1 first, then Pine, then Hub 2 its own share (5 − 1)", async () => {
  const db = beltWorld("bt1", 15);
  const { rec } = await runClothing(db, "bt1", belt());
  assert.equal(rec.shop, "trophy");
  assert.equal(rec.steps.s1.loc, "trophy"); assert.equal(rec.steps.s1.lines._.qty, 1);
  assert.equal(held(db, "trophy", "bt1"), 1); assert.equal(held(db, "marathon-pine", "bt1"), 5);
  assert.equal(held(db, "hub2", "bt1"), 4); assert.equal(held(db, "central", "bt1"), 5);
  noRequests(db);
});
test("BELTS: never more than exists — 3 at Central → Trophy 1, Pine 2, Hub 2 nothing", async () => {
  const db = beltWorld("bt2", 3);
  await runClothing(db, "bt2", belt());
  assert.equal(held(db, "trophy", "bt2"), 1); assert.equal(held(db, "marathon-pine", "bt2"), 2); assert.equal(held(db, "hub2", "bt2"), 0); assert.equal(held(db, "central", "bt2"), 0);
});
test("BELTS: an explicit Trophy row of 0 (a stop) stands — the pop-up never asks Trophy", async () => {
  const db = beltWorld("bt3", 15);
  db.state.root.stock_targets = { trophy: { bt3: { _: { target: 0 } } } };
  const { rec } = await runClothing(db, "bt3", belt());
  assert.equal(Object.keys(rec.steps.s1?.lines || {}).length, 0); assert.equal(held(db, "trophy", "bt3"), 0);
  assert.equal(held(db, "marathon-pine", "bt3"), 5);
});
test("one-size reading: never a per-size MAP, never Pine/Concrete, never a location that never keeps the category, never a deactivated product", () => {
  const engine = require("../lib/refill-engine.cjs");
  const p = belt();
  const ctx = (cp) => ({ config: { categoryPolicy: { belts: cp } }, products: { b: p }, stock: { trophy: { b: { _: { qty: 0 } } } } });
  assert.deepEqual(ia.oneSizeOfPerSizePolicy({ engine, ctx: ctx({ perSize: true, trophy: pol(1) }), loc: "trophy", pid: "b", product: p }).target, 1);
  assert.equal(ia.oneSizeOfPerSizePolicy({ engine, ctx: ctx({ perSize: true, trophy: { sizes: { M: pol(1) } } }), loc: "trophy", pid: "b", product: p }), null);
  assert.equal(ia.oneSizeOfPerSizePolicy({ engine, ctx: ctx({ perSize: true, "marathon-pine": pol(1) }), loc: "marathon-pine", pid: "b", product: p }), null);
  assert.equal(ia.oneSizeOfPerSizePolicy({ engine, ctx: ctx({ trophy: pol(1) }), loc: "trophy", pid: "b", product: p }), null);   // not per size: the engine answers itself
  assert.equal(ia.oneSizeOfPerSizePolicy({ engine, ctx: ctx({ perSize: true, trophy: pol(1) }), loc: "trophy", pid: "b", product: { ...p, deactivated: true } }), null);
  assert.equal(ia.oneSizeOfPerSizePolicy({ engine, ctx: { ...ctx({ perSize: true, trophy: pol(1) }), targets: { trophy: { b: { _: { target: 0 } } } } }, loc: "trophy", pid: "b", product: p }), null);   // an explicit 0 is a stop
  const perfume = { ...p, categoryKey: "perfumes", category: "Accessories", subcategory: "Perfumes" };
  assert.equal(ia.oneSizeOfPerSizePolicy({ engine, ctx: { config: { categoryPolicy: { perfumes: { perSize: true, concrete: pol(4) } } }, products: { b: perfume }, stock: {} }, loc: "concrete", pid: "b", product: perfume }), null);
});

// ─── TROPHY FIRST, THEN PINE, ONE PIECE AT A TIME (Junid, 15 Dec 2026 11:52) ──
// t-shirts policy in clothingWorld: Trophy 2, Pine 2, Hub 2 3 per size (Hub 2's own part 3 − 2 = 1).
const casa = (sizes) => tee({ name: "Golf T-shirts Casablanca green", brand: "Casablanca", sizes });
const cell = (db, loc, pid, k) => Math.max(Number(readAt(db.state.root, `stock/${loc}/${pid}/${k}/qty`)) || 0, 0);
const casaWorld = (pid, central) => {
  const db = clothingWorld({ products: { [pid]: casa(Object.keys(central)) }, stock: { central: { [pid]: cells(central) } } });
  db.state.root.settings.autosolve.patterns.clothing["casablanca__t-shirts"] = { shop: "trophy", n: 20, of: 20 };
  return db;
};
const sizesAt = (db, loc, pid, keys) => Object.fromEntries(keys.map((k) => [k, cell(db, loc, pid, k)]));
test("TROPHY FIRST: 1, 2, 3, 4 and 10 pieces of a size → T1 P0 · T1 P1 · T2 P1 · T2 P2 · T2 P2; Hub 2 its own 1 only from what is left", async () => {
  const keys = ["S", "M", "L", "XL", "XXL"];
  const db = casaWorld("tf1", { S: 1, M: 2, L: 3, XL: 4, XXL: 10 });
  const { rec } = await runClothing(db, "tf1", casa(keys));
  assert.equal(rec.shop, "trophy"); assert.equal(rec.mode, "trophy_first");
  assert.deepEqual(sizesAt(db, "trophy", "tf1", keys), { S: 1, M: 1, L: 2, XL: 2, XXL: 2 });
  assert.deepEqual(sizesAt(db, "marathon-pine", "tf1", keys), { S: 0, M: 1, L: 1, XL: 2, XXL: 2 });
  assert.deepEqual(sizesAt(db, "hub2", "tf1", keys), { S: 0, M: 0, L: 0, XL: 0, XXL: 1 });
  assert.deepEqual(sizesAt(db, "central", "tf1", keys), { S: 0, M: 0, L: 0, XL: 0, XXL: 5 });
  noRequests(db);
});
test("TROPHY FIRST: only 1 XL and 1 XXL → both to Trophy; Pine and Hub 2 nothing", async () => {
  const db = casaWorld("tf2", { XL: 1, XXL: 1 });
  await runClothing(db, "tf2", casa(["XL", "XXL"]));
  assert.deepEqual(sizesAt(db, "trophy", "tf2", ["XL", "XXL"]), { XL: 1, XXL: 1 });
  assert.equal(held(db, "marathon-pine", "tf2"), 0); assert.equal(held(db, "hub2", "tf2"), 0); assert.equal(held(db, "central", "tf2"), 0);
});
test("TROPHY FIRST: uneven sizes (the Casablanca run: M 6, L 6, XL 2, XXL 1) → Trophy M2 L2 XL1 XXL1, Pine M2 L2 XL1, Hub 2 M1 L1, Central M1 L1", async () => {
  const keys = ["M", "L", "XL", "XXL"];
  const db = casaWorld("tf3", { M: 6, L: 6, XL: 2, XXL: 1 });
  await runClothing(db, "tf3", casa(keys));
  assert.deepEqual(sizesAt(db, "trophy", "tf3", keys), { M: 2, L: 2, XL: 1, XXL: 1 });
  assert.deepEqual(sizesAt(db, "marathon-pine", "tf3", keys), { M: 2, L: 2, XL: 1, XXL: 0 });
  assert.deepEqual(sizesAt(db, "hub2", "tf3", keys), { M: 1, L: 1, XL: 0, XXL: 0 });
  assert.deepEqual(sizesAt(db, "central", "tf3", keys), { M: 1, L: 1, XL: 0, XXL: 0 });
});
test("TROPHY FIRST: Pine tapped before Trophy is refused; Trophy's piece is never Pine's", async () => {
  const db = casaWorld("tf4", { XL: 2, XXL: 1 });
  await ia.decideIntake({ db, pid: "tf4", product: casa(["XL", "XXL"]), nowMs: NOW });
  await assert.rejects(ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "tf4", step: "s2", key: "XL" }, nowMs: NOW + 1000 }), /Trophy first/);
  assert.equal(held(db, "marathon-pine", "tf4"), 0); assert.equal(held(db, "central", "tf4"), 3);
});
test("TROPHY FIRST: a pop-up already open at deploy (old even split gave the lone XXL to Pine) — Pine's tap moves nothing of it; it stays at Central for Trophy", async () => {
  const keys = ["XL", "XXL"];
  const db = casaWorld("tf5", { XL: 2, XXL: 1 });
  (db.state.root.settings.autosolve.intake ||= {}).tf5 = { pid: "tf5", kind: "clothing", status: "pending", shop: "trophy", side: "marathon-pine", mode: "even", at: NOW, round: 1,
    by: { uid: "u1", deviceId: "d1" },
    steps: { s1: { loc: "trophy", title: "Take to Trophy now", lines: { XL: { size: "XL", qty: 1, want: 2 } } },
      s2: { loc: "marathon-pine", title: "Take to Pine now", lines: { XL: { size: "XL", qty: 1, want: 2 }, XXL: { size: "XXL", qty: 1, want: 2 } } } } };
  let t = NOW;
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "tf5", step: "s1", key: "XL" }, nowMs: (t += 1000) });
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "tf5", step: "s2", key: "XL" }, nowMs: (t += 1000) });
  const r = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "tf5", step: "s2", key: "XXL" }, nowMs: (t += 1000) });
  assert.equal(r.qty, 0); assert.equal(r.none, "kept for Trophy (Trophy first)");
  assert.deepEqual(sizesAt(db, "trophy", "tf5", keys), { XL: 1, XXL: 0 });
  assert.deepEqual(sizesAt(db, "marathon-pine", "tf5", keys), { XL: 1, XXL: 0 });
  assert.equal(cell(db, "central", "tf5", "XXL"), 1);
});
test("TROPHY FIRST does not touch Marathon PE / Concrete: a lone piece still alternates there (old behaviour, unchanged)", () => {
  const w = { M: { size: "M", want: 2 } };
  const a = ia.planClothing({ product: tee(), shop: "marathon-pe", side: "concrete", wantsShop: w, wantsSide: w, free: { M: 1 }, first: "a" });
  const b = ia.planClothing({ product: tee(), shop: "marathon-pe", side: "concrete", wantsShop: w, wantsSide: w, free: { M: 1 }, first: "b" });
  assert.deepEqual([a["marathon-pe"].length, a.concrete.length, a.mode], [1, 0, "whole"]);
  assert.deepEqual([b["marathon-pe"].length, b.concrete.length, b.mode], [0, 1, "whole"]);
  const even = ia.planClothing({ product: tee(), shop: "marathon-pe", side: "concrete", wantsShop: { M: { size: "M", want: 2 }, L: { size: "L", want: 2 } }, wantsSide: { M: { size: "M", want: 2 }, L: { size: "L", want: 2 } }, free: { M: 3, L: 3 }, first: "b" });
  assert.equal(even.mode, "even");
  assert.deepEqual([even["marathon-pe"].map((l) => l.qty), even.concrete.map((l) => l.qty)], [[1, 2], [2, 1]]);
  // a sneaker's Trophy/Pine shop split is not touched either
  const sn = ia.planClothing({ product: tee(), shop: "trophy", side: "marathon-pine", wantsShop: w, wantsSide: w, free: { M: 1 }, first: "b", sneaker: true });
  assert.notEqual(sn.mode, "trophy_first");
});

// ─── EVERY CATEGORY OPENS THE POP-UP (Junid, 15 Dec 2026 12:42) ─────────────
// Through the Save trigger's own decision (decideIntake), for every category
// staff can pick — the taxonomy seed, the categories only the live registry
// has (14 Dec), and one added later — one-size and sized: the save must open
// the "Marathon or Trophy?" question. Fails for any category that does not.
const LIVE_ONLY = {
  "designer-shoes": { category: "Footwear", subcategory: "Sneakers", productType: "sneaker", sizes: ["8", "9"] },
  suits: { category: "Clothing", productType: "clothing", sizes: ["M", "L"] },
  "ladies-tracksuits": { category: "Clothing", subcategory: "Tracksuits & Sets", productType: "clothing", sizes: ["M", "L"] },
  shirts: { category: "Clothing", productType: "clothing", sizes: ["M", "L"] },
  iphone: { category: "Accessories", subcategory: "iPhone", sizes: ["_"] },
  packaging: { category: "Accessories", subcategory: "Bags", productType: "clothing", sizes: ["_"] },
  "added-later": { category: "Accessories", sizes: ["_"] },
};
test("EVERY CATEGORY: a new save at Central opens the Marathon-or-Trophy question (seed + live-only + one added later)", async () => {
  const { TAXONOMY_SEED, legacyFor, sizesOf } = await import("../../src/utils/productTaxonomy.js");
  const cases = [];
  for (const key of Object.keys(TAXONOMY_SEED.cats)) {
    const legacy = legacyFor(TAXONOMY_SEED, key);
    if (!legacy) continue;
    cases.push([key, { ...Object.fromEntries(Object.entries(legacy).filter(([, v]) => v != null)), sizes: sizesOf(TAXONOMY_SEED.cats[key]) }]);
  }
  for (const [key, f] of Object.entries(LIVE_ONLY)) cases.push([key, f]);
  assert.ok(cases.length >= 30);
  const failed = [];
  for (const [key, f] of cases) {
    const sizes = (f.sizes && f.sizes.length ? f.sizes : ["_"]).map(String);
    const product = { name: `New ${key}`, brand: "Testbrand", categoryKey: key, ...f, sizes, createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 } };
    const pid = `cat_${key.replace(/[^a-z0-9]/g, "_")}`;
    const db = clothingWorld({ products: { [pid]: product }, stock: { central: { [pid]: cells(Object.fromEntries(sizes.map((s) => [s, 3]))) } } });
    db.state.root.settings.autosolve.divisionAsk = true;
    const out = await ia.decideIntake({ db, pid, product, nowMs: NOW });
    const rec = readAt(db.state.root, `settings/autosolve/intake/${pid}`);
    if (out?.skipped || rec?.status !== "ask") failed.push(`${key}: ${out?.skipped || rec?.status}`);
  }
  assert.deepEqual(failed, []);
});

// ─── PERFUME (Junid, 15 Dec 2026 12:42) ─────────────────────────────────────
const perfume = (extra = {}) => ({ name: "Kay Ali eau de parfum", brand: "Kay Ali", category: "Perfume", subcategory: "Perfume", categoryKey: "perfumes", sizes: ["_"], photoUrl: "https://x/p.jpg", createdBy: { uid: "u1", deviceId: "d1", at: NOW - 1000 }, ...extra });
const perfumeWorld = (pid, qty) => {
  const db = clothingWorld({ products: { [pid]: perfume() }, stock: { central: { [pid]: cells({ _: qty }) } } });
  // the live perfumes policy: Marathon PE 8, Hub 2 10, Concrete 10 (Hub 2's numbers — Junid 15 Dec 13:38); no Trophy number
  db.state.root.config.refillEngine.categoryPolicy.perfumes = { "marathon-pe": pol(8), hub2: pol(10), concrete: pol(10) };
  db.state.root.settings.autosolve.divisionAsk = true;
  return db;
};
test("PERFUME: a new perfume asks Marathon or Trophy, with its photo", async () => {
  const db = perfumeWorld("pf1", 48);
  await ia.decideIntake({ db, pid: "pf1", product: perfume(), nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/pf1");
  assert.equal(rec.status, "ask"); assert.equal(rec.kind, "clothing"); assert.equal(rec.photo, "https://x/p.jpg");
});
test("PERFUME, Marathon chosen: Marathon PE its 8, Concrete its own 10 (Junid 15 Dec), Hub 2 its own part 2, the rest stays at Central", async () => {
  const db = perfumeWorld("pf2", 48);
  await ia.decideIntake({ db, pid: "pf2", product: perfume(), nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "pf2", shop: "marathon-pe" }, nowMs: NOW + 1000 });
  let rec = readAt(db.state.root, "settings/autosolve/intake/pf2");
  assert.equal(rec.notice, undefined);
  assert.equal(rec.steps.s2.loc, "concrete"); assert.equal(rec.steps.s2.lines._.qty, 10);
  let t = NOW + 2000;
  for (const step of ["s1", "s2", "s3"]) for (const k of Object.keys(rec.steps[step]?.lines || {})) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "pf2", step, key: k }, nowMs: (t += 1000) });
  assert.equal(held(db, "marathon-pe", "pf2"), 8); assert.equal(held(db, "concrete", "pf2"), 10);
  assert.equal(held(db, "hub2", "pf2"), 2); assert.equal(held(db, "central", "pf2"), 28);
});
test("PERFUME short, Marathon chosen: 12 at Central → the Marathon PE / Concrete sharing rule, never more than Central holds", async () => {
  const db = perfumeWorld("pf5", 12);
  await ia.decideIntake({ db, pid: "pf5", product: perfume(), nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "pf5", shop: "marathon-pe" }, nowMs: NOW + 1000 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/pf5");
  const q = (st) => Object.values(rec.steps[st]?.lines || {}).reduce((t, l) => t + l.qty, 0);
  assert.equal(q("s1") + q("s2") + q("s3"), 12); assert.ok(q("s2") > 0, "Concrete shares");
});
test("PERFUME, Trophy chosen: the choice is kept and the pop-up says plainly that Trophy has no perfume number; Hub 2 takes its own part", async () => {
  const db = perfumeWorld("pf3", 48);
  await ia.decideIntake({ db, pid: "pf3", product: perfume(), nowMs: NOW });
  const out = await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "pf3", shop: "trophy" }, nowMs: NOW + 1000 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/pf3");
  assert.equal(rec.answer.shop, "trophy");
  assert.match(rec.notice, /Trophy has no perfumes number set/); assert.equal(out.notice, rec.notice);
  assert.equal(Object.keys(rec.steps.s1.lines || {}).length, 0);
  assert.equal(rec.status, "pending"); assert.equal(rec.steps.s3.loc, "hub2"); assert.equal(rec.steps.s3.lines._.qty, 10);
});
test("PERFUME, Trophy chosen and no place has a number: status 'nothing' WITH the notice, never silent", async () => {
  const db = perfumeWorld("pf4", 5);
  db.state.root.config.refillEngine.categoryPolicy.perfumes = { hub1: pol(1) };   // a category with no shop or Hub 2 number
  await ia.decideIntake({ db, pid: "pf4", product: perfume(), nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "pf4", shop: "trophy" }, nowMs: NOW + 1000 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/pf4");
  assert.equal(rec.status, "nothing", JSON.stringify(rec.steps)); assert.match(rec.notice, /it all stays at Central/);
  assert.equal(held(db, "central", "pf4"), 5);
});

// ─── RAISED AGAIN, AND KEPT SHOWING UNTIL ANSWERED ───────────────────────────
const oldPerfume = () => perfume({ createdBy: { uid: "u1", deviceId: "d1", at: OLD } });
const reraiseWorld = (pid, qty, extra = {}) => {
  const db = perfumeWorld(pid, qty);
  db.state.root.products[pid] = oldPerfume();
  Object.assign(db.state.root, extra);
  return db;
};
test("RE-RAISE: a skipped perfume gets the question again on the loading phone, from what Central holds NOW; registered for the sweep", async () => {
  const db = reraiseWorld("rr1", 30);
  const out = await ia.reraiseIntake({ db, pid: "rr1", deviceId: "dev-abc123", nowMs: NOW });
  assert.equal(out.decided, "ask");
  const rec = readAt(db.state.root, "settings/autosolve/intake/rr1");
  assert.equal(rec.status, "ask"); assert.equal(rec.by.deviceId, "dev-abc123"); assert.deepEqual(rec.budget, { _: 30 }); assert.ok(rec.reraise);
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intakeRestocks/rr1"), { at: NOW, deviceId: "dev-abc123" });
  assert.equal(readAt(db.state.root, "settings/autosolve/reraise/rr1").round, rec.round);
  assert.equal(held(db, "central", "rr1"), 30);   // it only asks
  // never twice at once
  assert.match((await ia.reraiseIntake({ db, pid: "rr1", deviceId: "dev-abc123", nowMs: NOW + 1 })).skipped, /already waiting/);
});
test("RE-RAISE is refused: phone unknown, already at a shop, an open request, nothing at Central, a belt raised on 14 Dec", async () => {
  assert.match((await ia.reraiseIntake({ db: reraiseWorld("rr2", 5), pid: "rr2", deviceId: null, nowMs: NOW })).skipped, /phone unknown/);
  const atShop = reraiseWorld("rr3", 5); atShop.state.root.stock["marathon-pe"] = { rr3: cells({ _: 2 }) };
  assert.match((await ia.reraiseIntake({ db: atShop, pid: "rr3", deviceId: "dev-abc123", nowMs: NOW })).skipped, /already at Marathon PE/);
  const req = reraiseWorld("rr4", 5, { refill_requests: { q1: { productId: "rr4", status: "open", requestingLocation: "hub2", size: "_", qty: 3 } } });
  assert.match((await ia.reraiseIntake({ db: req, pid: "rr4", deviceId: "dev-abc123", nowMs: NOW })).skipped, /open request/);
  assert.match((await ia.reraiseIntake({ db: reraiseWorld("rr5", 0), pid: "rr5", deviceId: "dev-abc123", nowMs: NOW })).skipped, /nothing at Central/);
  const belt = reraiseWorld("rr6", 5); (belt.state.root.settings.autosolve.intake ||= {}).rr6 = { status: "done", kind: "clothing", at: NOW - 9e6, repair: { by: "system:s66-belts" } };
  assert.match((await ia.reraiseIntake({ db: belt, pid: "rr6", deviceId: "dev-abc123", nowMs: NOW })).skipped, /belt/);
});
test("SWEEP: refreshes an unanswered question every 5 h; stops once answered, skipped, or Central is empty (closing the question with the reason)", async () => {
  const db = reraiseWorld("rs1", 30);
  await ia.reraiseIntake({ db, pid: "rs1", deviceId: "dev-abc123", nowMs: NOW });
  let o = await ia.reraiseSweep({ db, nowMs: NOW + 3600e3 });
  assert.deepEqual([o.kept, o.refreshed], [1, 0]);
  o = await ia.reraiseSweep({ db, nowMs: NOW + 4.5 * 3600e3 });
  assert.deepEqual([o.kept, o.refreshed], [1, 1]);
  assert.equal(readAt(db.state.root, "settings/autosolve/intakeRestocks/rs1").at, NOW + 4.5 * 3600e3);
  // answered → stops
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "rs1", shop: "marathon-pe" }, nowMs: NOW + 6 * 3600e3 });
  o = await ia.reraiseSweep({ db, nowMs: NOW + 7 * 3600e3 });
  assert.equal(o.stopped.rs1, "answered or closed"); assert.equal(readAt(db.state.root, "settings/autosolve/reraise/rs1") ?? null, null);
  // skipped ("leave it") → stops
  const db2 = reraiseWorld("rs2", 30);
  await ia.reraiseIntake({ db: db2, pid: "rs2", deviceId: "dev-abc123", nowMs: NOW });
  db2.state.root.settings.autosolve.intake.rs2.left = { at: NOW + 1 };
  assert.equal((await ia.reraiseSweep({ db: db2, nowMs: NOW + 60e3 })).stopped.rs2, "answered or closed");
  // Central emptied by a sale → stops and closes the question, saying why
  const db3 = reraiseWorld("rs3", 30);
  await ia.reraiseIntake({ db: db3, pid: "rs3", deviceId: "dev-abc123", nowMs: NOW });
  db3.state.root.stock.central.rs3 = cells({ _: 0 });
  assert.equal((await ia.reraiseSweep({ db: db3, nowMs: NOW + 60e3 })).stopped.rs3, "nothing at Central");
  const r3 = readAt(db3.state.root, "settings/autosolve/intake/rs3");
  assert.equal(r3.status, "nothing"); assert.match(r3.reason, /nothing at Central/);
});
test("RE-RAISE never brings back a question staff answered, closed or left", async () => {
  const answered = reraiseWorld("ra1", 5); (answered.state.root.settings.autosolve.intake ||= {}).ra1 = { status: "nothing", kind: "clothing", at: NOW - 1000, answer: { shop: "trophy" }, noticeAck: { at: NOW } };
  assert.match((await ia.reraiseIntake({ db: answered, pid: "ra1", deviceId: "dev-abc123", sinceMs: NOW - 5000, nowMs: NOW })).skipped, /already asked/);
  const left = reraiseWorld("ra2", 5); (left.state.root.settings.autosolve.intake ||= {}).ra2 = { status: "pending", kind: "clothing", at: NOW - 9e6, left: { at: NOW - 8e6 } };
  assert.match((await ia.reraiseIntake({ db: left, pid: "ra2", deviceId: "dev-abc123", sinceMs: NOW - 1000, nowMs: NOW })).skipped, /left it/);
  // an older record from BEFORE the stock arrived does not block it
  const older = reraiseWorld("ra3", 5); (older.state.root.settings.autosolve.intake ||= {}).ra3 = { status: "done", kind: "clothing", at: NOW - 9e6 };
  assert.equal((await ia.reraiseIntake({ db: older, pid: "ra3", deviceId: "dev-abc123", sinceMs: NOW - 1000, nowMs: NOW })).decided, "ask");
});
test("SWEEP: a staff answer between the sweep's read and its close is never overwritten", async () => {
  const db = reraiseWorld("rc1", 30);
  await ia.reraiseIntake({ db, pid: "rc1", deviceId: "dev-abc123", nowMs: NOW });
  db.state.root.stock.central.rc1 = cells({ _: 0 });
  db.state.root.settings.autosolve.intake.rc1.answer = { shop: "marathon-pe", at: NOW + 1 };   // answered meanwhile
  await ia.reraiseSweep({ db, nowMs: NOW + 60e3 });
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/rc1").status, "ask");
});

// ─── PRODUCT RECEIVE OF AN EXISTING PRODUCT (Junid, 15 Dec 2026 14:15) ───────
// Through the restock path (intakeAutoSolveRestock → restockIntake), which every
// receive screen calls: an EXISTING product of every category, received at
// Central, opens the Marathon-or-Trophy question. Fails for any category,
// including one added later, that skips the pop-up on receive.
const rcvMv = (pid, size, qty, at) => ({ type: "received", to: "central", productId: pid, size, qty, ts: new Date(at).toISOString() });
test("EVERY CATEGORY ON RECEIVE: an existing product received at Central asks Marathon or Trophy (seed + live-only + one added later)", async () => {
  const { TAXONOMY_SEED, legacyFor, sizesOf } = await import("../../src/utils/productTaxonomy.js");
  const cases = [];
  for (const key of Object.keys(TAXONOMY_SEED.cats)) {
    const legacy = legacyFor(TAXONOMY_SEED, key);
    if (legacy) cases.push([key, { ...Object.fromEntries(Object.entries(legacy).filter(([, v]) => v != null)), sizes: sizesOf(TAXONOMY_SEED.cats[key]) }]);
  }
  for (const [key, f] of Object.entries(LIVE_ONLY)) cases.push([key, f]);
  const failed = [];
  for (const [key, f] of cases) {
    const sizes = (f.sizes && f.sizes.length ? f.sizes : ["_"]).map(String);
    const product = { name: `Old ${key}`, brand: "Testbrand", categoryKey: key, ...f, sizes, createdBy: { uid: "u1", deviceId: "d0", at: OLD } };
    const pid = `rc_${key.replace(/[^a-z0-9]/g, "_")}`;
    const db = clothingWorld({ products: { [pid]: product }, stock: { central: { [pid]: cells(Object.fromEntries(sizes.map((s) => [s, 3]))) } },
      stock_movements: Object.fromEntries(sizes.map((s, i) => [`m${i}`, rcvMv(pid, s, 3, NOW - 5000)])) });
    db.state.root.settings.autosolve.divisionAsk = true;
    const out = await ia.restockIntake({ db, uid: "u1", data: { pid, deviceId: "phone-123456" }, nowMs: NOW });
    const rec = readAt(db.state.root, `settings/autosolve/intake/${pid}`);
    if (out?.skipped || rec?.status !== "ask" || rec?.by?.deviceId !== "phone-123456") failed.push(`${key}: ${out?.skipped || rec?.status}`);
  }
  assert.deepEqual(failed, []);
});
const perfRecvWorld = (pid, { central = 60, received = 48, extra = {} } = {}) => {
  const db = perfumeWorld(pid, central);
  db.state.root.products[pid] = perfume({ createdBy: { uid: "u1", deviceId: "d0", at: OLD } });
  db.state.root.stock_movements = { r1: rcvMv(pid, "_", received, NOW - 5000) };
  Object.assign(db.state.root, extra);
  return db;
};
test("RECEIVE PERFUME: only what was received is split; each place only what it is SHORT after what it holds and its open requests", async () => {
  const db = perfRecvWorld("rp1", { central: 60, received: 48, extra: {
    refill_requests: { q1: { productId: "rp1", size: "", qty: 10, requestingLocation: "concrete", status: "open", source: "central" } } } });
  db.state.root.stock["marathon-pe"] = { rp1: cells({ _: 5 }) };
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rp1", deviceId: "phone-123456" }, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "rp1", shop: "marathon-pe" }, nowMs: NOW + 1000 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/rp1");
  assert.deepEqual(rec.budget, { _: 48 });
  assert.equal(rec.steps.s1.lines._.qty, 3);   // PE 8, holds 5
  assert.equal(Object.keys(rec.steps.s2.lines || {}).length, 0);   // Concrete 10 already on an open request
  assert.equal(rec.steps.s3.lines._.qty, 2);   // Hub 2's own part
  // the open request still stands; nothing moved yet
  assert.equal(readAt(db.state.root, "refill_requests/q1").status, "open"); assert.equal(held(db, "central", "rp1"), 60);
});
test("RECEIVE: Central's free stock is what it holds less open requests drawn from it — never more", async () => {
  const db = perfRecvWorld("rp2", { central: 12, received: 12, extra: {
    refill_requests: { q1: { productId: "rp2", size: "", qty: 10, requestingLocation: "marathon-pine", status: "open", source: "central" } } } });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rp2", deviceId: "phone-123456" }, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "rp2", shop: "marathon-pe" }, nowMs: NOW + 1000 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/rp2");
  const q = (st) => Object.values(rec.steps[st]?.lines || {}).reduce((t, l) => t + l.qty, 0);
  assert.equal(q("s1") + q("s2") + q("s3"), 2);   // 12 − 10 already promised to Pine
});
test("RECEIVE: every place already full → the screen says so (distinct from 'no number set'), never a silent close", async () => {
  const db = perfRecvWorld("rp3", { central: 48, received: 48 });
  db.state.root.stock["marathon-pe"] = { rp3: cells({ _: 8 }) }; db.state.root.stock.concrete = { rp3: cells({ _: 10 }) }; db.state.root.stock.hub2 = { rp3: cells({ _: 2 }) };
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rp3", deviceId: "phone-123456" }, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "rp3", shop: "marathon-pe" }, nowMs: NOW + 1000 });
  const rec = readAt(db.state.root, "settings/autosolve/intake/rp3");
  assert.equal(rec.status, "nothing"); assert.equal(rec.notice, ia.FULL_NOTICE);
  assert.doesNotMatch(rec.notice, /number set/);
});
test("RECEIVE: the tap counts an open request that appeared after the plan (never sent twice)", async () => {
  const db = perfRecvWorld("rp4", { central: 48, received: 48 });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rp4", deviceId: "phone-123456" }, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "rp4", shop: "marathon-pe" }, nowMs: NOW + 1000 });
  db.state.root.refill_requests = { q9: { productId: "rp4", size: "", qty: 10, requestingLocation: "concrete", status: "open", source: "central" } };   // the 15:00 scan
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "rp4", step: "s1", key: "_" }, nowMs: NOW + 1500 });
  await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "rp4", step: "s2", key: "_" }, nowMs: NOW + 2000 });
  assert.equal(held(db, "marathon-pe", "rp4"), 8);
  assert.equal(held(db, "concrete", "rp4"), 0);
  assert.match(readAt(db.state.root, "settings/autosolve/intake/rp4").done.concrete._.none, /open request/);
});
test("RECEIVE twice while the question is open: the second receipt joins the same question (one pop-up, budget 48 + 12)", async () => {
  const db = perfRecvWorld("rp5", { central: 60, received: 48 });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rp5", deviceId: "phone-123456" }, nowMs: NOW });
  db.state.root.stock_movements.r2 = rcvMv("rp5", "_", 12, NOW + 90e3);
  const out = await ia.restockIntake({ db, uid: "u1", data: { pid: "rp5", deviceId: "phone-123456" }, nowMs: NOW + 120e3 });
  assert.match(out.skipped, /joined/);
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/rp5").budget, { _: 60 });
  // a third call with nothing new adds nothing
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rp5", deviceId: "phone-123456" }, nowMs: NOW + 150e3 });
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/rp5").budget, { _: 60 });
});
test("RE-RAISE A RECEIVE: already in the shops with an open request is NOT a skip; only what that receive brought; stops only when every place is full", async () => {
  const db = perfRecvWorld("rr9", { central: 60, received: 48, extra: {
    refill_requests: { q1: { productId: "rr9", size: "", qty: 10, requestingLocation: "hub2", status: "open", source: "central" } } } });
  db.state.root.stock["marathon-pe"] = { rr9: cells({ _: 2 }) };
  const out = await ia.reraiseIntake({ db, pid: "rr9", deviceId: "phone-123456", sinceMs: NOW - 5000, nowMs: NOW, mode: "receive", why: "receive never asked" });
  assert.equal(out.decided, "ask");
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/rr9").budget, { _: 48 });
  assert.equal(readAt(db.state.root, "settings/autosolve/reraise/rr9").mode, "receive");
  let o = await ia.reraiseSweep({ db, nowMs: NOW + 60e3 });
  assert.equal(o.kept, 1, JSON.stringify(o));   // at a shop + open request: still asked
  // every place filled → stops by itself
  db.state.root.stock["marathon-pe"].rr9 = cells({ _: 8 }); db.state.root.stock.concrete = { rr9: cells({ _: 10 }) }; db.state.root.stock.trophy = {}; db.state.root.stock["marathon-pine"] = { rr9: cells({ _: 8 }) };
  o = await ia.reraiseSweep({ db, nowMs: NOW + 120e3 });
  assert.match(o.stopped.rr9, /every place is full/);
  // a NEW-product re-raise keeps today's rules (at a shop → skipped)
  const db2 = perfRecvWorld("rr8"); db2.state.root.stock["marathon-pe"] = { rr8: cells({ _: 2 }) };
  assert.match((await ia.reraiseIntake({ db: db2, pid: "rr8", deviceId: "phone-123456", nowMs: NOW })).skipped, /already at/);
});
test("RECEIVE minutes after the SAVE (Diesel tee / Calvin Klein watch): once the save's question was answered, the new receipt is asked about — only what arrived after it", async () => {
  const pid = "fs1";
  const db = perfumeWorld(pid, 48);
  await ia.decideIntake({ db, pid, product: perfume(), nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid, shop: "marathon-pe" }, nowMs: NOW + 1000 });
  let t = NOW + 2000;
  for (const step of ["s1", "s2", "s3"]) for (const k of Object.keys(readAt(db.state.root, `settings/autosolve/intake/${pid}`).steps[step]?.lines || {})) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid, step, key: k }, nowMs: (t += 1000) });
  assert.equal(readAt(db.state.root, `settings/autosolve/intake/${pid}`).status, "done");
  db.state.root.stock.central[pid] = cells({ _: Number(readAt(db.state.root, `stock/central/${pid}/_/qty`)) + 6 });
  db.state.root.stock_movements = { ...(db.state.root.stock_movements || {}), late: rcvMv(pid, "_", 6, NOW + 240e3) };
  const out = await ia.restockIntake({ db, uid: "u1", data: { pid, deviceId: "phone-123456" }, nowMs: NOW + 300e3 });   // 5 min after the save
  assert.equal(out.skipped, undefined, JSON.stringify(out));
  const rec = readAt(db.state.root, `settings/autosolve/intake/${pid}`);
  assert.equal(rec.status, "ask"); assert.deepEqual(rec.budget, { _: 6 });
});
test("a receive before the save trigger has run is still the trigger's (never two questions)", async () => {
  const db = perfumeWorld("fs2", 48);
  assert.match((await ia.restockIntake({ db, uid: "u1", data: { pid: "fs2" }, nowMs: NOW })).skipped, /save trigger/);
});
test("RECEIVE retried (phone retry) or a receipt stamped at the window's edge: never counted twice", async () => {
  const db = perfRecvWorld("rd1", { central: 60, received: 48 });
  db.state.root.stock_movements.ahead = rcvMv("rd1", "_", 12, NOW + 30e3);   // stamped 30 s ahead of the server clock
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rd1", deviceId: "phone-123456" }, nowMs: NOW });
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/rd1").budget, { _: 60 });
  const r = await ia.restockIntake({ db, uid: "u1", data: { pid: "rd1", deviceId: "phone-123456" }, nowMs: NOW + 8000 });   // the retry
  assert.equal(r.added, undefined);
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/rd1").budget, { _: 60 });
});
test("RECEIVE after staff chose the shop: followed up — asked about once that question is finished, only the new receipt", async () => {
  const db = perfRecvWorld("rf1", { central: 48, received: 48 });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rf1", deviceId: "phone-123456" }, nowMs: NOW });
  await ia.chooseClothingShop({ db, uid: "u1", data: { pid: "rf1", shop: "marathon-pe" }, nowMs: NOW + 1000 });
  db.state.root.stock.central.rf1 = cells({ _: 54 });
  db.state.root.stock_movements.r2 = rcvMv("rf1", "_", 6, NOW + 120e3);
  const r = await ia.restockIntake({ db, uid: "u1", data: { pid: "rf1", deviceId: "phone-123456" }, nowMs: NOW + 130e3 });
  assert.equal(r.followUp, true);
  let f = await ia.followUpSweep({ db, nowMs: NOW + 200e3 });
  assert.equal(f.waiting, 1);   // still being carried
  let t = NOW + 300e3;
  for (const step of ["s1", "s2", "s3"]) for (const k of Object.keys(readAt(db.state.root, "settings/autosolve/intake/rf1").steps[step]?.lines || {})) await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "rf1", step, key: k }, nowMs: (t += 1000) });
  assert.equal(readAt(db.state.root, "settings/autosolve/intake/rf1").status, "done");
  f = await ia.followUpSweep({ db, nowMs: NOW + 900e3 });
  assert.equal(f.asked, 1, JSON.stringify(f));
  const rec = readAt(db.state.root, "settings/autosolve/intake/rf1");
  assert.equal(rec.status, "ask"); assert.deepEqual(rec.budget, { _: 6 }); assert.equal(rec.by.deviceId, "phone-123456");
  assert.equal(readAt(db.state.root, "settings/autosolve/intakeFollowUp/rf1") ?? null, null);
});
test("RECEIVE: a genuine second receive 30 s after the first is counted (movement-id watermark, not time)", async () => {
  const db = perfRecvWorld("rd2", { central: 60, received: 48 });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rd2", deviceId: "phone-123456" }, nowMs: NOW });
  db.state.root.stock_movements.r2 = rcvMv("rd2", "_", 12, NOW + 30e3);
  const r = await ia.restockIntake({ db, uid: "u1", data: { pid: "rd2", deviceId: "phone-123456" }, nowMs: NOW + 31e3 });
  assert.match(r.skipped, /joined/);
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/rd2").budget, { _: 60 });
  await ia.restockIntake({ db, uid: "u1", data: { pid: "rd2", deviceId: "phone-123456" }, nowMs: NOW + 39e3 });   // the phone's retry
  assert.deepEqual(readAt(db.state.root, "settings/autosolve/intake/rd2").budget, { _: 60 });
});

// ─── S131 (Junid 21 Dec 2026): cancel one location's step with the X ─────────
test("S131 cancel: a location's step is answered 0, no stock moves, no request, the next step carries on; not a reject", async () => {
  const p = shoe();
  const db = world({ products: { x1: p }, stock: { central: { x1: cells({ 6: 5, 7: 4 }) } } });
  await ia.decideIntake({ db, pid: "x1", product: p, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/x1");
  const before = JSON.stringify(readAt(db.state.root, "stock"));
  await assert.rejects(ia.cancelIntakeStep({ db, uid: "nobody", data: { pid: "x1", step: "s1" }, nowMs: NOW }), /access/);
  await assert.rejects(ia.cancelIntakeStep({ db, uid: "u1", data: { pid: "x1", step: "zz" }, nowMs: NOW }), /Which product/);
  const r = await ia.cancelIntakeStep({ db, uid: "u1", data: { pid: "x1", step: "s1" }, nowMs: NOW });
  assert.equal(r.cancelled, Object.keys(rec.steps.s1.lines).length);
  assert.equal(JSON.stringify(readAt(db.state.root, "stock")), before, "cancel moved stock");
  assert.equal(readAt(db.state.root, "stock_movements") ?? null, null);
  noRequests(db);
  assert.equal(readAt(db.state.root, "refill_rejects") ?? null, null);   // never the reject path
  const now = readAt(db.state.root, "settings/autosolve/intake/x1");
  for (const k of Object.keys(rec.steps.s1.lines)) { const d = now.done.hub1[k]; assert.equal(d.qty, 0); assert.equal(d.cancelled, true); }
  assert.equal(now.cancelled.hub1.by, "u1");
  assert.equal(now.status, "pending");
  // again: nothing changes
  const again = await ia.cancelIntakeStep({ db, uid: "u1", data: { pid: "x1", step: "s1" }, nowMs: NOW + 5 });
  assert.equal(again.cancelled, 0);
  // the next step (Hub 3) is not blocked by the cancelled one and moves as before
  const k2 = Object.keys(rec.steps.s2.lines)[0];
  const c = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "x1", step: "s2", key: k2 }, nowMs: NOW });
  assert.ok(c.qty >= 0);
});

test("S131 cancel: every location cancelled closes the record cleanly, everything stays at Central, history says who", async () => {
  const p = shoe();
  const db = world({ products: { x2: p }, stock: { central: { x2: cells({ 6: 5, 7: 4 }) } } });
  await ia.decideIntake({ db, pid: "x2", product: p, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/x2");
  const before = JSON.stringify(readAt(db.state.root, "stock"));
  for (const id of Object.keys(rec.steps)) await ia.cancelIntakeStep({ db, uid: "u1", data: { pid: "x2", step: id }, nowMs: NOW });
  const fin = readAt(db.state.root, "settings/autosolve/intake/x2");
  assert.equal(fin.status, "done");
  assert.equal(JSON.stringify(readAt(db.state.root, "stock")), before);
  const hist = readAt(db.state.root, `settings/missingProductsSolved/${fin.historyKey}`);
  assert.match(hist.msg, /Cancelled by staff: Hub 1/);
  noRequests(db);
});

test("S131 cancel: a size already taken stays taken and is not cancelled", async () => {
  const p = shoe();
  const db = world({ products: { x3: p }, stock: { central: { x3: cells({ 6: 5, 7: 4, 9: 4 }) } } });
  await ia.decideIntake({ db, pid: "x3", product: p, nowMs: NOW });
  const rec = readAt(db.state.root, "settings/autosolve/intake/x3");
  const k = Object.keys(rec.steps.s1.lines)[0];
  const t = await ia.confirmIntakeSize({ db, uid: "u1", data: { pid: "x3", step: "s1", key: k }, nowMs: NOW });
  assert.ok(t.qty > 0);
  const r = await ia.cancelIntakeStep({ db, uid: "u1", data: { pid: "x3", step: "s1" }, nowMs: NOW });
  assert.equal(r.kept, 1);
  const now = readAt(db.state.root, "settings/autosolve/intake/x3");
  assert.equal(now.done.hub1[k].qty, t.qty); assert.ok(!now.done.hub1[k].cancelled);
  assert.equal(readAt(db.state.root, `stock/hub1/x3/${k}`).qty, t.qty);
});

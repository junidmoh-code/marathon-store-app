// ─── Hub 1 / Hub 2 pull sneakers from Hub 3 (Junid, 5 Dec 2026) ─────────────
// Run: cd functions && node --test test/hub3-pull.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const hp = require("../lib/hub3-pull.cjs");
const { sendHub3Pull } = require("../hub3Pull/index.cjs");
const { _applyHub3Pull } = require("../refill-scan.cjs");

const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString();
const cell = (qty) => ({ qty, v: 1, mv: "m" });
const SNK = { name: "Dunk", categoryKey: "sneakers", category: "Footwear", subcategory: "Sneakers" };
const TEE = { name: "Tee", categoryKey: "t-shirts", category: "Clothing" };
const CFG = { hub3Pull: { mode: "live" } };
const cand = (o = {}) => ({ dest: "hub1", pid: "p1", size: "8", sizeKey: "8", have: 0, target: 3, deficit: 3, ...o });
// HUB_SALES: Hub 1 and Hub 2 both sold p1 (a size no test asks about) 3 days ago — Marathon demand for step 1.
const HUB_SALES = ["hub1", "hub2"].map((h) => ({ type: "sold", from: h, productId: "p1", size: "99", qty: 1, ts: iso(NOW - 3 * DAY) }));
const plan = (o = {}) => hp.planHub3Pull({ nowMs: NOW, config: CFG, products: { p1: SNK, t1: TEE }, candidates: [cand()], refillRequests: {}, openIndex: {}, reservations: {}, proven: {}, ...o, movements: [...HUB_SALES, ...(o.movements || [])] });

test("step 1: Hub 3 holds 2 or 3 → it gives 1 and keeps the rest", () => {
  for (const n of [2, 3, 5]) {
    const p = plan({ stock: { hub3: { p1: { 8: cell(n) } } } });
    assert.equal(p.intents.length, 1);
    assert.deepEqual([p.intents[0].qty, p.intents[0].step, p.intents[0].source, p.intents[0].dest], [1, 1, "hub3", "hub1"]);
  }
});

test("Central always comes first: Central available > 0 → nothing from Hub 3; reserved Central units do not count", () => {
  assert.equal(plan({ stock: { central: { p1: { 8: cell(1) } }, hub3: { p1: { 8: cell(3) } } } }).intents.length, 0);
  const res = { p1: { 8: { o1: { locs: { central: 1 } } } } };
  assert.equal(plan({ stock: { central: { p1: { 8: cell(1) } }, hub3: { p1: { 8: cell(3) } } }, reservations: res }).intents.length, 1);
});

test("website reservations and open promises at Hub 3 are subtracted", () => {
  const res = { p1: { 8: { o1: { locs: { hub3: 2 } } } } };
  // 3 on hand, 2 held for the website → 1 free → step 3 territory, no demand → nothing
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(3) } } }, reservations: res }).intents.length, 0);
  const openIndex = { "concrete": { p1: { 8: { qty: 2, source: "hub3" } } } };
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(3) } } }, openIndex }).intents.length, 0);
});

test("only the seven sneaker categories", () => {
  const p = plan({ candidates: [cand({ pid: "t1" })], stock: { hub3: { t1: { 8: cell(3) } } } });
  assert.equal(p.intents.length, 0);
  assert.equal(p.skipped.not_sneaker_group, 1);
  const boots = hp.planHub3Pull({ nowMs: NOW, config: CFG, products: { b: { categoryKey: "soccer-boots" } }, candidates: [cand({ pid: "b" })], stock: { hub3: { b: { 8: cell(3) } } } });
  assert.equal(boots.intents.length, 0, "soccer boots are not in Junid's seven");
});

test("never both Hub 1 and Hub 2 for one product", () => {
  const p = plan({ candidates: [cand(), cand({ dest: "hub2", size: "9", sizeKey: "9" })], stock: { hub1: { p1: { 8: cell(0) } }, hub3: { p1: { 8: cell(2), 9: cell(2) } } } });
  assert.deepEqual([...new Set(p.intents.map((i) => i.dest))], ["hub1"]);
  assert.equal(p.skipped.other_marathon_hub, 1);
});

test("step 3: last 1 goes only when Hub 3 is quiet, the hub has 0, and demand is real", () => {
  const stock = { hub1: { p1: { 8: cell(0) } }, hub3: { p1: { 8: cell(1) } } };
  assert.equal(plan({ stock }).intents.length, 0, "no demand evidence");
  const sale = { type: "sold", from: "hub1", productId: "p1", size: "8", qty: 1, ts: iso(NOW - 5 * DAY) };
  const p = plan({ stock, movements: [sale] });
  assert.deepEqual([p.intents[0].step, p.intents[0].qty, p.intents[0].evidence], [3, 1, "sale"]);
  const hub3Sale = { type: "sold", from: "hub3", productId: "p1", size: "7", qty: 1, ts: iso(NOW - 3 * DAY) };
  assert.equal(plan({ stock, movements: [sale, hub3Sale] }).intents.length, 0, "Hub 3 sold the product recently");
  const rej = { r1: { requestingLocation: "hub1", productId: "p1", size: "8", status: "cancelled", createdAt: iso(NOW - 2 * DAY), createdFrom: { engine: true, source: "central" } } };
  assert.equal(plan({ stock, refillRequests: rej }).intents[0].evidence, "central_rejected");
  const hubHas = { hub1: { p1: { 8: cell(1) } }, hub3: { p1: { 8: cell(1) } } };
  assert.equal(plan({ stock: hubHas, movements: [sale] }).intents.length, 0, "the hub is not at 0");
});

test("step 2: the hub sold a pulled size before Hub 3 sold the product → everything, and it is remembered", () => {
  const at = NOW - 10 * DAY;
  const rr = { x1: { requestingLocation: "hub1", productId: "p1", size: "8", qty: 1, sentQty: 1, status: "fulfilled", hub3DecidedAt: iso(at), createdFrom: { via: "hub3_pull" } } };
  const sold = { type: "sold", from: "hub1", productId: "p1", size: "8", qty: 1, ts: iso(at + DAY) };
  const p = plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: rr, movements: [sold] });
  assert.deepEqual([p.intents[0].step, p.intents[0].qty], [2, 3]);
  assert.ok(p.provenWrites["hub1/p1/8"]);
  const hub3First = { type: "sold", from: "hub3", productId: "p1", size: "6", qty: 1, ts: iso(at + DAY / 2) };
  const q = plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: rr, movements: [hub3First, sold] });
  assert.equal(q.intents[0].step, 1, "Hub 3 sold first: no proof");
  const r = plan({ stock: { hub3: { p1: { 8: cell(1) } } }, proven: { hub1: { p1: { 8: { at: "x" } } } } });
  assert.deepEqual([r.intents[0].step, r.intents[0].qty], [2, 1], "a remembered proof sends the last unit too");
  const capped = plan({ candidates: [cand({ deficit: 2 })], stock: { hub3: { p1: { 8: cell(5) } } }, proven: { hub1: { p1: { 8: { at: "x" } } } } });
  assert.equal(capped.intents[0].qty, 2, "never more than the hub's deficit");
});

test("a declined size is not asked again until Hub 3's count of it changes", () => {
  const dec = { d1: { requestingLocation: "hub1", productId: "p1", size: "8", qty: 1, status: "cancelled", cancelReason: "hub3_declined", hub3DecidedAt: iso(NOW - DAY), hub3QtyAfter: 3, createdFrom: { via: "hub3_pull" } } };
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: dec }).intents.length, 0);
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(2) } } }, refillRequests: dec }).intents.length, 1, "count changed");
  const moved = [{ type: "transfer_in", from: "central", to: "hub3", productId: "p1", size: "8", qty: 1, ts: iso(NOW - DAY / 2) },
    { type: "sold", from: "hub3", productId: "p1", size: "8", qty: 1, ts: iso(NOW - DAY / 3) }];
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: dec, movements: moved }).intents.length, 1, "in and out since");
  const short = { s1: { requestingLocation: "hub1", productId: "p1", size: "8", qty: 2, sentQty: 1, status: "fulfilled", hub3Short: true, hub3DecidedAt: iso(NOW - DAY), hub3QtyAfter: 2, createdFrom: { via: "hub3_pull" } } };
  const ownSend = [{ type: "transfer_out", from: "hub3", to: "hub1", productId: "p1", size: "8", qty: 1, ts: iso(NOW - DAY), link: { refillId: "s1" } }];
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(2) } } }, refillRequests: short, movements: ownSend }).intents.length, 0, "its own send is not a change");
});

test("one open row per cell; open rows Central can now serve are withdrawn", () => {
  const open = { o1: { requestingLocation: "hub1", productId: "p1", size: "8", qty: 1, status: "open", createdFrom: { via: "hub3_pull" } } };
  const p = plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: open });
  assert.equal(p.intents.length, 0);
  const w = plan({ stock: { central: { p1: { 8: cell(2) } }, hub3: { p1: { 8: cell(3) } } }, refillRequests: open });
  assert.deepEqual(w.withdrawals.map((x) => [x.refillId, x.cancelReason]), [["o1", "central_has_stock"]]);
});

test("off by default; the cap is per hub — 40 each by default, one hub never uses the other's share", () => {
  assert.equal(hp.hub3PullConfig({}).mode, "off");
  assert.deepEqual(hp.hub3PullConfig({}).maxPerHub, { hub1: 40, hub2: 40 });
  assert.deepEqual(hp.hub3PullConfig({ hub3Pull: { maxPerRun: 7 } }).maxPerHub, { hub1: 7, hub2: 7 }, "an old config's number applies to each hub");
  assert.deepEqual(hp.hub3PullConfig({ hub3Pull: { maxPerRun: 7, maxPerHub: { hub1: 2, hub2: 3 } } }).maxPerHub, { hub1: 2, hub2: 3 });
  assert.deepEqual(hp.hub3PullConfig({ hub3Pull: { maxPerHub: { hub1: 0 } } }).maxPerHub, { hub1: 0, hub2: 40 }, "0 switches one hub off");
  const sizes = ["1", "2", "3", "4"];
  // p1 is Hub 1's product (sold there), p2 is Hub 2's — 4 asks each.
  const cands = [...sizes.map((sz) => cand({ size: sz, sizeKey: sz })), ...sizes.map((sz) => cand({ pid: "p2", dest: "hub2", size: sz, sizeKey: sz }))];
  const cells = Object.fromEntries(sizes.map((sz) => [sz, cell(2)]));
  const sales = [{ type: "sold", from: "hub2", productId: "p2", size: "99", qty: 1, ts: iso(NOW - 3 * DAY) }];
  const run = (maxPerHub) => plan({ config: { hub3Pull: { mode: "shadow", maxPerHub } }, products: { p1: SNK, p2: SNK }, candidates: cands, stock: { hub3: { p1: cells, p2: cells } }, movements: sales });
  const p = run({ hub1: 2, hub2: 3 });
  const by = (d) => p.intents.filter((i) => i.dest === d).length;
  assert.deepEqual([by("hub1"), by("hub2")], [2, 3]);
  assert.deepEqual(p.cappedByHub, { hub1: 2, hub2: 1 });
  assert.equal(p.capped, 3);
  // Hub 1 capped hard does not hand its share to Hub 2.
  const q = run({ hub1: 1, hub2: 2 });
  assert.deepEqual([q.intents.filter((i) => i.dest === "hub1").length, q.intents.filter((i) => i.dest === "hub2").length], [1, 2]);
});

test("the request row is a scan row (passes the source guard) with source hub3", () => {
  const rs = require("../lib/request-source.cjs");
  const rr = hp.pullRequestRecord({ intent: { productId: "p1", size: "8", qty: 1, dest: "hub1", step: 1 }, startedAt: iso(NOW), runId: "r" });
  assert.equal(rs.classifyRequestSource(rr), "scan");
  assert.equal(rr.source, "hub3");
  assert.equal(rr.createdFrom.via, "hub3_pull");
});

test("a Hub 3 answer never looks like a human refusal to the 3-rejects write-off", () => {
  const cur = { status: "open", qty: 2, createdFrom: { via: "hub3_pull" }, requestingLocation: "hub1" };
  const rej = hp.answerTxn(cur, { send: 0, nowIso: iso(NOW), uid: "u", hub3QtyAfter: 1 });
  assert.equal(rej.status, "cancelled");
  assert.equal(rej.cancelReason, "hub3_declined");   // refusal-writeoff counts only cancelled WITHOUT a reason
  const shortS = hp.answerTxn(cur, { send: 1, nowIso: iso(NOW), uid: "u", hub3QtyAfter: 1, movementId: "h3p_x" });
  assert.deepEqual([shortS.status, shortS.sentQty, shortS.hub3Short], ["fulfilled", 1, true]);
  assert.equal(hp.answerTxn(cur, { send: 9, nowIso: iso(NOW), uid: "u", hub3QtyAfter: 0 }).sentQty, 2, "never more than asked");
  assert.equal(hp.answerTxn({ ...cur, status: "fulfilled" }, { send: 1, nowIso: iso(NOW) }), undefined);
});

// ── hub3PullSend (fake RTDB) ──
const world = (extra = {}) => makeFakeDb({
  users: { u1: { stockRole: "warehouse" }, u2: { stockRole: "store" } },
  stock: { hub3: { p1: { 8: cell(3), 9: cell(1) } }, hub1: { p1: { 8: cell(0) } } },
  refill_requests: {
    a: { productId: "p1", size: "8", qty: 2, requestingLocation: "hub1", status: "open", createdFrom: { via: "hub3_pull", engine: true } },
    b: { productId: "p1", size: "9", qty: 1, requestingLocation: "hub1", status: "open", createdFrom: { via: "hub3_pull", engine: true } },
  },
  ...extra,
});

test("send: stock moves only on Send, one movement per size, idempotent; reject cancels with a reason", async () => {
  const db = world();
  const out = await sendHub3Pull({ db, uid: "u1", lines: [{ requestId: "a", send: 1 }, { requestId: "b", send: 0 }], nowIso: iso(NOW) });
  assert.equal(out.ok, true);
  assert.equal(readAt(db.state.root, "stock/hub3/p1/8/qty"), 2);
  assert.equal(readAt(db.state.root, "stock/hub1/p1/8/qty"), 1);
  assert.equal(readAt(db.state.root, "stock/hub3/p1/9/qty"), 1, "rejected size: no movement");
  const a = readAt(db.state.root, "refill_requests/a");
  assert.deepEqual([a.status, a.sentQty, a.hub3Short, a.hub3QtyAfter, a.hub3Sending], ["fulfilled", 1, true, 2, undefined]);
  const b = readAt(db.state.root, "refill_requests/b");
  assert.deepEqual([b.status, b.cancelReason, b.hub3QtyAfter], ["cancelled", "hub3_declined", 1]);
  assert.equal(readAt(db.state.root, "stock_movements/h3p_a").reason, "hub1_hub3_pull");
  const again = await sendHub3Pull({ db, uid: "u1", lines: [{ requestId: "a", send: 1 }], nowIso: iso(NOW) });
  assert.equal(again.results[0].already, "fulfilled");
  assert.equal(readAt(db.state.root, "stock/hub3/p1/8/qty"), 2, "a second tap moves nothing");
});

test("send: a store account cannot send; a count too low refuses and releases the line", async () => {
  const db = world();
  assert.equal((await sendHub3Pull({ db, uid: "u2", lines: [{ requestId: "a", send: 1 }], nowIso: iso(NOW) })).error, "permission_denied");
  const db2 = world({ stock: { hub3: { p1: { 8: cell(0) } } } });
  const r = await sendHub3Pull({ db: db2, uid: "u1", lines: [{ requestId: "a", send: 2 }], nowIso: iso(NOW) });
  assert.equal(r.results[0].error, "insufficient_stock");
  const a = readAt(db2.state.root, "refill_requests/a");
  assert.equal(a.status, "open");
  assert.equal(a.hub3Sending ?? null, null);
});

test("scan apply: shadow writes the list and raises nothing; live raises scan rows", async () => {
  const base = { products: { p1: SNK }, stock: { hub3: { p1: { 8: cell(2) } }, hub1: { p1: { 8: cell(0) } }, central: {} }, refillRequests: {}, openIndex: {}, movements: HUB_SALES, runId: "r1", startedAt: iso(NOW), nowMs: NOW, paused: new Set() };
  const planObj = { hub3PullCandidates: [cand()] };
  const db = makeFakeDb({});
  const s = await _applyHub3Pull({ db, plan: planObj, config: { hub3Pull: { mode: "shadow" } }, ...base });
  assert.equal(s.planned, 1);
  assert.equal(readAt(db.state.root, "refill_engine/hub3Pull/shadow/intents").length ?? Object.keys(readAt(db.state.root, "refill_engine/hub3Pull/shadow/intents")).length, 1);
  assert.equal(readAt(db.state.root, "refill_requests"), null);
  const off = await _applyHub3Pull({ db, plan: planObj, config: {}, ...base });
  assert.equal(off.mode, "off");
  const live = await _applyHub3Pull({ db, plan: planObj, config: { hub3Pull: { mode: "live" } }, ...base });
  assert.equal(live.created, 1);
  const rows = Object.values(readAt(db.state.root, "refill_requests"));
  assert.deepEqual([rows[0].source, rows[0].requestingLocation, rows[0].qty, rows[0].createdFrom.step], ["hub3", "hub1", 1, 1]);
  const paused = await _applyHub3Pull({ db, plan: planObj, config: { hub3Pull: { mode: "live" } }, ...base, paused: new Set(["hub3"]) });
  assert.equal(paused.skipped, "hub3_paused");
});

test("the open mirror: rebuilt by the scan in every mode, entry removed when Hub 3 answers", async () => {
  // Hub 3 still holds the size and the row is fresh, so off mode keeps it open (and mirrored).
  const rr = { o1: { productId: "p1", size: "8", qty: 1, requestingLocation: "hub1", status: "open", createdAt: iso(NOW), createdFrom: { via: "hub3_pull", step: 1 } } };
  const db = makeFakeDb({ refill_requests: rr });
  await _applyHub3Pull({ db, plan: { hub3PullCandidates: [] }, config: {}, products: {}, stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: rr, openIndex: {}, movements: [], runId: "r", startedAt: iso(NOW), nowMs: NOW, paused: new Set() });
  assert.deepEqual(readAt(db.state.root, "refill_engine/hub3Pull/open/o1"), { dest: "hub1", productId: "p1", size: "8", qty: 1, step: 1, createdAt: iso(NOW) });
  const w = world({ refill_engine: { hub3Pull: { open: { a: { dest: "hub1" } } } } });
  await sendHub3Pull({ db: w, uid: "u1", lines: [{ requestId: "a", send: 2 }], nowIso: iso(NOW) });
  assert.equal(readAt(w.state.root, "refill_engine/hub3Pull/open/a"), null);
});

test("review fixes (planner): step 3 needs the OTHER Marathon hub at 0 too; proof needs the pulled unit sold; windows clamp", () => {
  const sale = { type: "sold", from: "hub1", productId: "p1", size: "8", qty: 1, ts: iso(NOW - 5 * DAY) };
  const other = plan({ stock: { hub1: { p1: { 8: cell(0) } }, hub2: { p1: { 8: cell(2) } }, hub3: { p1: { 8: cell(1) } } }, movements: [sale] });
  assert.equal(other.intents.length, 0);
  assert.equal(other.skipped.step3_other_hub_has_it, 1);
  const at = NOW - 10 * DAY;
  const rr = { x1: { requestingLocation: "hub1", productId: "p1", size: "8", qty: 1, sentQty: 1, status: "fulfilled", hub3DecidedAt: iso(at), createdFrom: { via: "hub3_pull", destHave: 1 } } };
  const one = [{ type: "sold", from: "hub1", productId: "p1", size: "8", qty: 1, ts: iso(at + DAY) }];
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: rr, movements: one }).intents[0].step, 1, "only the hub's own older unit sold");
  const two = [...one, { type: "sold", from: "hub1", productId: "p1", size: "8", qty: 1, ts: iso(at + 2 * DAY) }];
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: rr, movements: two }).intents[0].step, 2);
  assert.equal(hp.hub3PullConfig({ hub3Pull: { longTimeDays: 90, demandDays: 60 } }, 45).longTimeDays, 44);
  assert.equal(hp.hub3PullConfig({ hub3Pull: { longTimeDays: 90, demandDays: 60 } }, 45).demandDays, 44);
});

test("review fixes (planner): open rows withdrawn when no longer needed, Hub 3 empty, or unanswered too long — never mid-send", () => {
  const row = (o = {}) => ({ o1: { requestingLocation: "hub1", productId: "p1", size: "8", qty: 2, status: "open", createdAt: iso(NOW - DAY), createdFrom: { via: "hub3_pull", destHave: 0, target: 3 }, ...o } });
  const why = (o) => plan({ refillRequests: row(o.row), stock: o.stock, config: { ...CFG, staleIntentHours: 48 } }).withdrawals.map((w) => w.cancelReason);
  assert.deepEqual(why({ stock: { hub1: { p1: { 8: cell(2) } }, hub3: { p1: { 8: cell(3) } } } }), ["no_longer_needed"]);
  assert.deepEqual(why({ stock: { hub3: { p1: { 8: cell(0) } } } }), ["hub3_empty"]);
  assert.deepEqual(why({ stock: { hub3: { p1: { 8: cell(3) } } }, row: { createdAt: iso(NOW - 3 * DAY) } }), ["hub3_unanswered"]);
  assert.deepEqual(why({ stock: { hub3: { p1: { 8: cell(3) } } } }), []);
  assert.deepEqual(why({ stock: { hub3: { p1: { 8: cell(0) } } }, row: { hub3Sending: { by: "u", at: iso(NOW - 30e3) } } }), [], "a live send claim wins");
  assert.deepEqual(why({ stock: { hub3: { p1: { 8: cell(0) } } }, row: { hub3Sending: { by: "u", at: iso(NOW - 3600e3) } } }), ["hub3_empty"], "an abandoned claim does not block forever");
});

test("review fixes (send): a retry after a crash closes as SENT with the ledger quantity, never declined", async () => {
  const db = world({ stock_movements: { h3p_a: { type: "transfer_out", qty: 2, productId: "p1", size: "8", from: "hub3", to: "hub1" } } });
  const r = await sendHub3Pull({ db, uid: "u1", lines: [{ requestId: "a", send: 0 }], nowIso: iso(NOW) });
  assert.equal(r.ok, true);
  const a = readAt(db.state.root, "refill_requests/a");
  assert.deepEqual([a.status, a.sentQty, a.hub3Short], ["fulfilled", 2, undefined]);
  assert.equal(readAt(db.state.root, "stock/hub3/p1/8/qty"), 3, "no second movement");
});

test("review fixes (send): units held for a website order at Hub 3 are not sent", async () => {
  const db = world({ online_reservations: { p1: { 8: { o9: { locs: { hub3: 2 } } } } } });
  const r = await sendHub3Pull({ db, uid: "u1", lines: [{ requestId: "a", send: 2 }], nowIso: iso(NOW) });
  assert.deepEqual([r.results[0].error, r.results[0].available], ["count_low", 1]);
  assert.equal(readAt(db.state.root, "stock/hub3/p1/8/qty"), 3);
  assert.equal(readAt(db.state.root, "refill_requests/a/status"), "open");
  const ok = await sendHub3Pull({ db, uid: "u1", lines: [{ requestId: "a", send: 1 }], nowIso: iso(NOW) });
  assert.equal(ok.ok, true);
});

test("review fixes (scan): the mirror never re-adds a row closed meanwhile", async () => {
  const rr = { o1: { productId: "p1", size: "8", qty: 1, requestingLocation: "hub1", status: "open", createdAt: iso(NOW), createdFrom: { via: "hub3_pull" } },
    o2: { productId: "p1", size: "9", qty: 1, requestingLocation: "hub1", status: "open", createdAt: iso(NOW), createdFrom: { via: "hub3_pull" } } };
  const db = makeFakeDb({ refill_requests: { o1: rr.o1, o2: { ...rr.o2, status: "fulfilled" } } });
  await _applyHub3Pull({ db, plan: { hub3PullCandidates: [], satisfiedClosures: [] }, config: {}, products: {}, stock: { hub3: { p1: { 8: cell(3), 9: cell(3) } } }, refillRequests: rr, openIndex: {}, movements: [], runId: "r", startedAt: iso(NOW), nowMs: NOW, paused: new Set() });
  assert.deepEqual(Object.keys(readAt(db.state.root, "refill_engine/hub3Pull/open")), ["o1"]);
});

test("review round 2: a send that landed but never closed is closed as SENT by the next scan, never withdrawn", async () => {
  const rr = { a: { productId: "p1", size: "8", qty: 2, requestingLocation: "hub1", status: "open", createdAt: iso(NOW - 10 * DAY),
    hub3Sending: { by: "u1", at: iso(NOW - 3600e3) }, createdFrom: { via: "hub3_pull", destHave: 0, target: 3 } } };
  const mv = [{ type: "transfer_out", from: "hub3", to: "hub1", productId: "p1", size: "8", qty: 2, ts: iso(NOW - 3600e3), link: { refillId: "a" } }];
  const p = plan({ refillRequests: rr, movements: mv, stock: { hub3: { p1: { 8: cell(0) } }, hub1: { p1: { 8: cell(2) } } } });
  assert.deepEqual(p.withdrawals, []);
  assert.deepEqual(p.finalize.map((f) => [f.refillId, f.qty]), [["a", 2]]);
  const db = makeFakeDb({ refill_requests: rr, stock: { hub3: { p1: { 8: cell(0) } } } });
  const s = await _applyHub3Pull({ db, plan: { hub3PullCandidates: [] }, config: { hub3Pull: { mode: "live" } }, products: { p1: SNK }, stock: { hub3: { p1: { 8: cell(0) } }, hub1: { p1: { 8: cell(2) } } }, refillRequests: rr, openIndex: {}, movements: mv, runId: "r", startedAt: iso(NOW), nowMs: NOW, paused: new Set() });
  assert.equal(s.finalized, 1);
  const a = readAt(db.state.root, "refill_requests/a");
  assert.deepEqual([a.status, a.sentQty, a.hub3Short, a.movementId], ["fulfilled", 2, undefined, "h3p_a"]);
  assert.equal(readAt(db.state.root, "refill_engine/hub3Pull/open"), null);
});

test("review round 2: a reservation keyed either way (Free_Size or _) counts", () => {
  assert.equal(hp.reservedAt({ p: { _: { o: { locs: { hub3: 1 } } } } }, "p", "Free_Size", "hub3"), 1);
  assert.equal(hp.reservedAt({ p: { Free_Size: { o: { locs: { hub3: 2 } } } } }, "p", "_", "hub3"), 2);
});

test("step 1 only toward Marathon demand: no hub sale of the product in demandDays and no real Central ask → nothing", () => {
  const p = hp.planHub3Pull({ nowMs: NOW, config: CFG, products: { p1: SNK }, candidates: [cand()], stock: { hub3: { p1: { 8: cell(3) } } } });
  assert.equal(p.intents.length, 0);
  assert.equal(p.skipped.step1_no_hub_demand, 1);
  const old = [{ type: "sold", from: "hub1", productId: "p1", size: "7", qty: 1, ts: iso(NOW - 40 * DAY) }];
  assert.equal(hp.planHub3Pull({ nowMs: NOW, config: CFG, products: { p1: SNK }, candidates: [cand()], stock: { hub3: { p1: { 8: cell(3) } } }, movements: old }).intents.length, 0, "a sale older than demandDays is not demand");
  const rej = { r1: { requestingLocation: "hub1", productId: "p1", size: "8", status: "cancelled", createdAt: iso(NOW - 2 * DAY), createdFrom: { engine: true, source: "central" } } };
  const q = hp.planHub3Pull({ nowMs: NOW, config: CFG, products: { p1: SNK }, candidates: [cand()], stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: rej });
  assert.deepEqual([q.intents[0].step, q.intents[0].evidence], [1, "central_rejected"]);
});

test("Central-ask demand is an allowlist: a refusal or 'Central had none' counts, a housekeeping cancel does not", () => {
  const row = (cancelReason) => ({ r1: { requestingLocation: "hub1", productId: "p1", size: "8", status: "cancelled", ...(cancelReason ? { cancelReason } : {}), createdAt: iso(NOW - 2 * DAY), createdFrom: { engine: true, source: "central" } } });
  const run = (rr) => hp.planHub3Pull({ nowMs: NOW, config: CFG, products: { p1: SNK }, candidates: [cand()], stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: rr }).intents.length;
  assert.equal(run(row(null)), 1);
  assert.equal(run(row("awaiting_upstream")), 1);
  assert.equal(run(row("unfillable")), 1);
  for (const r of ["solve_undone", "first_batch_path_off", "first_batch_hub2_present", "no_longer_needed", "already_in_stock"]) assert.equal(run(row(r)), 0, r);
});

test("OFF (rollback) or Hub 3 paused: nothing raised, but open rows are still withdrawn when no longer needed", async () => {
  const rr = { o1: { productId: "p1", size: "8", qty: 1, requestingLocation: "hub1", status: "open", createdAt: iso(NOW - DAY), createdFrom: { via: "hub3_pull", destHave: 1, target: 2 } } };
  const stock = { hub1: { p1: { 8: cell(2) } }, hub3: { p1: { 8: cell(3) } } };
  for (const [config, paused] of [[{ hub3Pull: { mode: "off" } }, new Set()], [{ hub3Pull: { mode: "live" } }, new Set(["hub3"])]]) {
    const db = makeFakeDb({ refill_requests: JSON.parse(JSON.stringify(rr)), stock });
    const s = await _applyHub3Pull({ db, plan: { hub3PullCandidates: [cand({ size: "9", sizeKey: "9" })] }, config, products: { p1: SNK }, stock, refillRequests: rr, openIndex: {}, movements: HUB_SALES, runId: "r", startedAt: iso(NOW), nowMs: NOW, paused });
    assert.equal(s.withdrawn, 1);
    assert.equal(s.created, undefined, "nothing raised");
    assert.deepEqual([readAt(db.state.root, "refill_requests/o1/status"), readAt(db.state.root, "refill_requests/o1/cancelReason")], ["cancelled", "no_longer_needed"]);
    assert.equal(readAt(db.state.root, "refill_engine/hub3Pull/open"), null);
  }
});

// ─── ZERO-SIZE RULE + PINE WALL (Junid, 6 Dec 2026 16:06) ───────────────────
const ZCFG = (zeroSize = "live", extra = {}) => ({ hub3Pull: { mode: "live", zeroSize, ...extra } });
// Hub 2 holds the product (sizes 7 and 8) but has NO 9, 10 or 11; Hub 3 has them; nobody sold anything.
const ZSTOCK = () => ({ hub2: { p1: { 7: cell(2), 8: cell(2) } }, hub3: { p1: { 9: cell(2), 10: cell(3), 11: cell(1) } }, central: { p1: { 9: cell(0) } } });
const zc = (size, o = {}) => cand({ dest: "hub2", size, sizeKey: size, target: 3, deficit: 3, ...o });
const zplan = (o = {}) => hp.planHub3Pull({ nowMs: NOW, config: ZCFG(), products: { p1: SNK }, stock: ZSTOCK(), candidates: ["9", "10", "11"].map((s) => zc(s)),
  refillRequests: {}, openIndex: {}, reservations: {}, proven: {}, movements: [], ...o });

test("zero-size: the hub has none of a size Hub 3 has → everything Hub 3 has, up to target; no sale/quiet/demand checks", () => {
  const off = zplan({ config: ZCFG("off") });
  assert.equal(off.intents.length, 0, "the old rules: no demand → nothing (the cause Junid saw)");
  assert.equal(off.skipped.step1_no_hub_demand, 2);
  assert.equal(off.skipped.step3_no_real_demand, 1);
  const p = zplan();
  assert.deepEqual(p.intents.map((i) => [i.size, i.qty, i.step, i.evidence]), [["10", 3, 4, "hub_has_none"], ["11", 1, 4, "hub_has_none"], ["9", 2, 4, "hub_has_none"]]);
  // Hub 3 sold the product yesterday: still pulled (no "Hub 3 hasn't sold it" check).
  const sold = zplan({ movements: [{ type: "sold", from: "hub3", productId: "p1", size: "11", qty: 1, ts: iso(NOW - DAY) }] });
  assert.equal(sold.intents.length, 3);
  // capped by the target (deficit 2) even when Hub 3 has 3
  assert.equal(zplan({ candidates: [zc("10", { target: 2, deficit: 2 })] }).intents[0].qty, 2);
});

test("zero-size: website reservations and open promises come off first; Central first; declined not re-asked", () => {
  const res = { p1: { 10: { o1: { locs: { hub3: 2 } } } } };
  assert.equal(zplan({ candidates: [zc("10")], reservations: res }).intents[0].qty, 1);
  const st = ZSTOCK(); st.central.p1[10] = cell(1);
  assert.equal(zplan({ candidates: [zc("10")], stock: st }).intents.length, 0);
  const declined = { d1: { productId: "p1", size: "10", qty: 3, requestingLocation: "hub2", status: "cancelled", cancelReason: "hub3_declined", hub3DecidedAt: iso(NOW - DAY), hub3QtyAfter: 3, createdFrom: { via: "hub3_pull" } } };
  assert.equal(zplan({ candidates: [zc("10")], refillRequests: declined }).intents.length, 0);
});

test("zero-size: only when the hub holds the product; sizes the hub has keep steps 1/2/3", () => {
  const st = { hub2: { p1: { 7: cell(0) } }, hub3: { p1: { 10: cell(3) } } };
  const p = zplan({ candidates: [zc("10")], stock: st });
  assert.equal(p.intents.length, 0, "a hub holding no unit of the product does not pull it");
  // Hub 2 holds 1 of size 8 (target 3): old step 1 — no demand → nothing.
  const has = zplan({ candidates: [zc("8", { deficit: 1 })], stock: { hub2: { p1: { 8: cell(2) } }, hub3: { p1: { 8: cell(3) } } } });
  assert.equal(has.intents.length, 0);
  assert.equal(has.skipped.step1_no_hub_demand, 1);
});

test("zero-size rows are raised first within each hub's cap", () => {
  const products = { p1: SNK, p0: SNK };
  const stock = { hub2: { p1: { 7: cell(1) }, p0: { 8: cell(1) } }, hub3: { p1: { 9: cell(2) }, p0: { 8: cell(3) } } };
  const proven = { hub2: { p0: { 8: { at: iso(NOW) } } } };
  const p = hp.planHub3Pull({ nowMs: NOW, config: ZCFG("live", { maxPerHub: { hub1: 40, hub2: 1 } }), products, stock, proven,
    candidates: [zc("8", { pid: "p0", deficit: 2 }), zc("9")], refillRequests: {}, openIndex: {}, reservations: {}, movements: [] });
  assert.deepEqual(p.intents.map((i) => [i.productId, i.step]), [["p1", 4]], "the zero-size row beats even a proven step 2 row");
  assert.equal(p.cappedByHub.hub2, 1);
});

test("zero-size: an open old-rule row on an empty cell asking less is superseded (withdrawn + raised in full), only inside the cap", () => {
  const old = { o6: { productId: "p1", size: "10", qty: 1, requestingLocation: "hub2", status: "open", createdAt: iso(NOW - 3600e3), createdFrom: { via: "hub3_pull", step: 1, destHave: 0, target: 3 } } };
  const p = zplan({ candidates: [], refillRequests: old });
  assert.deepEqual(p.intents.map((i) => [i.size, i.qty, i.supersedes]), [["10", 3, "o6"]]);
  assert.deepEqual(p.withdrawals.map((w) => [w.refillId, w.cancelReason]), [["o6", "superseded_zero_size"]]);
  const capped = zplan({ candidates: [], refillRequests: old, config: ZCFG("live", { maxPerHub: { hub1: 40, hub2: 0 } }) });
  assert.equal(capped.withdrawals.length, 0, "no replacement under the cap → the old row stands");
  const shadow = zplan({ candidates: [], refillRequests: old, config: ZCFG("shadow") });
  assert.deepEqual([shadow.intents.length, shadow.withdrawals.length, shadow.zeroShadow.length], [0, 0, 1]);
  // A row on a size the hub holds is never superseded.
  const st = ZSTOCK(); st.hub2.p1[10] = cell(1);
  const held = { o6: { ...old.o6, createdFrom: { ...old.o6.createdFrom, destHave: 1 } } };
  assert.equal(zplan({ candidates: [], refillRequests: held, stock: st }).withdrawals.length, 0);
});

test("zero-size shadow: the dry-run list is recorded while the old rules still decide", () => {
  const p = zplan({ config: ZCFG("shadow") });
  assert.equal(p.intents.length, 0);
  assert.deepEqual(p.zeroShadow.map((i) => [i.size, i.qty]), [["10", 3], ["11", 1], ["9", 2]]);
});

const PINE_ROW = (status, extra = {}) => ({ productId: "p1", size: "8", qty: 1, requestingLocation: "hub3", source: "hub2", status, createdAt: iso(NOW - DAY), createdFrom: { via: "pine_designer", batch: "b1" }, ...extra });

test("PINE WALL: a product the Pine move moved or has open rows for is never pulled back, by any rule; open pulls for it are withdrawn", () => {
  for (const pine of [PINE_ROW("open"), PINE_ROW("fulfilled", { sentQty: 1 })]) {
    const p = zplan({ refillRequests: { pd1: pine } });
    assert.equal(p.intents.length, 0);
    assert.equal(p.skipped.pine_designer_product, 1);
    assert.deepEqual(p.pineExcluded, ["p1"]);
  }
  // a declined Pine row moved nothing: no wall
  assert.equal(zplan({ refillRequests: { pd1: PINE_ROW("cancelled", { cancelReason: "pine_declined" }) } }).intents.length, 3);
  // a send whose row never closed: the ledger movement pd_{id} counts
  assert.equal(zplan({ refillRequests: { pd1: PINE_ROW("open", { status: "cancelled" }) }, movements: [{ id: "pd_pd1", type: "transfer_out", from: "hub2", to: "hub3", productId: "p1", size: "8", qty: 1, ts: iso(NOW) }] }).intents.length, 0);
  // the old steps are walled too
  assert.equal(plan({ stock: { hub3: { p1: { 8: cell(3) } } }, refillRequests: { pd1: PINE_ROW("open") } }).intents.length, 0);
  const open = { o1: { productId: "p1", size: "10", qty: 1, requestingLocation: "hub2", status: "open", createdAt: iso(NOW), createdFrom: { via: "hub3_pull", step: 1, target: 3 } } };
  const w = zplan({ refillRequests: { ...open, pd1: PINE_ROW("open") } });
  assert.deepEqual(w.withdrawals.map((x) => [x.refillId, x.cancelReason]), [["o1", "pine_designer_product"]]);
});

test("PINE WALL: a product a Hub 3 pull moved to a hub is never picked by the Pine move", () => {
  const pd = require("../lib/pine-designer.cjs");
  const { hub3PineGuard } = require("../lib/hub3-pine-guard.cjs");
  const pulled = { h1: { productId: "p1", size: "10", qty: 3, requestingLocation: "hub2", status: "fulfilled", sentQty: 3, createdFrom: { via: "hub3_pull", step: 4 } } };
  assert.deepEqual([...hub3PineGuard({ refillRequests: pulled }).hub3Pulled.keys()], ["p1"]);
  const products = { p1: { name: "Gucci Ace", brand: "Gucci", categoryKey: "sneakers", category: "Footwear" } };
  const stock = { hub2: { p1: { 7: cell(2), 8: cell(2), 10: cell(3) } }, hub3: {}, central: {} };
  const snap = { nowMs: NOW, config: {}, products, stock, movements: [], ledgerStartMs: NOW - 200 * DAY, reservations: {} };
  assert.equal(pd.selectPineDesigner({ ...snap, refillRequests: {} }).picks.length, 1, "control: it would be picked");
  const s = pd.selectPineDesigner({ ...snap, refillRequests: pulled });
  assert.equal(s.picks.length, 0);
  assert.deepEqual(s.skipped.hub3_pulled, ["p1"]);
});

test("scan apply: zero-size shadow writes the dry-run list; live supersedes only after the old row is withdrawn", async () => {
  const old = { o6: { productId: "p1", size: "10", qty: 1, requestingLocation: "hub2", status: "open", createdAt: iso(NOW - 3600e3), source: "hub3", createdFrom: { via: "hub3_pull", step: 1, destHave: 0, target: 3 } } };
  const base = { products: { p1: SNK }, stock: ZSTOCK(), openIndex: {}, movements: [], runId: "r1", startedAt: iso(NOW), nowMs: NOW, paused: new Set() };
  const planObj = { hub3PullCandidates: [zc("9"), zc("11")] };
  const db = makeFakeDb({ refill_requests: JSON.parse(JSON.stringify(old)) });
  const s = await _applyHub3Pull({ db, plan: planObj, config: ZCFG("shadow"), refillRequests: old, ...base });
  assert.deepEqual(s.zeroShadow, { hub1: 0, hub2: 3 });
  assert.equal(readAt(db.state.root, "refill_requests/o6/status"), "open");
  const live = await _applyHub3Pull({ db, plan: planObj, config: ZCFG("live"), refillRequests: old, ...base });
  assert.equal(live.created, 3);
  assert.equal(readAt(db.state.root, "refill_requests/o6/cancelReason"), "superseded_zero_size");
  const rows = Object.entries(readAt(db.state.root, "refill_requests")).filter(([id]) => id !== "o6").map(([, r]) => [r.size, r.qty, r.createdFrom.step]).sort();
  assert.deepEqual(rows, [["10", 3, 4], ["11", 1, 4], ["9", 2, 4]]);
  const mir = readAt(db.state.root, "refill_engine/hub3Pull/open");
  assert.deepEqual(Object.values(mir).map((e) => [e.size, e.qty]).sort(), [["10", 3], ["11", 1], ["9", 2]], "the tab shows the new rows at once; the superseded one is gone");
  // a row being sent is not withdrawn → its replacement is not raised
  const sending = { o6: { ...old.o6, hub3Sending: { by: "u", at: new Date().toISOString() } } };
  const db2 = makeFakeDb({ refill_requests: JSON.parse(JSON.stringify(sending)) });
  const l2 = await _applyHub3Pull({ db: db2, plan: { hub3PullCandidates: [] }, config: ZCFG("live"), refillRequests: sending, ...base });
  assert.equal(l2.created || 0, 0);
});

test("review: idle (off / paused) with zeroSize live supersedes nothing; a partial Pine send later cancelled still walls; missing target never supersedes", async () => {
  const old = { o6: { productId: "p1", size: "10", qty: 1, requestingLocation: "hub2", status: "open", createdAt: iso(NOW - 3600e3), source: "hub3", createdFrom: { via: "hub3_pull", step: 1, destHave: 0, target: 3 } } };
  assert.equal(zplan({ candidates: [], refillRequests: old, idle: true }).withdrawals.length, 0);
  const base = { products: { p1: SNK }, stock: ZSTOCK(), openIndex: {}, movements: [], runId: "r1", startedAt: iso(NOW), nowMs: NOW };
  for (const [config, paused] of [[{ hub3Pull: { mode: "off", zeroSize: "live" } }, new Set()], [ZCFG("live"), new Set(["hub3"])]]) {
    const db = makeFakeDb({ refill_requests: JSON.parse(JSON.stringify(old)) });
    await _applyHub3Pull({ db, plan: { hub3PullCandidates: [] }, config, refillRequests: old, paused, ...base });
    assert.equal(readAt(db.state.root, "refill_requests/o6/status"), "open");
  }
  const partial = { pd1: PINE_ROW("cancelled", { sentQty: 1, cancelReason: "pine_withdrawn" }) };
  assert.equal(zplan({ refillRequests: partial }).intents.length, 0);
  const noTarget = { o6: { ...old.o6, createdFrom: { via: "hub3_pull", step: 1, destHave: 0 } } };
  assert.equal(zplan({ candidates: [], refillRequests: noTarget }).withdrawals.length, 0);
});

test("review: zeroSize off leaves steps 1/2/3 exactly as before", () => {
  const stock = { hub3: { p1: { 8: cell(3) } } };
  const a = plan({ stock });
  const b = plan({ stock, config: { hub3Pull: { mode: "live", zeroSize: "off" } } });
  assert.deepEqual(a.intents, b.intents);
  assert.deepEqual(a.intents.map((i) => [i.qty, i.step]), [[1, 1]]);
});

test("zero-size: a hub product node read back as an ARRAY (integer size keys) still counts as held", () => {
  const arr = []; arr[6] = cell(1); arr[9] = cell(1); arr[10] = cell(0);
  const p = zplan({ candidates: [zc("10", { target: 2, deficit: 2 })], stock: { hub2: { p1: arr }, hub3: { p1: { 10: cell(1) } } } });
  assert.deepEqual(p.intents.map((i) => [i.size, i.qty, i.step]), [["10", 1, 4]]);
});

test("reservations read back as an ARRAY (integer size keys) still come off Hub 3", () => {
  const res = []; res[10] = { o1: { locs: { hub3: 2 } } };
  assert.equal(zplan({ candidates: [zc("10")], reservations: { p1: res } }).intents[0].qty, 1);
});

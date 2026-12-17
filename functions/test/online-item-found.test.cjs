// ─── "Item found" on a website-order line (Junid, 17 Dec 2026, S90-PACKFIX) ────────────────────────────────
// functions/onlineItemFound/index.cjs + lib/online-item-found.cjs, through the fake RTDB.
"use strict";
process.env.FIREBASE_DATABASE_EMULATOR_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9";
const test = require("node:test");
const assert = require("node:assert/strict");
const { handle } = require("../onlineItemFound/index.cjs");
const W = require("../lib/web-writedown.cjs");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

const NOW = Date.parse("2026-12-17T07:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();
const root = (db) => db.state.root;
const yes = async () => true;
const req = (over = {}, auth = { uid: "u-yusuf", token: {} }) => ({ auth, data: { orderKey: "9001", lineIndex: 1, by: { name: "yusuf" }, ...over } });
const cell = (qty) => ({ qty, updatedAt: iso(NOW - 3600e3), mv: "seed", v: 1, lastType: "received" });

const line = (over = {}) => ({
  lineId: "l1", pid: "p9", size: "XL", sizeKey: "XL", qty: 1, title: "Calvin Klein underwear men's", unitPriceCents: 38000, routeGen: 0,
  source: { locationId: "marathon-pe", status: "not_found", entryKey: "displayChecks_active/marathon-pe/online__9001__1" }, ...over,
});
const world = (over = {}, lineOver = {}) => ({
  online_orders: { 9001: {
    status: "needs_attention", orderNumber: 3054, attention: { kind: "not_found" }, attentionOpen: true,
    lines: [{ lineId: "l0", pid: "p1", size: "L", sizeKey: "L", qty: 1, title: "Lacoste short", source: { locationId: "marathon-pe", status: "handed" } }, line(lineOver)],
    basket: [true], basketBy: [{ at: 1, method: "manual", name: "yusuf", reason: "tap", uid: "u-yusuf" }],
    ...over,
  } },
  stock: { "marathon-pe": { p9: { XL: cell(1) } } },
});
const L1 = (db) => root(db).online_orders[9001].lines[1];

test("normal: the line is in the packer's hands, in the basket, ready to pack; no count touched when none was written down", async () => {
  const db = makeFakeDb(world());
  const r = await handle(db, req(), { now: NOW, canPack: yes });
  assert.deepEqual({ ok: r.ok, state: r.state, stock: r.stock, loc: r.loc }, { ok: true, state: "found", stock: "none", loc: "marathon-pe" });
  assert.equal(L1(db).source.status, "handed");
  assert.equal(L1(db).source.locationId, "marathon-pe");
  assert.equal(L1(db).itemFound.by.name, "yusuf"); assert.equal(L1(db).itemFound.by.uid, "u-yusuf"); assert.equal(L1(db).itemFound.at, NOW);
  assert.equal(L1(db).itemFound.prevSource.entryKey, "displayChecks_active/marathon-pe/online__9001__1"); // for the Mac mini to close
  assert.equal(root(db).online_orders[9001].basket[1], true);
  assert.equal(root(db).online_orders[9001].basketBy[1].uid, "u-yusuf");
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
  assert.equal(root(db).stock_movements, undefined);
});

test("count written down by the website not-found: that piece goes back once, on that shelf, through the app's own path", async () => {
  const db = makeFakeDb(world());
  const w = await W.writeDownSingle(db, { pid: "p9", sizeKey: "XL", size: "XL", loc: "marathon-pe", kind: "shop_not_found", orderId: "9001", orderNumber: 3054, line: 1, gen: 0, by: "u-z", at: NOW - 1800e3 }, { nowIso: iso(NOW - 1700e3) });
  assert.equal(w.wroteDown, true);
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 0);
  const r = await handle(db, req(), { now: NOW, canPack: yes });
  assert.equal(r.stock, "restored");
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
  assert.equal(Object.values(root(db).stock_movements).filter((m) => m.type === "web_found").length, 1);
  assert.equal(root(db).online_writedowns, undefined); // the row is closed
  assert.equal(L1(db).itemFound.stock.state, "restored");
});

test("double tap and two tablets at once: ONE claim, the count goes back exactly once", async () => {
  const db = makeFakeDb(world());
  await W.writeDownSingle(db, { pid: "p9", sizeKey: "XL", size: "XL", loc: "marathon-pe", kind: "shop_not_found", orderId: "9001", orderNumber: 3054, line: 1, gen: 0, by: "u-z", at: NOW - 1800e3 }, { nowIso: iso(NOW - 1700e3) });
  const out = await Promise.all([handle(db, req(), { now: NOW, canPack: yes }), handle(db, req({}, { uid: "u-junid", token: {} }), { now: NOW + 5, canPack: yes }), handle(db, req(), { now: NOW + 9, canPack: yes })]);
  assert.equal(out.filter((o) => o.state === "found").length, 1);
  assert.ok(out.every((o) => o.ok));
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1); // not 2
  assert.equal(Object.values(root(db).stock_movements).filter((m) => m.type === "web_found").length, 1);
  const again = await handle(db, req(), { now: NOW + 99, canPack: yes });
  assert.equal(again.state, "already");
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
});

test("the packer's 'Not here' mark wrote the count down: exactly that one piece goes back, once", async () => {
  const db = makeFakeDb(world({
    unavailableRequests: { l1_p9_XL: { rid: "l1_p9_XL", lineIndex: 1, pid: "p9", sizeKey: "XL", reason: "not_here", fromLoc: "marathon-pe", gen: 1, state: "committed", committedAt: NOW - 600e3,
      steps: { stock: { state: "done", movements: [{ id: "online_unavail_9001_l1_p9_XL_g1_notfound", type: "adjustment", from: "marathon-pe", to: null }] } } } },
  }, { source: { status: "unavailable" }, unavailable: { reason: "not_here", rid: "l1_p9_XL", gen: 1, fromSource: { locationId: "marathon-pe", status: "display" } } }));
  root(db).stock["marathon-pe"].p9.XL = { ...cell(0), mv: "online_unavail_9001_l1_p9_XL_g1_notfound" }; // the shelf is exactly as that write-down left it
  root(db).stock_movements = { online_unavail_9001_l1_p9_XL_g1_notfound: { type: "adjustment", productId: "p9" } };
  const r = await handle(db, req(), { now: NOW, canPack: yes });
  assert.equal(r.stock, "restored");
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
  assert.equal(L1(db).source.locationId, "marathon-pe");
  await handle(db, req(), { now: NOW + 50, canPack: yes });
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
});

test("a write-down that cannot be PROVEN changes no count", async () => {
  const db = makeFakeDb(world({
    unavailableRequests: { l1_p9_XL: { rid: "l1_p9_XL", lineIndex: 1, pid: "p9", sizeKey: "XL", reason: "not_here", fromLoc: "marathon-pe", gen: 1, state: "committed", steps: { stock: { state: "nothing_to_move", movements: [] } } } },
  }, { source: { status: "unavailable" } }));
  root(db).stock["marathon-pe"].p9.XL = cell(0);
  const r = await handle(db, req(), { now: NOW, canPack: yes });
  assert.equal(r.stock, "none");
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 0);
  assert.equal(L1(db).source.locationId, "marathon-pe"); // packing deducts here, once
});

test("alternatives already offered but not chosen: the original ships; the question to the customer is closed", async () => {
  const db = makeFakeDb(world({}, {
    source: { status: "unavailable" }, awaitingCustomer: { since: NOW - 3600e3, what: "alternatives" },
    resolution: { conversation: { state: "open", outbound: 1 } },
    escalation: { phase: "unavailable", attempts: [{ location: "marathon-pe", result: "not_found" }] },
  }));
  const r = await handle(db, req(), { now: NOW, canPack: yes });
  assert.equal(r.ok, true);
  assert.equal(L1(db).awaitingCustomer, undefined);
  assert.equal(L1(db).resolution.conversation.state, "closed");
  assert.equal(L1(db).resolution.conversation.closedBy, "item_found");
  assert.equal(L1(db).escalation, undefined);
  assert.equal(L1(db).itemFound.prevEscalation.phase, "unavailable"); // kept so the search can be cancelled and the story read
  assert.equal(L1(db).itemFound.prevAwaiting.what, "alternatives");
});

const refused = async (db, why, over) => {
  const before = JSON.stringify(root(db));
  await assert.rejects(handle(db, req(over), { now: NOW, canPack: yes }), (e) => e.code === "failed-precondition" && why.test(e.message));
  assert.equal(JSON.stringify(root(db)), before, "nothing changed");
};

test("already refunded / credited / replaced: never reopened, in plain words", async () => {
  await refused(makeFakeDb(world({}, { source: { status: "resolved" }, resolution: { outcome: { kind: "refund", amountCents: 38000 } } })), /settled — refunded or credited/);
  await refused(makeFakeDb(world({}, { source: { status: "unavailable" }, resolution: { outcome: { kind: "credit", amountCents: 38000 } } })), /refund, credit or replacement is already recorded/);
  await refused(makeFakeDb(world({}, { source: { status: "unavailable" }, resolution: { money: { state: "done", kind: "credit" } } })), /already recorded/);
  await refused(makeFakeDb(world({}, { source: { status: "unavailable" }, swappedFrom: { pid: "p7" } })), /chose a replacement/);
  await refused(makeFakeDb(world({}, { source: { status: "moved" } })), /follow-up parcel/);
});

test("shipped, being packed, or not an unavailable line: refused, nothing changed", async () => {
  await refused(makeFakeDb(world({ status: "packed", pack: { saleId: "s1" } })), /already packed/);
  await refused(makeFakeDb(world({ packClaim: { saleId: "s1", by: "u", at: NOW - 5 } })), /being packed/);
  await refused(makeFakeDb(world({ status: "closed" })), /not open any more/);
  await refused(makeFakeDb(world({}, { source: { status: "display" } })), /not marked unavailable/);
});

test("marked damaged: not shipped; a search being set up right now or a replacement in flight: wait", async () => {
  await refused(makeFakeDb(world({ unavailableRequests: { r: { lineIndex: 1, state: "committed", reason: "damaged" } } }, { source: { status: "unavailable" } })), /marked damaged/);
  await refused(makeFakeDb(world({ orderNowRequests: { "1_0": { lineIndex: 1, state: "applying" } } })), /being set up right now/);
  await refused(makeFakeDb(world({ swapRequests: { s: { lineIndex: 1, state: "pending" } } })), /replacement is being put on this line/);
});

test("searches not yet started for THIS line are cancelled; other lines' are left", async () => {
  const db = makeFakeDb(world({ orderNowRequests: { "1_0": { lineIndex: 1, state: "pending", at: 1 }, "0_0": { lineIndex: 0, state: "pending", at: 1 } }, agentRepicks: { c: { lineIndex: 1, state: "pending" } } }));
  await handle(db, req(), { now: NOW, canPack: yes });
  const o = root(db).online_orders[9001];
  assert.equal(o.orderNowRequests["1_0"].state, "cancelled");
  assert.equal(o.orderNowRequests["0_0"].state, "pending");
  assert.equal(o.agentRepicks.c.state, "cancelled");
});

test("the door: not a packer is refused; anonymous refused; bad keys refused", async () => {
  const db = makeFakeDb(world());
  await assert.rejects(handle(db, req(), { now: NOW, canPack: async () => false }), (e) => e.code === "permission-denied");
  await assert.rejects(handle(db, req({}, { uid: "u", token: { firebase: { sign_in_provider: "anonymous" } } }), { now: NOW, canPack: yes }), (e) => e.code === "unauthenticated");
  await assert.rejects(handle(db, req({ orderKey: "../x" }), { now: NOW, canPack: yes }), (e) => e.code === "invalid-argument");
  await assert.rejects(handle(db, req({ lineIndex: -1 }), { now: NOW, canPack: yes }), (e) => e.code === "invalid-argument");
  assert.equal(L1(db).source.status, "not_found");
});

test("a recount or delivery since the 'Not here' write-down already settled the count: nothing is added", async () => {
  const db = makeFakeDb(world({
    unavailableRequests: { l1_p9_XL: { rid: "l1_p9_XL", lineIndex: 1, pid: "p9", sizeKey: "XL", reason: "not_here", fromLoc: "marathon-pe", gen: 1, state: "committed",
      steps: { stock: { state: "done", movements: [{ id: "mv_nf", type: "adjustment", from: "marathon-pe", to: null }] } } } },
  }, { source: { status: "unavailable" } }));
  root(db).stock["marathon-pe"].p9.XL = { ...cell(1), mv: "a_later_count" }; // counted since: the piece is already on the books
  root(db).stock_movements = { mv_nf: { type: "adjustment" } };
  const r = await handle(db, req(), { now: NOW, canPack: yes });
  assert.equal(r.stock, "settled");
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
});

test("no proven write-down on a line being searched at a hub: the piece is at Marathon PE, so packing deducts there, not at the hub", async () => {
  const db = makeFakeDb(world({}, { source: { locationId: "hub1", status: "resolving", orderKeys: ["KQZ"] } }));
  const r = await handle(db, req(), { now: NOW, canPack: yes });
  assert.equal(r.loc, "marathon-pe");
  assert.equal(L1(db).source.locationId, "marathon-pe");
});

test("a first run that died after the claim: the next call (even once the order is packed) finishes the put-back, once", async () => {
  const db = makeFakeDb(world());
  await W.writeDownSingle(db, { pid: "p9", sizeKey: "XL", size: "XL", loc: "marathon-pe", kind: "shop_not_found", orderId: "9001", orderNumber: 3054, line: 1, gen: 0, by: "u-z", at: NOW - 1800e3 }, { nowIso: iso(NOW - 1700e3) });
  // The claim landed but the stock step never ran (simulated by running only the claim half).
  const logic = require("../lib/online-item-found.cjs");
  const o = root(db).online_orders[9001];
  const plan = logic.stockPlan({ orderKey: "9001", lineIndex: 1, line: o.lines[1], writeDowns: root(db).online_writedowns.p9.XL });
  await db.ref("online_orders/9001").set(logic.foundOrder(o, 1, { rid: logic.foundId("9001", 1, o.lines[1]), now: NOW, by: { uid: "u-yusuf", name: "yusuf" }, plan }));
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 0);
  assert.equal(L1(db).itemFound.stock.state, "pending");
  await db.ref("online_orders/9001/status").set("packed"); // the order was packed in between
  const r = await handle(db, req(), { now: NOW + 60e3, canPack: yes });
  assert.deepEqual({ ok: r.ok, state: r.state, stock: r.stock }, { ok: true, state: "already", stock: "restored" });
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
  await handle(db, req(), { now: NOW + 90e3, canPack: yes });
  assert.equal(root(db).stock["marathon-pe"].p9.XL.qty, 1);
  assert.equal(Object.values(root(db).stock_movements).filter((m) => m.type === "web_found").length, 1);
});

test("the Mac mini's queue row is written first, so a lost claim still finds the line", async () => {
  const db = makeFakeDb(world());
  await handle(db, req(), { now: NOW, canPack: yes });
  assert.deepEqual(root(db).online_item_found_queue["9001__1"], { orderKey: "9001", lineIndex: 1, at: NOW });
});

test("a payment link for a replacement is open (Jamie awaiting_payment): refused in plain words", async () => {
  const db = makeFakeDb(world());
  root(db).online_orders[9001].jimmyStatus = [{ pid: "p9", state: "awaiting_payment", diffCents: 15000 }];
  await assert.rejects(handle(db, req(), { now: NOW, canPack: yes }), /payment link/);
});

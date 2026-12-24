// ─── Reserved for online (Junid, 5 Dec 2026) ──────────────────────────────────
// Run: cd functions && node --test test/online-reserve.test.cjs
// Against the fake RTDB that deletes the way the real one does (helpers/fake-rtdb.cjs).

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const { syncOrderReserve, releaseForPack, refreshOverdue } = require("../onlineReserve/sync.cjs");
const { planOrder, takenAt } = require("../lib/online-reserve.cjs");

const T0 = Date.parse("2026-12-05T10:00:00Z");
const inc = (n) => n; // the fake has no ServerValue; a plain number is enough to see the marker written
const deps = (over = {}) => ({ nowMs: T0, on: true, increment: inc, ...over });

const dunk = (over = {}) => ({ pid: "dunk", size: "11C", sizeKey: "11C", qty: 1, title: "Kids SB Dunk", source: { locationId: "hub2", status: "pick" }, ...over });
const handed = (loc = "hub2", at = T0 - 60e3) => ({ locationId: loc, status: "handed", handedAt: at });
const cell = (db, loc = "hub2", pid = "dunk", sk = "11C") => readAt(db.state.root, `stock/${loc}/${pid}/${sk}/qty`);
const rec = (db, o, i) => readAt(db.state.root, `online_reserved/${o}/${i}`);

function world({ hub = 3, lines, status = "picking", extra = {} } = {}) {
  return makeFakeDb({
    stock: { hub2: { dunk: { "11C": { qty: hub, v: 1, mv: "seed", lastType: "received" } } } },
    online_orders: { o1: { orderNumber: 2611, status, lines, ...extra } },
    online_reservations: { dunk: { "11C": { o1: { qty: lines.length, ref: "#2611", locs: { hub2: lines.length }, at: 1 } } } },
  });
}

test("Junid's example: 3 pairs sent from Hub 2 (policy 3) → Hub 2 shows 0 at once; the units are reserved for online", async () => {
  const db = world({ lines: [dunk({ source: handed() }), dunk({ source: handed() }), dunk({ source: handed() })] });
  assert.equal(cell(db), 3);
  const r = await syncOrderReserve(db, "o1", deps());
  assert.deepEqual(r.actions.map((a) => a.kind), ["reserve", "reserve", "reserve"]);
  assert.equal(cell(db), 0, "the refill scan now reads 0 against a target of 3");
  for (const i of [0, 1, 2]) {
    assert.equal(rec(db, "o1", i).state, "out");
    assert.equal(readAt(db.state.root, `online_orders/o1/reserveOut/${i}/loc`), "hub2");
    const mv = readAt(db.state.root, `stock_movements/online_reserve_o1_${i}_g0`);
    assert.equal(mv.type, "online_reserve");
    assert.equal(mv.from, "hub2");
    assert.deepEqual(mv.onlineReserve.kind, "reserve");
  }
  // The hold row: no longer at the shelf (locs), counted as out.
  const hold = readAt(db.state.root, "online_reservations/dunk/11C/o1");
  assert.equal(hold.locs, undefined);
  assert.equal(hold.out, 3);
  assert.equal(hold.qty, 3);
  assert.equal(readAt(db.state.root, "stock/hub2/dunk/11C/lastType"), "adjustment");
  assert.ok(readAt(db.state.root, "online_reserved_open/o1"));
});

test("double click on Sent: a second pass (or a second trigger) deducts nothing more", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 1000 }));
  // the hub writes Sent again: same hand-over, handedAt restamped
  await db.ref("online_orders/o1/lines/0/source/handedAt").set(T0 + 5000);
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 6000 }));
  assert.equal(cell(db), 2);
  assert.equal(rec(db, "o1", 0).gen, 0);
});

test("two passes at the same moment (the lease) deduct once", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  const [a, b] = await Promise.all([syncOrderReserve(db, "o1", deps()), syncOrderReserve(db, "o1", deps())]);
  assert.equal(cell(db), 2);
  assert.equal([a, b].filter((x) => x.skipped === "locked").length + [a, b].filter((x) => x.actions.length === 1).length >= 1, true);
});

// The POS Pack: claim, release (onlineReservePackRelease), then the ordinary sale deducts (its sold row), then packed.
async function packWithRelease(db, { saleId, lines = [0], deducts = [["hub2", "dunk", "11C"]] }) {
  await db.ref("online_orders/o1/packClaim").set({ saleId, by: "u", at: T0 });
  const r = await releaseForPack(db, "o1", saleId, deps({ waitMs: 0 }));
  for (const [loc, pid, sk] of deducts) {
    const q = readAt(db.state.root, `stock/${loc}/${pid}/${sk}/qty`) || 0;
    await db.ref().update({ [`stock/${loc}/${pid}/${sk}/qty`]: Math.max(0, q - 1), [`stock_movements/sold:${saleId}:${loc}:${pid}:${sk}`]: { type: "sold", from: loc, qty: 1, before: { [loc]: q }, after: { [loc]: Math.max(0, q - 1) } } });
  }
  const packedLines = Object.fromEntries(lines.map((i) => [i, true]));
  const items = Object.fromEntries(lines.map((i, k) => [`L${k + 1}`, { productId: "dunk", size: "11C", qty: 1, deductFrom: "hub2", onlineLineIndex: i }]));
  await db.ref().update({ "online_orders/o1/status": "packed", "online_orders/o1/packedLines": packedLines, "online_orders/o1/pack": { saleId, by: "u", at: T0 }, [`pos/sales/${saleId}/lineItems`]: items });
  return r;
}

test("ship: the Pack puts the unit back, the pack sale deducts it as always → deducted once, nothing goes back after", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  assert.equal(cell(db), 2);
  const r = await packWithRelease(db, { saleId: "S1" });
  assert.deepEqual(r, { released: 1 });
  assert.equal(rec(db, "o1", 0).state, "released");
  assert.equal(readAt(db.state.root, "stock_movements/online_reserve_release_o1_0_g0/onlineReserve/kind"), "pack_release");
  const s = await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.deepEqual(s.actions.map((a) => a.kind), ["finish"]);
  assert.equal(cell(db), 2, "deducted once: at sent, then back for the sale, which took it");
  assert.equal(rec(db, "o1", 0).state, "sold");
  assert.equal(readAt(db.state.root, "online_orders/o1/reserveOut"), null);
  assert.equal(readAt(db.state.root, "online_reserved_open/o1"), null);
  // the last pair at the hub: the sale's row has no shortfall (a later customer return credits in full)
  const db2 = world({ hub: 1, lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db2, "o1", deps());
  assert.equal(cell(db2), 0);
  await packWithRelease(db2, { saleId: "S9" });
  assert.equal(readAt(db2.state.root, "stock_movements/sold:S9:hub2:dunk:11C/before/hub2"), 1);
  assert.equal(cell(db2), 0);
});

test("pack release is refused without this order's claim, and a second release releases nothing more", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  assert.equal((await releaseForPack(db, "o1", "SX", deps({ waitMs: 0 }))).error, "no-claim");
  await db.ref("online_orders/o1/packClaim").set({ saleId: "S1", by: "u", at: T0 });
  await releaseForPack(db, "o1", "S1", deps({ waitMs: 0 }));
  const again = await releaseForPack(db, "o1", "S1", deps({ waitMs: 0 }));
  assert.equal(again.released, 0);
  assert.equal(cell(db), 3);
});

test("released for a pack that never landed: after 10 minutes, still sent → taken off again (new reservation)", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref("online_orders/o1/packClaim").set({ saleId: "S1", by: "u", at: T0 });
  await releaseForPack(db, "o1", "S1", deps({ waitMs: 0 }));
  assert.equal(cell(db), 3);
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 5 * 60e3 }));
  assert.equal(cell(db), 3, "within the grace: waits for the pack");
  await db.ref("online_orders/o1/packClaim").set(null); // the packer's pack was refused, claim given back
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 11 * 60e3 }));
  assert.equal(cell(db), 2);
  assert.equal(rec(db, "o1", 0).state, "out");
  assert.equal(rec(db, "o1", 0).gen, 1);
});

test("released, then the order cancelled before the sale: the unit is already back — nothing moves again", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref("online_orders/o1/packClaim").set({ saleId: "S1", by: "u", at: T0 });
  await releaseForPack(db, "o1", "S1", deps({ waitMs: 0 }));
  await db.ref().update({ "online_orders/o1/status": "cancelled", "online_orders/o1/lines/0/source/status": "cancelled", "online_orders/o1/packClaim": null });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(cell(db), 3);
  assert.equal(rec(db, "o1", 0).state, "returned");
});

test("ship, from a till that has not reloaded: its sold row took it again → given back exactly what it took", async () => {
  const db = world({ hub: 3, lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  // the old till's pack sale deducted hub2 again: 2 → 1
  await db.ref().update({
    "online_orders/o1/status": "packed", "online_orders/o1/packedLines": { 0: true }, "online_orders/o1/pack": { saleId: "S2", by: "u", at: T0 },
    "pos/sales/S2/lineItems/L1": { productId: "dunk", size: "11C", qty: 1, deductFrom: "hub2", onlineLineIndex: 0 },
    "stock/hub2/dunk/11C/qty": 1,
    "stock_movements/sold:S2:hub2:dunk:11C": { type: "sold", from: "hub2", qty: 1, before: { hub2: 2 }, after: { hub2: 1 } },
  });
  const r = await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.deepEqual(r.actions.map((a) => a.kind), ["net"]);
  assert.equal(cell(db), 2, "one unit gone, not two");
  assert.equal(readAt(db.state.root, "stock_movements/online_reserve_net_o1_0_g0/type"), "online_reserve_net");
  assert.equal(rec(db, "o1", 0).state, "sold");
});

test("ship from an old till when the shelf was already empty: the sale took nothing → nothing given back", async () => {
  const db = world({ hub: 1, lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  assert.equal(cell(db), 0);
  await db.ref().update({
    "online_orders/o1/status": "packed", "online_orders/o1/packedLines": { 0: true }, "online_orders/o1/pack": { saleId: "S3", by: "u", at: T0 },
    "pos/sales/S3/lineItems/L1": { productId: "dunk", size: "11C", qty: 1, deductFrom: "hub2", onlineLineIndex: 0 },
    "stock_movements/sold:S3:hub2:dunk:11C": { type: "sold", from: "hub2", qty: 1, shortfall: 1, before: { hub2: 0 }, after: { hub2: 0 } },
  });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(cell(db), 0);
  assert.equal(readAt(db.state.root, "stock_movements/online_reserve_net_o1_0_g0"), null);
  assert.equal(rec(db, "o1", 0).state, "sold");
});

test("packed but the sold row is not in yet (offline till): waits, nothing given back, the sweep looks again", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref().update({
    "online_orders/o1/status": "packed", "online_orders/o1/packedLines": { 0: true }, "online_orders/o1/pack": { saleId: "S4", by: "u", at: T0 },
    "pos/sales/S4/lineItems/L1": { productId: "dunk", size: "11C", qty: 1, deductFrom: "hub2", onlineLineIndex: 0 },
  });
  const r = await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(r.actions.length, 0);
  assert.deepEqual(r.waiting, [0]);
  assert.equal(rec(db, "o1", 0).state, "out");
  assert.equal(readAt(db.state.root, "online_reserved_open/o1/wait"), true);
});

test("full cancel: every reserved unit goes straight back to the shelf it came from", async () => {
  const db = world({ lines: [dunk({ source: handed() }), dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  assert.equal(cell(db), 1);
  await db.ref("online_orders/o1/status").set("cancelled");
  await db.ref("online_orders/o1/lines/0/source/status").set("cancelled");
  await db.ref("online_orders/o1/lines/1/source/status").set("cancelled");
  const r = await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.deepEqual(r.actions.map((a) => a.kind), ["return", "return"]);
  assert.equal(cell(db), 3);
  assert.equal(readAt(db.state.root, "stock_movements/online_reserve_return_o1_0_g0/to"), "hub2");
  assert.equal(rec(db, "o1", 0).state, "returned");
  assert.equal(readAt(db.state.root, "online_reserved_open/o1"), null);
});

test("one-line cancel: only that line's unit goes back; the other stays reserved", async () => {
  const db = world({ lines: [dunk({ source: handed() }), dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref("online_orders/o1/lines/1/source/status").set("cancelled");
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(cell(db), 2);
  assert.equal(rec(db, "o1", 0).state, "out");
  assert.equal(rec(db, "o1", 1).state, "returned");
});

test("missing item: shipped without it (left out), then credited → its unit returns, nothing is lost", async () => {
  const db = world({ lines: [dunk({ source: handed() }), dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  assert.equal(cell(db), 1);
  // Ship available items: line 1 left out of the parcel (still handed on paper). The release covers both out units;
  // the sale deducts line 0 only; line 1 is then taken off again (still sent, not packed).
  await db.ref("online_orders/o1/leftOut").set({ 1: { at: T0, by: "u" } });
  await packWithRelease(db, { saleId: "S5", lines: [0] });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(rec(db, "o1", 0).state, "sold");
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 11 * 60e3 }));
  assert.equal(rec(db, "o1", 1).state, "out", "the missing pair is off the shelf again while it is looked for");
  assert.equal(cell(db), 1);
  // the customer is credited for it
  await db.ref("online_orders/o1/lines/1/source/status").set("resolved");
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 12 * 60e3 }));
  assert.equal(rec(db, "o1", 1).state, "returned");
  assert.equal(cell(db), 2, "the shipped pair gone once; the credited pair back on the books");
});

test("missing item marked Not here at packing: the write-off took it again → given back what it took", async () => {
  const db = world({ hub: 2, lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  assert.equal(cell(db), 1);
  await db.ref().update({
    "online_orders/o1/lines/0/source": { status: "unavailable" },
    "online_orders/o1/unavailableRequests/l0_dunk_11C": { rid: "l0_dunk_11C", lineIndex: 0, pid: "dunk", sizeKey: "11C", reason: "not_here", fromLoc: "hub2", at: T0 + 1000, state: "committed",
      steps: { stock: { state: "done", movements: [{ id: "online_unavail_o1_l0_dunk_11C_g0_notfound", type: "adjustment", from: "hub2", to: null, before: { hub2: 1 }, after: { hub2: 0 } }] } } },
    "stock/hub2/dunk/11C/qty": 0,
  });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(cell(db), 1, "the lost pair leaves the books once");
  assert.equal(rec(db, "o1", 0).state, "sold");
});

test("exchange: the reserved replacement is reserved and ships the same way; a return-only record holds nothing", async () => {
  const db = makeFakeDb({
    stock: { hub2: { dunk: { "11C": { qty: 2, v: 1 } } } },
    online_orders: {
      "exchange-2400-1": { orderNumber: "2400-EX", status: "ready", exchange: { inStore: null }, lines: [dunk({ source: handed() })] },
      "exchange-2401-1": { orderNumber: "2401-EX", status: "new", exchange: { returnOnly: true }, lines: [dunk({ returnOnly: true, source: handed() })] },
    },
  });
  await syncOrderReserve(db, "exchange-2400-1", deps());
  await syncOrderReserve(db, "exchange-2401-1", deps());
  assert.equal(cell(db), 1);
  assert.equal(rec(db, "exchange-2400-1", 0).state, "out");
  assert.equal(readAt(db.state.root, "online_reserved/exchange-2401-1"), null);
});

test("two orders for the last pair: only one takes it; the other is recorded short and deducts nothing", async () => {
  const db = makeFakeDb({
    stock: { hub2: { dunk: { "11C": { qty: 1, v: 1 } } } },
    online_orders: {
      a: { orderNumber: 1, status: "ready", lines: [dunk({ source: handed() })] },
      b: { orderNumber: 2, status: "ready", lines: [dunk({ source: handed() })] },
    },
  });
  await Promise.all([syncOrderReserve(db, "a", deps()), syncOrderReserve(db, "b", deps())]);
  assert.equal(cell(db), 0, "never below zero");
  const states = [rec(db, "a", 0).state, rec(db, "b", 0).state].sort();
  assert.deepEqual(states, ["out", "short"]);
  // the short one is not retried for the same hand-over
  await syncOrderReserve(db, "a", deps({ nowMs: T0 + 1e3 }));
  await syncOrderReserve(db, "b", deps({ nowMs: T0 + 1e3 }));
  assert.equal(cell(db), 0);
});

test("switch off: nothing new is reserved, but an open reservation still goes back on a cancel", async () => {
  const db = world({ lines: [dunk({ source: handed() }), dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref("online_orders/o1/lines/1/source/status").set("cancelled");
  await db.ref("online_orders/o1/lines/0/source/handedAt").set(T0 + 99);
  await syncOrderReserve(db, "o1", deps({ on: false, nowMs: T0 + 60e3 }));
  assert.equal(rec(db, "o1", 1).state, "returned");
  assert.equal(cell(db), 2);
});

test("re-routed after being sent: back to the first place; sent again from the second → reserved there", async () => {
  const db = makeFakeDb({
    stock: { hub2: { dunk: { "11C": { qty: 2, v: 1 } } }, hub1: { dunk: { "11C": { qty: 1, v: 1 } } } },
    online_orders: { o1: { orderNumber: 3, status: "picking", lines: [dunk({ source: handed("hub2") })] } },
  });
  await syncOrderReserve(db, "o1", deps());
  await db.ref("online_orders/o1/lines/0").update({ routeGen: 1, source: { locationId: "hub1", status: "pick" } });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 1e3 }));
  assert.equal(cell(db, "hub2"), 2);
  await db.ref("online_orders/o1/lines/0/source").set(handed("hub1", T0 + 2e3));
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 3e3 }));
  assert.equal(cell(db, "hub1"), 0);
  assert.equal(rec(db, "o1", 0).gen, 1);
  assert.equal(rec(db, "o1", 0).loc, "hub1");
});

test("no 7-day auto-return: an old reservation stays out and is LISTED", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  const later = T0 + 8 * 86400e3;
  await syncOrderReserve(db, "o1", deps({ nowMs: later }));
  assert.equal(rec(db, "o1", 0).state, "out");
  const items = await refreshOverdue(db, later);
  assert.equal(items.length, 1);
  assert.equal(items[0].ref, "#2611");
  assert.equal(items[0].days, 8);
  assert.equal(readAt(db.state.root, "online_reserved_overdue/n"), 1);
});

test("takenAt reads the row's own before/after", () => {
  assert.equal(takenAt({ before: { hub2: 3 }, after: { hub2: 2 } }, "hub2"), 1);
  assert.equal(takenAt({ type: "sold", from: "hub2", qty: 2, shortfall: 1 }, "hub2"), 1);
  assert.equal(takenAt({ before: { pe: 3 }, after: { pe: 2 } }, "hub2"), 0);
});

test("planOrder: a returned reservation is not re-reserved for the same hand-over", () => {
  const order = { id: "x", status: "ready", lines: [dunk({ source: handed() })] };
  const { handKey } = require("../lib/online-reserve.cjs");
  const p = planOrder({ order, recs: { 0: { state: "returned", handKey: handKey(order.lines[0]), gen: 0 } } });
  assert.equal(p.actions.length, 0);
});

test("a crash after the reserve movement, before the record: settled from the ledger, never lost or doubled", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  // the movement landed, the record says only "reserving"
  await db.ref().update({
    "online_reserved/o1/0": { pid: "dunk", size: "11C", sizeKey: "11C", loc: "hub2", qty: 1, gen: 0, state: "reserving", at: T0, mvId: "online_reserve_o1_0_g0" },
    "stock_movements/online_reserve_o1_0_g0": { type: "online_reserve", from: "hub2", qty: 1, before: { hub2: 3 }, after: { hub2: 2 } },
    "stock/hub2/dunk/11C/qty": 2,
  });
  await db.ref("online_orders/o1/lines/0/source/status").set("cancelled");
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 1e3 }));
  assert.equal(cell(db), 3, "the cancel returned the unit the crashed run took");
  // and one that never landed is simply tried again
  const db2 = world({ lines: [dunk({ source: handed() })] });
  await db2.ref("online_reserved/o1/0").set({ pid: "dunk", size: "11C", sizeKey: "11C", loc: "hub2", qty: 1, gen: 0, state: "reserving", at: T0, mvId: "online_reserve_o1_0_g0" });
  await syncOrderReserve(db2, "o1", deps({ nowMs: T0 + 1e3 }));
  assert.equal(cell(db2), 2);
  assert.equal(rec(db2, "o1", 0).state, "out");
});

test("cancelled after the packing room's Put back already booked the piece in: nothing is credited twice", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref().update({
    "online_orders/o1/status": "cancelled", "online_orders/o1/lines/0/source/status": "cancelled",
    "stock_movements/keeproom_o1_l0": { type: "adjustment", to: "marathon-pe", qty: 1, before: { "marathon-pe": 0 }, after: { "marathon-pe": 1 } },
  });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(cell(db), 2);
  assert.equal(rec(db, "o1", 0).state, "returned");
  assert.equal(readAt(db.state.root, "stock_movements/online_reserve_return_o1_0_g0"), null);
});

test("an old till sold ANOTHER item on the line: the reserved unit goes back to its shelf, nothing is netted", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref().update({
    "online_orders/o1/status": "packed", "online_orders/o1/packedLines": { 0: true }, "online_orders/o1/pack": { saleId: "S7", by: "u", at: T0 },
    "pos/sales/S7/lineItems/L1": { productId: "other", size: "9", qty: 1, deductFrom: "hub1", onlineLineIndex: 0 },
  });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(cell(db), 3);
  assert.equal(rec(db, "o1", 0).state, "returned");
});

test("Put back that MOVED the piece from its shelf (transfer): the return still runs, so the shelf is not short", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref().update({
    "online_orders/o1/status": "cancelled", "online_orders/o1/lines/0/source/status": "cancelled",
    "stock_movements/keeproom_o1_l0": { type: "transfer_in", from: "hub2", to: "marathon-pe", qty: 1, before: { hub2: 2, "marathon-pe": 0 }, after: { hub2: 1, "marathon-pe": 1 } },
    "stock/hub2/dunk/11C/qty": 1,
  });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 60e3 }));
  assert.equal(cell(db), 2, "3 − the piece now at Marathon PE");
});

test("pack release refused for an order cancelled since the till read it: the POS stops, no sale", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref().update({ "online_orders/o1/packClaim": { saleId: "S1", by: "u", at: T0 }, "online_orders/o1/status": "cancelled" });
  const r = await releaseForPack(db, "o1", "S1", deps({ waitMs: 0 }));
  assert.equal(r.error, "order-cancelled");
});

test("packed but its sold row is not in yet: a released unit stays on the books until the row lands, then finishes", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await syncOrderReserve(db, "o1", deps());
  await db.ref("online_orders/o1/packClaim").set({ saleId: "S2", by: "u", at: T0 });
  await releaseForPack(db, "o1", "S2", deps({ waitMs: 0 }));
  await db.ref().update({ "online_orders/o1/status": "packed", "online_orders/o1/packedLines": { 0: true }, "online_orders/o1/pack": { saleId: "S2", by: "u", at: T0 },
    "pos/sales/S2/lineItems/L1": { productId: "dunk", size: "11C", qty: 1, deductFrom: "hub2", onlineLineIndex: 0 } });
  const s = await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 1e3 }));
  assert.deepEqual(s.waiting, [0]);
  assert.equal(rec(db, "o1", 0).state, "released");
  await db.ref("stock_movements/sold:S2:hub2:dunk:11C").set({ type: "sold", from: "hub2", qty: 1, before: { hub2: 3 }, after: { hub2: 2 } });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 2e3 }));
  assert.equal(rec(db, "o1", 0).state, "sold");
});

test("a pass that finds the order busy asks the sweep to look again", async () => {
  const db = world({ lines: [dunk({ source: handed() })] });
  await db.ref("online_reserved_lock/o1").set({ token: "other", at: T0 });
  const r = await syncOrderReserve(db, "o1", deps());
  assert.equal(r.skipped, "locked");
  assert.ok(readAt(db.state.root, "online_reserved_dirty/o1"), "marked for the sweep");
  await db.ref("online_reserved_lock/o1").set(null);
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 1e3 }));
  assert.equal(readAt(db.state.root, "online_reserved_dirty/o1"), null, "cleared by the pass that worked it");
  assert.equal(cell(db), 2);
});

test("crash with the cell stamped but no ledger row: replayed, then returned if the line was cancelled — never lost", async () => {
  const db = world({ lines: [dunk({ source: { status: "cancelled", locationId: "hub2" } })] });
  const mv = { type: "online_reserve", from: "hub2", to: null, productId: "dunk", size: "11C", sizeKey: "11C", qty: 1, movementId: "online_reserve_o1_0_g0",
    actor: "system:online-reserve", actorRole: "admin", reason: "t", link: { orderId: "o1" }, ts: new Date(T0).toISOString(), onlineReserve: { orderId: "o1", line: 0, kind: "reserve", gen: 0 } };
  await db.ref("online_reserved/o1/0").set({ pid: "dunk", size: "11C", sizeKey: "11C", loc: "hub2", qty: 1, gen: 0, state: "reserving", at: T0, mvId: mv.movementId, mv });
  await syncOrderReserve(db, "o1", deps({ nowMs: T0 + 1e3 }));
  assert.equal(cell(db), 3);
  assert.equal(rec(db, "o1", 0).state, "returned");
});

test("overdue counts from when the unit was SENT (handKey), so a backfilled weeks-old hand-over is listed today", () => {
  const { overdueOf } = require("../lib/online-reserve.cjs");
  const now = Date.parse("2026-12-05T11:00:00Z");
  const sent = now - 20 * 86400e3;
  const rec = { state: "out", at: now - 60e3, handKey: `${sent}|0|p|9|hub1`, pid: "p", size: "9", loc: "hub1", qty: 1, ref: "#1" };
  const fresh = { ...rec, handKey: `${now - 86400e3}|0|p|9|hub1` };
  const iso = { ...rec, handKey: `${new Date(sent).toISOString()}|0|p|9|hub1` };
  const none = { ...rec, handKey: undefined };
  const out = overdueOf([{ orderId: "a", i: 0, rec }, { orderId: "b", i: 0, rec: fresh }, { orderId: "c", i: 0, rec: iso }, { orderId: "d", i: 0, rec: none }], now);
  assert.deepEqual(out.map((x) => [x.orderId, x.days]), [["a", 20], ["c", 20]]);
});

// ─── WRITE-OFF AFTER THREE REJECTS IN A ROW (Junid, 5 Dec 2026; was two days) ─
// Run: cd functions && node --test test/refusal-writeoff.test.cjs
//
// Owner rule (2026-09-23; threshold 4 → 2 on 2026-11-01): a location that refused one product/size on MIN_DISTINCT_DAYS
// different calendar days (Africa/Johannesburg), with no fulfilment of that size
// in between, does not have it — erase the pre-refusal paper count for that ONE
// cell automatically and let the flow restart (functions/lib/refusal-writeoff.cjs).
//
// Driven through the real planner, the real server-side writer
// (applyMovementAdmin) on the fake RTDB that deletes empties like the real one,
// and the real computeRefillPlan for "what happens next". The owner's case is
// the spine: Nike Tech Fleece Tracksuit Brown 2, Hub 2 / M, refused on 12, 14,
// 16 and 17 Sep with 3 on paper, while Central already sends 2 M to Hub 2 "for
// Marathon PE" under #641.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const { planRefusalWriteoffs, applyRefusalWriteoffs, sastDay, MIN_REJECTS } = require("../lib/refusal-writeoff.cjs");
const { computeRefillPlan, sanitizeUpdate } = require("../lib/refill-engine.cjs");

const NOW = Date.parse("2026-09-23T12:45:00.000Z");
const WINDOW_START = NOW - 45 * 864e5;
const PID = "p1780382141061";
const OTHER = "p_other";

const CONFIG = {
  enabled: true,
  mode: { hub1: "live", hub2: "live", "marathon-pe": "live", trophy: "live" },
  routes: { hub1: "central", hub2: "central", "marathon-pe": "hub2", trophy: "hub2" },
  ruleBasedTargets: true, maxUnitsPerIntent: 20, maxIntentsPerRun: 75,
  recheckCooldownMinutes: 1440, rejectStreakLimit: 4, staleIntentHours: 168,
};
const PRODUCTS = {
  [PID]: { name: "Nike Tech Fleece Tracksuit Brown 2", productType: "clothing", sizes: ["M", "L", "XL", "XXL"] },
  [OTHER]: { name: "Other", productType: "clothing", sizes: ["M"] },
};
const TARGETS = {
  hub2: { [PID]: { L: { target: 3, minQty: 2 }, M: { target: 3, minQty: 2 }, XL: { target: 2, minQty: 1 }, XXL: { target: 2, minQty: 1 } } },
  "marathon-pe": { [PID]: { L: { target: 2, minQty: 1 }, M: { target: 2, minQty: 1 }, XL: { target: 1, minQty: 1 }, XXL: { target: 1, minQty: 1 } } },
};
const cell = (qty, extra = {}) => ({ qty, v: 4, mv: "seed", lastType: "transfer_out", updatedAt: "2026-09-09T13:18:11.169Z", ...extra });
const STOCK = () => ({
  "marathon-pe": { [PID]: { L: cell(2), M: cell(0), XL: cell(1), XXL: cell(1) } },
  hub2: { [PID]: { L: cell(3), M: cell(3), XL: cell(2), XXL: cell(2) }, [OTHER]: { M: cell(4) } },
  central: { [PID]: { L: cell(56), M: cell(38), XL: cell(16), XXL: cell(17) } },
  trophy: {}, hub1: {},
});
// The four live refusals, resolved at these exact instants (UTC).
const REFUSED_AT = ["2026-09-12T11:30:40.428Z", "2026-09-14T08:45:31.184Z", "2026-09-16T10:15:04.806Z", "2026-09-17T14:15:22.516Z"];
const refusal = (at, extra = {}) => ({
  productId: PID, size: "M", qty: 2, requestingLocation: "marathon-pe", status: "cancelled",
  createdAt: new Date(Date.parse(at) - 3 * 3600e3).toISOString(), resolvedAt: at,
  createdFrom: { engine: true, source: "hub2" }, ...extra,
});
const RR = () => ({
  "-P15Ik7-dD5dDa-9Bfsh": { ...refusal("2026-09-09T13:30:05.515Z"), status: "fulfilled" },   // before the run
  "-P1JjNWAVHbqAgZsMicE": refusal(REFUSED_AT[0]),
  "-P1P_Uph_VRRq1rRY0um": refusal(REFUSED_AT[1]),
  "-P1ZI0x46_q8_ATlcwiA": refusal("2026-09-16T08:45:22.135Z", { cancelReason: "order_lost" }),   // engine withdrawal — says nothing
  "-P1dRdW8q1m4MUiAReYo": refusal(REFUSED_AT[2]),
  "-P1irJ2tVlblPwBJTi-J": refusal(REFUSED_AT[3]),
  // #641: Central is sending Hub 2 the shop's 2 M — open, untouched by any write-off.
  "-P2D7zGLmKPj6pjFYJaO": {
    productId: PID, size: "M", qty: 2, requestingLocation: "hub2", status: "open",
    createdAt: "2026-09-23T12:00:41.714Z", forDests: ["marathon-pe"],
    createdFrom: { engine: true, source: "central", passThrough: "disputed", forDests: ["marathon-pe"] },
  },
});
const OPEN = () => ({
  hub2: { [PID]: { M: { refillId: "-P2D7zGLmKPj6pjFYJaO", qty: 2, source: "central", createdAt: "2026-09-23T12:00:41.714Z", passThrough: "disputed", forDests: ["marathon-pe"] } } },
});
const STREAK = () => ({ "marathon-pe": { [PID]: { M: { count: 4, by: "hub2", lastTs: "2026-09-17T14:15:22.516Z" } } } });

function world(over = {}) {
  const stock = over.stock || STOCK();
  const init = {
    stock,
    refill_requests: over.rr || RR(),
    refill_engine: { open: OPEN(), rejectStreak: over.streak || STREAK(), ...(over.cursor ? { refusalWriteoffCursor: over.cursor } : {}) },
    users: { u_mike: { displayName: "Mike" } },
    stock_movements: over.movements || {},
  };
  return makeFakeDb(init, over.hooks || {});
}

// One scan's worth: read what the scan reads, plan, apply, return the patched snapshot.
async function scan(db, { config = CONFIG, now = NOW } = {}) {
  const root = db.state.root;
  const snapshot = {
    nowMs: now, config, products: PRODUCTS,
    stock: structuredClone(root.stock || {}),
    refillRequests: structuredClone(root.refill_requests || {}),
    movements: Object.values(structuredClone(root.stock_movements || {})),
    rejectStreak: structuredClone(root.refill_engine?.rejectStreak || {}),
    cursors: structuredClone(root.refill_engine?.refusalWriteoffCursor || {}),
    windowStartMs: now - 45 * 864e5,
  };
  const plan = planRefusalWriteoffs(snapshot);
  const update = async (patch, label) => {
    const { safe } = sanitizeUpdate(patch);
    try { await db.ref().update(safe); return true; } catch (e) { return false; }
  };
  const res = await applyRefusalWriteoffs({ db, writeoffs: plan.writeoffs, snapshot, update, nowMs: now, runId: "r1" });
  return { plan, res, snapshot };
}

const read = async (db, p) => (await db.ref(p).once("value")).val();

test("the tracksuit: Hub 2's phantom 3 M is erased as ONE refusal_writeoff, with its evidence", async () => {
  const db = world();
  const { plan, res } = await scan(db);
  assert.equal(plan.writeoffs.length, 1);
  assert.equal(res.applied.length, 1);
  const w = res.applied[0];
  assert.equal(w.loc, "hub2");
  assert.equal(w.size, "M");
  assert.equal(w.qty, 3);
  assert.deepEqual(w.days, ["2026-09-12", "2026-09-14", "2026-09-16", "2026-09-17"]);
  assert.deepEqual(w.refusals.map((r) => r.rrId), ["-P1JjNWAVHbqAgZsMicE", "-P1P_Uph_VRRq1rRY0um", "-P1dRdW8q1m4MUiAReYo", "-P1irJ2tVlblPwBJTi-J"]);
  assert.ok(w.refusals.every((r) => r.dest === "marathon-pe"));

  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 0);
  const row = await read(db, `stock_movements/${w.id}`);
  assert.equal(row.type, "refusal_writeoff");
  assert.equal(row.from, "hub2");
  assert.equal(row.to, undefined, "a debit has no destination (RTDB stores no null)");
  assert.equal(row.qty, 3);
  assert.deepEqual(row.before, { hub2: 3 });
  assert.deepEqual(row.after, { hub2: 0 });
  assert.deepEqual(row.writeoff.refusalIds, w.refusals.map((r) => r.rrId));
  // The record, the cursor and the digest queue all landed.
  assert.equal((await read(db, `refill_engine/refusalWriteoffs/${w.id}`)).qty, 3);
  assert.equal((await read(db, `refill_engine/refusalWriteoffCursor/hub2/${PID}/M`)).id, w.id);
  assert.equal(await read(db, `refill_engine/refusalWriteoffDigestQueue/${w.id}`), NOW);
});

test("ONLY the one cell moves: Hub 2 L/XL/XXL, another product at Hub 2, Central, PE and the open #641 leg are unchanged", async () => {
  const db = world();
  const before = structuredClone(db.state.root);
  await scan(db);
  const after = db.state.root;
  for (const s of ["L", "XL", "XXL"]) assert.deepEqual(after.stock.hub2[PID][s], before.stock.hub2[PID][s], `hub2 ${s}`);
  assert.deepEqual(after.stock.hub2[OTHER], before.stock.hub2[OTHER]);
  assert.deepEqual(after.stock.central, before.stock.central);
  assert.deepEqual(after.stock["marathon-pe"], before.stock["marathon-pe"]);
  // The inbound 2 M from Central: the request and the lock are untouched.
  assert.deepEqual(after.refill_requests["-P2D7zGLmKPj6pjFYJaO"], before.refill_requests["-P2D7zGLmKPj6pjFYJaO"]);
  assert.deepEqual(after.refill_engine.open, before.refill_engine.open);
  // Every cell except hub2/PID/M is byte-identical.
  const flat = (st) => {
    const out = {};
    for (const [l, byP] of Object.entries(st || {})) for (const [p, byS] of Object.entries(byP || {})) for (const [s, c] of Object.entries(byS || {})) out[`${l}|${p}|${s}`] = JSON.stringify(c);
    return out;
  };
  const a = flat(before.stock), b = flat(after.stock);
  const changed = Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]);
  assert.deepEqual(changed, [`hub2|${PID}|M`]);
});

test("the item leaves Recount Needed in the same scan, the #641 leg stays, and PE asks when the 2 land", async () => {
  const db = world();
  const { snapshot } = await scan(db);
  // Recount Needed is built from the streak and the cell — both settled.
  assert.equal(await read(db, `refill_engine/rejectStreak/marathon-pe/${PID}/M`), null);
  const base = { nowMs: NOW, config: CONFIG, targets: TARGETS, products: PRODUCTS, openIndex: OPEN(), orders: {}, retryState: {}, heldLines: {} };
  const plan = computeRefillPlan({ ...base, stock: snapshot.stock, refillRequests: snapshot.refillRequests, movements: snapshot.movements, rejectStreak: snapshot.rejectStreak });
  assert.ok(!plan.exceptions.recountNeeded.items.some((r) => r.pid === PID), "off Recount Needed");
  // The pass-through lock is not closed or shrunk: PE still needs its 2.
  assert.ok(!plan.closes.some((c) => c.dest === "hub2" && c.pid === PID));
  assert.ok(!plan.resizes.some((r) => r.dest === "hub2" && r.pid === PID));
  // No card for Hub 2's staff for the size they said is not there.
  assert.ok(!plan.intents.some((i) => i.source === "hub2" && i.productId === PID && i.sizeKey === "M"));

  // The 2 M land at Hub 2 (the lock closes as fulfilled) → next scan, PE's leg fires.
  const stock2 = structuredClone(snapshot.stock);
  stock2.hub2[PID].M.qty = 2;
  const rr2 = { ...snapshot.refillRequests, "-P2D7zGLmKPj6pjFYJaO": { ...snapshot.refillRequests["-P2D7zGLmKPj6pjFYJaO"], status: "fulfilled", resolvedAt: "2026-09-23T15:00:00.000Z" } };
  const mv2 = [...snapshot.movements, { type: "transfer_in", productId: PID, size: "M", qty: 2, from: "central", to: "hub2", ts: "2026-09-23T15:00:00.000Z", after: { hub2: 2 } }];
  const plan2 = computeRefillPlan({ ...base, nowMs: NOW + 3 * 3600e3, openIndex: {}, stock: stock2, refillRequests: rr2, movements: mv2, rejectStreak: snapshot.rejectStreak });
  const pe = plan2.intents.find((i) => i.dest === "marathon-pe" && i.productId === PID && i.sizeKey === "M");
  assert.ok(pe, "PE's request fires once the 2 M land");
  assert.equal(pe.source, "hub2");
  assert.equal(pe.qty, 2);
});

test("idempotent: the next scan plans nothing and moves nothing — one run is written off once", async () => {
  const db = world();
  await scan(db);
  const once = structuredClone(db.state.root);
  const { plan, res } = await scan(db, { now: NOW + 3600e3 });
  assert.equal(plan.writeoffs.length, 0);
  assert.equal(res.applied.length, 0);
  assert.deepEqual(db.state.root.stock, once.stock);
  assert.equal(Object.values(db.state.root.stock_movements).filter((m) => m.type === "refusal_writeoff").length, 1);
});

test("a scan that dies after the cell but before the record is repaired next scan — no second debit", async () => {
  const db = world();
  const snapshot1 = { nowMs: NOW, config: CONFIG, products: PRODUCTS, stock: structuredClone(db.state.root.stock), refillRequests: RR(), movements: [], rejectStreak: STREAK(), cursors: {}, windowStartMs: WINDOW_START };
  const plan = planRefusalWriteoffs(snapshot1);
  // The record/cursor write fails.
  const r1 = await applyRefusalWriteoffs({ db, writeoffs: plan.writeoffs, snapshot: snapshot1, update: async () => false, nowMs: NOW, runId: "r1" });
  assert.equal(r1.applied.length, 0);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 0);
  assert.equal(await read(db, "refill_engine/refusalWriteoffCursor"), null);
  const { plan: p2, res } = await scan(db, { now: NOW + 3600e3 });
  assert.equal(p2.writeoffs.length, 1);
  assert.equal(p2.writeoffs[0].repair, true);
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].qty, 3, "qty read back from the ledger");
  assert.equal(res.units, 0, "a repair debits nothing");
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 0);
  assert.equal(Object.values(db.state.root.stock_movements).filter((m) => m.type === "refusal_writeoff").length, 1);
  assert.ok(await read(db, `refill_engine/refusalWriteoffs/${plan.writeoffs[0].id}`));
});

test("a half-applied write-off whose cell then MOVED is still finished next scan — record and cursor, no second debit (architect, #1098)", async () => {
  const db = world();
  const snapshot1 = { nowMs: NOW, config: CONFIG, products: PRODUCTS, stock: structuredClone(db.state.root.stock), refillRequests: RR(), movements: [], rejectStreak: STREAK(), cursors: {}, windowStartMs: WINDOW_START };
  const plan = planRefusalWriteoffs(snapshot1);
  await applyRefusalWriteoffs({ db, writeoffs: plan.writeoffs, snapshot: snapshot1, update: async () => false, nowMs: NOW, runId: "r1" });
  assert.equal(await read(db, "refill_engine/refusalWriteoffCursor"), null);
  // 2 arrive before the next scan: the cell moves on (mv changes).
  await db.ref(`stock/hub2/${PID}/M`).update({ qty: 2, mv: "arr", updatedAt: "2026-09-23T13:10:00.000Z" });
  await db.ref("stock_movements/arr").set({ type: "transfer_in", productId: PID, size: "M", qty: 2, from: "central", to: "hub2", ts: "2026-09-23T13:10:00.000Z" });
  const { plan: p2, res } = await scan(db, { now: NOW + 3600e3 });
  assert.equal(p2.writeoffs.length, 1);
  assert.equal(p2.writeoffs[0].repair, true);
  assert.equal(p2.writeoffs[0].id, plan.writeoffs[0].id);
  assert.equal(res.units, 0, "a repair debits nothing");
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 2, "the 2 that arrived stay");
  assert.ok(await read(db, `refill_engine/refusalWriteoffs/${plan.writeoffs[0].id}`));
  assert.ok(await read(db, `refill_engine/refusalWriteoffCursor/hub2/${PID}/M`));
  assert.equal((await scan(db, { now: NOW + 7200e3 })).plan.writeoffs.length, 0, "and then nothing more");
});

test("a movement that leaves the SAME quantity between plan and apply still stops the zero (expectMv, CodeRabbit #1098)", async () => {
  const db = world();
  const root = db.state.root;
  const snapshot = { nowMs: NOW, config: CONFIG, products: PRODUCTS, stock: structuredClone(root.stock), refillRequests: RR(), movements: [], rejectStreak: STREAK(), cursors: {}, windowStartMs: WINDOW_START };
  const plan = planRefusalWriteoffs(snapshot);
  assert.equal(plan.writeoffs.length, 1);
  // A recount lands after the plan and leaves 3 (same qty, new mv).
  await db.ref(`stock/hub2/${PID}/M`).update({ mv: "recount1", updatedAt: "2026-09-23T12:44:00.000Z" });
  const res = await applyRefusalWriteoffs({ db, writeoffs: plan.writeoffs, snapshot, update: async () => true, nowMs: NOW });
  assert.equal(res.applied.length, 0);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 3);
});

test("a delivery AFTER the rejects is a stock movement: the count resets and nothing is erased (Junid, 5 Dec 2026)", async () => {
  const stock = STOCK();
  stock.hub2[PID].M = cell(5, { updatedAt: "2026-09-23T13:00:00.000Z" });
  const movements = {
    arr: { type: "transfer_in", productId: PID, size: "M", qty: 2, from: "central", to: "hub2", ts: "2026-09-23T13:00:00.000Z", before: { central: 38, hub2: 3 }, after: { central: 36, hub2: 5 } },
  };
  const rr = RR();
  rr["-P2D7zGLmKPj6pjFYJaO"].status = "fulfilled";   // Central's leg to Hub 2 — Central's fulfilment, not Hub 2's
  const db = world({ stock, movements });
  const { plan, res } = await scan(db);
  assert.equal(plan.writeoffs.length, 0);
  assert.equal(res.applied.length, 0);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 5, "the cell is untouched");
});

test("a sale BETWEEN rejects resets the count: only rejects after it count; the 3rd after it zeroes", async () => {
  // Rejects 12, 14 | sale 15 | rejects 16, 17 → two after the sale: nothing.
  const stock = STOCK();
  stock.hub2[PID].M = cell(2, { updatedAt: "2026-09-15T10:00:00.000Z" });
  const movements = { b: { type: "sold", productId: PID, size: "M", qty: 1, from: "hub2", ts: "2026-09-15T10:00:00.000Z", before: { hub2: 3 }, after: { hub2: 2 } } };
  const db = world({ stock, movements });
  assert.equal((await scan(db)).plan.writeoffs.length, 0);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 2);
  // A third reject after the sale (18 Sep): three in a row → the whole count goes to zero.
  const rr = RR();
  rr.third = refusal("2026-09-18T09:00:00.000Z");
  const db2 = world({ stock: (() => { const s = STOCK(); s.hub2[PID].M = cell(2, { updatedAt: "2026-09-15T10:00:00.000Z" }); return s; })(), movements, rr });
  const { res } = await scan(db2);
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].qty, 2);
  assert.deepEqual(res.applied[0].rejectTimes, ["2026-09-16T10:15:04.806Z", "2026-09-17T14:15:22.516Z", "2026-09-18T09:00:00.000Z"]);
  assert.equal((await read(db2, `stock/hub2/${PID}/M`)).qty, 0);
});

test("rejects count one by one, on the same day or on different days; a double tap counts once", async () => {
  assert.equal(MIN_REJECTS, 3);
  const base = { "-P15Ik7-dD5dDa-9Bfsh": RR()["-P15Ik7-dD5dDa-9Bfsh"] };
  // Three rejects on ONE day, an hour apart: three rejects → zero.
  const sameDay = { ...base, a: refusal("2026-09-12T08:00:00.000Z"), b: refusal("2026-09-12T09:00:00.000Z"), c: refusal("2026-09-12T10:00:00.000Z") };
  const db = world({ rr: sameDay });
  const { res } = await scan(db);
  assert.equal(res.applied.length, 1);
  assert.deepEqual(res.applied[0].days, ["2026-09-12"]);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 0);
  // Three rejects on three different days, up to six days apart: still three in a row → zero.
  const spread = { ...base, a: refusal("2026-09-10T08:00:00.000Z"), b: refusal("2026-09-15T08:00:00.000Z"), c: refusal("2026-09-21T08:00:00.000Z") };
  const db2 = world({ rr: spread });
  assert.equal((await scan(db2)).res.applied.length, 1);
  assert.equal((await read(db2, `stock/hub2/${PID}/M`)).qty, 0);
  // A double tap: two rejects 3 seconds apart are ONE reject → two in all, nothing.
  const dbl = { ...base, a: refusal("2026-09-12T08:00:00.000Z"), b: refusal("2026-09-14T08:00:00.000Z"), c: refusal("2026-09-14T08:00:03.000Z") };
  const db3 = world({ rr: dbl });
  assert.equal((await scan(db3)).plan.writeoffs.length, 0);
  assert.equal((await read(db3, `stock/hub2/${PID}/M`)).qty, 3);
  // Two lines of the same size refused in one look (PE's and Trophy's, 2 minutes apart) are one reject too.
  const oneLook = { ...base, a: refusal("2026-09-12T08:00:00.000Z"), b: refusal("2026-09-14T08:00:00.000Z"), c: refusal("2026-09-14T08:02:00.000Z", { requestingLocation: "trophy" }) };
  assert.equal((await scan(world({ rr: oneLook }))).plan.writeoffs.length, 0);
  // …and a real third reject later writes it off, listing three reject times.
  const later = { ...dbl, d: refusal("2026-09-15T08:00:00.000Z") };
  const db4 = world({ rr: later });
  const { res: r4 } = await scan(db4);
  assert.equal(r4.applied.length, 1);
  assert.equal(r4.applied[0].rejectTimes.length, 3);
});

test("2 rejects do nothing; the 3rd uninterrupted reject zeroes the size — once", async () => {
  const rr = { "-P15Ik7-dD5dDa-9Bfsh": RR()["-P15Ik7-dD5dDa-9Bfsh"] };
  REFUSED_AT.slice(0, 2).forEach((at, i) => { rr[`r${i}`] = refusal(at); });
  const db2 = world({ rr });
  const { plan: p2 } = await scan(db2);
  assert.equal(p2.writeoffs.length, 0, "2 rejects");
  assert.equal((await read(db2, `stock/hub2/${PID}/M`)).qty, 3);
  rr.r2 = refusal(REFUSED_AT[2]);
  const db = world({ rr });
  const { res } = await scan(db);
  assert.equal(res.applied.length, 1, "3 rejects");
  assert.equal(res.applied[0].qty, 3);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 0);
  // …and only once.
  assert.equal((await scan(db)).plan.writeoffs.length, 0);
});

test("a reject by a DIFFERENT location or of a DIFFERENT size never counts toward this cell", async () => {
  const base = { "-P15Ik7-dD5dDa-9Bfsh": RR()["-P15Ik7-dD5dDa-9Bfsh"] };
  const rr = {
    ...base,
    a: refusal(REFUSED_AT[0]), b: refusal(REFUSED_AT[1]),
    // Central refusing Hub 2's M: Central's cell, not Hub 2's.
    c: refusal(REFUSED_AT[2], { requestingLocation: "hub2", createdFrom: { engine: true, source: "central" } }),
    // Hub 2 refusing L: another cell.
    d: refusal(REFUSED_AT[3], { size: "L" }),
  };
  const db = world({ rr });
  const { plan } = await scan(db);
  assert.equal(plan.writeoffs.length, 0);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 3);
  assert.equal((await read(db, `stock/hub2/${PID}/L`)).qty, 3);
  assert.equal((await read(db, `stock/central/${PID}/M`)).qty, 38);
});

test("ANY movement type of the cell resets — a recount, a return, a website write-down, a reservation, one never seen before", async () => {
  for (const m of [
    { type: "adjustment", to: "hub2", qty: 1, reason: "recount" },
    { type: "adjustment", from: "hub2", qty: 1, reason: "count correction" },
    { type: "return", to: "hub2", qty: 1 },
    { type: "received", to: "hub2", qty: 1 },
    { type: "web_not_found", from: "hub2", qty: 1 },
    { type: "reserved_online", from: "hub2", qty: 1 },
    { type: "transfer_out", from: "hub2", to: "in_transit", qty: 1 },
  ]) {
    const movements = { x: { productId: PID, size: "M", ts: "2026-09-15T10:00:00.000Z", ...m } };
    const { plan } = await scan(world({ movements }));
    assert.equal(plan.writeoffs.length, 0, m.type);   // 12, 14 | movement | 16, 17 → two
  }
  // A movement of the SAME product and size at ANOTHER location does not reset this cell.
  const elsewhere = { x: { type: "sold", productId: PID, size: "M", from: "marathon-pe", qty: 1, ts: "2026-09-15T10:00:00.000Z" } };
  assert.equal((await scan(world({ movements: elsewhere }))).plan.writeoffs.length, 1);
  // Nor does a movement of another size at this location.
  const otherSize = { x: { type: "sold", productId: PID, size: "L", from: "hub2", qty: 1, ts: "2026-09-15T10:00:00.000Z" } };
  assert.equal((await scan(world({ movements: otherSize }))).plan.writeoffs.length, 1);
});

test("after a zeroing the count starts again from 0; the zero itself is not a movement that hides a run", async () => {
  const db = world();
  const { res } = await scan(db);
  assert.equal(res.applied.length, 1);
  const zeroAt = res.applied[0].writtenAt;
  // Stock arrives after the zero (a movement), then two rejects: nothing.
  await db.ref(`stock/hub2/${PID}/M`).update({ qty: 2, updatedAt: "2026-09-24T09:00:00.000Z", mv: "arr2" });
  await db.ref("stock_movements/arr2").set({ type: "transfer_in", productId: PID, size: "M", qty: 2, from: "central", to: "hub2", ts: "2026-09-24T09:00:00.000Z" });
  await db.ref("refill_engine/open").set(null);
  await db.ref("refill_requests/n1").set(refusal("2026-09-25T09:00:00.000Z"));
  await db.ref("refill_requests/n2").set(refusal("2026-09-26T09:00:00.000Z"));
  const later = Date.parse("2026-09-27T09:00:00.000Z");
  assert.equal((await scan(db, { now: later })).plan.writeoffs.length, 0);
  // The third zeroes again, as its own write-off.
  await db.ref("refill_requests/n3").set(refusal("2026-09-27T08:00:00.000Z"));
  const { res: r2 } = await scan(db, { now: later });
  assert.equal(r2.applied.length, 1);
  assert.notEqual(r2.applied[0].id, res.applied[0].id);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 0);
  assert.ok(zeroAt);
});

test("the calendar day is Johannesburg's: 23:30 UTC is already the next day", () => {
  assert.equal(sastDay(Date.parse("2026-09-12T21:59:59.000Z")), "2026-09-12");
  assert.equal(sastDay(Date.parse("2026-09-12T22:00:00.000Z")), "2026-09-13");
});

test("a fulfilment of the size in between restarts the count", async () => {
  const rr = RR();
  // After the fulfilment only ONE refused day is left (17 Sep) — below two.
  rr.fulfilledMid = { ...refusal("2026-09-17T12:00:00.000Z"), status: "fulfilled" };
  const db = world({ rr });
  const { plan } = await scan(db);
  assert.equal(plan.writeoffs.length, 0);
  // A PARTIAL send (sentQty > 0) found some — it restarts the count too.
  const rr2 = RR();
  rr2.partial = refusal("2026-09-17T12:00:00.000Z", { sentQty: 1 });
  const { plan: p2 } = await scan(world({ rr: rr2 }));
  assert.equal(p2.writeoffs.length, 0);
});

test("the cell moved between plan and apply → nothing is erased (next scan re-plans)", async () => {
  const db = world({
    hooks: {
      // A return lands at Hub 2 M the moment the writer reads the cell — a
      // stale plan must not erase 3 from a count it never saw. (A sale in the
      // gap is also refused, by the writer's no-overdraw floor.)
      beforeRead: async (path, state) => {
        if (path === `stock/hub2/${PID}/M` && state.root.stock.hub2[PID].M.qty === 3) state.root.stock.hub2[PID].M.qty = 4;
      },
    },
  });
  const { res } = await scan(db);
  assert.equal(res.applied.length, 0);
  assert.equal(res.skipped[0].reason, "cell_changed");
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 4);
  assert.equal(await read(db, "refill_engine/refusalWriteoffCursor"), null);
});

test("an open request against the location defers the write-off (someone may be picking it)", async () => {
  const rr = RR();
  rr.openAtHub2 = { ...refusal("2026-09-23T09:00:00.000Z"), status: "open", resolvedAt: null };
  const { plan } = await scan(world({ rr }));
  assert.equal(plan.writeoffs.length, 0);
  assert.equal(plan.deferred[0].reason, "request_open");
});

test("Central is covered too: Hub 2's leg refused by Central on four days erases Central's cell only", async () => {
  const rr = {};
  ["2026-09-01T09:00:00.000Z", "2026-09-03T09:00:00.000Z", "2026-09-05T09:00:00.000Z", "2026-09-08T09:00:00.000Z"].forEach((at, i) => {
    rr[`c${i}`] = { productId: PID, size: "XL", qty: 1, requestingLocation: "hub2", status: "cancelled", createdAt: at, resolvedAt: at,
      createdFrom: { engine: true, source: "central" }, rejectedBy: "admin", resolvedBy: "u_mike" };
  });
  const stock = STOCK();
  stock.central[PID].XL = cell(16, { updatedAt: "2026-08-17T10:35:03.044Z" });
  const db = world({ rr, stock, streak: { hub2: { [PID]: { XL: { count: 4, by: "central", lastTs: "2026-09-08T09:00:00.000Z" } } } } });
  const before = structuredClone(db.state.root.stock);
  const { res } = await scan(db);
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].loc, "central");
  assert.equal(res.applied[0].qty, 16);
  assert.deepEqual(res.applied[0].refusals.map((r) => r.byName), ["Mike", "Mike", "Mike", "Mike"]);
  assert.equal((await read(db, `stock/central/${PID}/XL`)).qty, 0);
  assert.deepEqual(db.state.root.stock.hub2, before.hub2);
  assert.deepEqual(db.state.root.stock.central[PID].M, before.central[PID].M);
  assert.equal(await read(db, `refill_engine/rejectStreak/hub2/${PID}/XL`), null, "Central's Recount Needed row is settled too");
});

test("Marathon Pine is excluded; a shop is never a refusing location; the kill switch stops it", async () => {
  const rrPine = {};
  REFUSED_AT.forEach((at, i) => { rrPine[`p${i}`] = refusal(at, { requestingLocation: "marathon-pine" }); });
  assert.equal((await scan(world({ rr: rrPine }))).plan.writeoffs.length, 0);

  const rrShop = {};
  REFUSED_AT.forEach((at, i) => { rrShop[`s${i}`] = refusal(at, { createdFrom: { engine: true, source: "marathon-pe" } }); });
  assert.equal((await scan(world({ rr: rrShop }))).plan.writeoffs.length, 0);

  // …but a FULFILMENT to Pine in the middle of the run still restarts the count.
  const rrPineFulfil = RR();
  rrPineFulfil.toPine = { ...refusal("2026-09-17T12:00:00.000Z", { requestingLocation: "marathon-pine" }), status: "fulfilled" };
  assert.equal((await scan(world({ rr: rrPineFulfil }))).plan.writeoffs.length, 0);

  const off = await scan(world(), { config: { ...CONFIG, refusalWriteoff: { enabled: false } } });
  assert.equal(off.plan.writeoffs.length, 0);
});

test("a run older than the ledger window: judged when the cell was untouched since, deferred when it was not", async () => {
  const rr = {};
  ["2026-07-20T09:00:00.000Z", "2026-07-22T09:00:00.000Z", "2026-07-24T09:00:00.000Z", "2026-07-27T09:00:00.000Z"].forEach((at, i) => { rr[`o${i}`] = refusal(at); });
  const untouched = STOCK();
  untouched.hub2[PID].M = cell(3, { updatedAt: "2026-07-14T12:17:22.608Z" });
  const a = await scan(world({ rr, stock: untouched }));
  assert.equal(a.res.applied.length, 1);
  assert.equal(a.res.applied[0].qty, 3);

  const touched = STOCK();
  touched.hub2[PID].M = cell(3, { updatedAt: "2026-07-30T09:00:00.000Z" });   // written after the first refusal, before the window
  const b = await scan(world({ rr, stock: touched }));
  assert.equal(b.plan.writeoffs.length, 0);
  assert.equal(b.plan.deferred[0].reason, "history_before_ledger_window");
});

test("the written-off cell stays inside the live /stock rule's lastType enum, so the next device sale validates", async () => {
  const db = world();
  await scan(db);
  const c = await read(db, `stock/hub2/${PID}/M`);
  assert.match(c.lastType, /^(received|opening|sold|transfer_in|transfer_out|adjustment|return)$/);
  assert.equal(c.qty, 0);
  assert.equal(c.relMv, undefined, "no in-flight stamp left behind");
});

test("an ARRAY-coerced /stock row (dense numeric sizes) is read and written at the right cell", async () => {
  const SNEAK = "p_sneak";
  const products = { ...PRODUCTS, [SNEAK]: { name: "Sneaker", productType: "footwear", sizes: ["0", "1", "2"] } };
  const stock = STOCK();
  stock.central[SNEAK] = [cell(1), cell(2), cell(7)];
  const rr = {};
  ["2026-09-10T09:00:00.000Z", "2026-09-12T09:00:00.000Z", "2026-09-14T09:00:00.000Z", "2026-09-16T09:00:00.000Z"].forEach((at, i) => {
    rr[`n${i}`] = { productId: SNEAK, size: "2", qty: 1, requestingLocation: "hub1", status: "cancelled", createdAt: at, resolvedAt: at, createdFrom: { engine: true, source: "central" } };
  });
  const db = world({ stock, rr });
  const root = db.state.root;
  const snapshot = { nowMs: NOW, config: CONFIG, products, stock: structuredClone(root.stock), refillRequests: rr, movements: [], rejectStreak: {}, cursors: {}, windowStartMs: WINDOW_START };
  const plan = planRefusalWriteoffs(snapshot);
  assert.equal(plan.writeoffs.length, 1);
  assert.equal(plan.writeoffs[0].qty, 7);
  const upd = async (patch) => { await db.ref().update(sanitizeUpdate(patch).safe); return true; };
  await applyRefusalWriteoffs({ db, writeoffs: plan.writeoffs, snapshot, update: upd, nowMs: NOW });
  assert.equal((await read(db, `stock/central/${SNEAK}/2`)).qty, 0);
  assert.equal((await read(db, `stock/central/${SNEAK}/1`)).qty, 2);
  assert.equal((await read(db, `stock/central/${SNEAK}/0`)).qty, 1);
});

// ── the engine's side: a write-off SETTLES the refusals it consumed ───────────
const writeoffRow = (loc, size, ts) => ({ type: "refusal_writeoff", productId: PID, size, qty: 3, from: loc, ts, before: { [loc]: 3 }, after: { [loc]: 0 } });
const planWith = (over) => computeRefillPlan({
  nowMs: NOW, config: CONFIG, targets: TARGETS, products: PRODUCTS, orders: {}, heldLines: {}, openIndex: {},
  stock: STOCK(), refillRequests: {}, movements: [], rejectStreak: {}, retryState: {}, ...over,
});

test("a shop resting out a 24h retry behind the refused size asks again the moment the hub's phantom is written off", () => {
  const stock = STOCK();
  stock.hub2[PID].M.qty = 0;
  const lastRej = "2026-09-23T09:00:00.000Z";
  const retryState = { "marathon-pe": { [PID]: { M: { retryCount: 4, lastRejectedAt: lastRej, firstRejectedAt: lastRej, nextRetryAt: "2026-09-24T09:00:00.000Z", source: "hub2" } } } };
  const refillRequests = { r: refusal(lastRej) };
  const parkedWithout = planWith({ stock, retryState, refillRequests });
  assert.ok(parkedWithout.exceptions.waitingForStock.items.some((r) => r.loc === "marathon-pe" && r.pid === PID && r.size === "M"), "control: without a write-off the shop waits");
  const lifted = planWith({ stock, retryState, refillRequests, movements: [writeoffRow("hub2", "M", "2026-09-23T10:00:00.000Z")] });
  assert.ok(!lifted.exceptions.waitingForStock.items.some((r) => r.loc === "marathon-pe" && r.pid === PID && r.size === "M"));
  // Hub 2 is empty, so the ask becomes a Central → Hub 2 leg — never a card for Hub 2's staff.
  assert.ok(!lifted.intents.some((i) => i.dest === "marathon-pe" && i.productId === PID && i.sizeKey === "M"));
  assert.ok(lifted.intents.some((i) => i.dest === "hub2" && i.source === "central" && i.productId === PID && i.sizeKey === "M"));
});

test("a write-off BEFORE the refusal does not lift it (only the refusals it consumed are settled)", () => {
  const stock = STOCK();
  stock.hub2[PID].M.qty = 0;
  const lastRej = "2026-09-23T09:00:00.000Z";
  const retryState = { "marathon-pe": { [PID]: { M: { retryCount: 1, lastRejectedAt: lastRej, firstRejectedAt: lastRej, nextRetryAt: "2026-09-24T09:00:00.000Z", source: "hub2" } } } };
  const plan = planWith({ stock, retryState, refillRequests: { r: refusal(lastRej) }, movements: [writeoffRow("hub2", "M", "2026-09-20T10:00:00.000Z")] });
  assert.ok(plan.exceptions.waitingForStock.items.some((r) => r.loc === "marathon-pe" && r.pid === PID && r.size === "M"));
});

test("#641's 'count disputed' Recount Needed row clears when the hub cell is written off", () => {
  const stock = STOCK();
  stock.hub2[PID].M.qty = 5;
  const landed = { productId: PID, size: "M", qty: 2, requestingLocation: "hub2", status: "fulfilled",
    createdAt: "2026-09-23T08:00:00.000Z", resolvedAt: "2026-09-23T09:00:00.000Z", forDests: ["marathon-pe"],
    createdFrom: { engine: true, source: "central", passThrough: "disputed", forDests: ["marathon-pe"] } };
  const withRow = planWith({ stock, refillRequests: { landed } });
  assert.ok(withRow.exceptions.recountNeeded.items.some((r) => r.countDisputed && r.pid === PID), "control: the disputed row is there");
  stock.hub2[PID].M.qty = 2;
  const cleared = planWith({ stock, refillRequests: { landed }, movements: [writeoffRow("hub2", "M", "2026-09-23T10:00:00.000Z")] });
  assert.ok(!cleared.exceptions.recountNeeded.items.some((r) => r.countDisputed && r.pid === PID));
});

test("a cell WRITTEN after the rejects with no ledger row was still moved: rejects before that write do not count", async () => {
  // Today it reads 6, written on 20 Sep with no movement row (a direct write,
  // a legacy tool). The rejects on 12-17 Sep came before it: nothing.
  const stock = STOCK();
  stock.hub2[PID].M = cell(6, { updatedAt: "2026-09-20T10:00:00.000Z" });
  const db = world({ stock });
  assert.equal((await scan(db)).plan.writeoffs.length, 0);
  assert.equal((await read(db, `stock/hub2/${PID}/M`)).qty, 6);
});

test("the day is when staff SAID no (refusedAt), not when the scan closed it the next morning", async () => {
  // Refusals said on 12 and 12 (19:30 SAST) Sep: one day. The 19:30 one was
  // closed by the 07:00 scan on the 13th — dated by resolvedAt it would be a
  // second day and erase the cell.
  const rr = {
    a: refusal("2026-09-12T08:00:00.000Z"),
    b: refusal("2026-09-13T05:00:00.000Z", { refusedAt: "2026-09-12T17:30:00.000Z", refusedByLoc: "hub2" }),
  };
  assert.equal((await scan(world({ rr }))).plan.writeoffs.length, 0);
  rr.e = refusal("2026-09-14T08:00:00.000Z");
  const { res } = await scan(world({ rr }));
  assert.deepEqual(res.applied[0].days, ["2026-09-12", "2026-09-14"]);
  assert.equal(res.applied[0].refusals.find((x) => x.rrId === "b").at, "2026-09-12T17:30:00.000Z");
});

test("the engine's close of a refused shop line carries WHEN it was refused and WHO (the hub)", () => {
  const order = { customerName: "Shop Refill", autoRefill: true, destShop: "marathon-pe", productId: PID, size: "M", qty: 2,
    createdAt: "2026-09-17T10:15:16.579Z", clothingRefillStatus: "rejected", clothingOutOfStockAt: "2026-09-17T14:05:00.000Z" };
  const plan = computeRefillPlan({
    nowMs: NOW, config: CONFIG, targets: TARGETS, products: PRODUCTS, stock: STOCK(), heldLines: {}, movements: [], retryState: {}, rejectStreak: {},
    orders: { "R001-1": order },
    refillRequests: { rq: { ...refusal("2026-09-17T10:15:16.579Z"), status: "open", resolvedAt: null } },
    openIndex: { "marathon-pe": { [PID]: { M: { refillId: "rq", orderId: "R001-1", orderCreatedAt: order.createdAt, qty: 2, createdAt: order.createdAt } } } },
  });
  const c = plan.closes.find((x) => x.refillId === "rq");
  assert.equal(c.humanReject, true);
  assert.equal(c.denier, "hub2");
  assert.equal(c.refusedAt, "2026-09-17T14:05:00.000Z");
});

test("Central declining a first-batch shop leg counts as a Central refusal — and only at Central", async () => {
  const declined = (at, source) => ({ productId: PID, size: "XL", qty: 1, requestingLocation: "marathon-pe", status: "cancelled",
    createdAt: at, resolvedAt: at, cancelReason: "first_batch_central_declined", createdFrom: { source } });
  const days = ["2026-09-01T09:00:00.000Z", "2026-09-03T09:00:00.000Z", "2026-09-05T09:00:00.000Z", "2026-09-08T09:00:00.000Z"];
  const rrC = Object.fromEntries(days.map((d, i) => [`fb${i}`, declined(d, "central")]));
  const stock = STOCK();
  stock.central[PID].XL = cell(16, { updatedAt: "2026-08-17T10:35:03.044Z" });
  const { res } = await scan(world({ rr: rrC, stock }));
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].loc, "central");
  const rrH = Object.fromEntries(days.map((d, i) => [`fb${i}`, declined(d, "hub2")]));
  assert.equal((await scan(world({ rr: rrH }))).plan.writeoffs.length, 0);
});

test("a 'Free Size' product: the one '_' cell is written off, and the engine lifts the shop behind it", async () => {
  const FS = "p_free";
  const products = { ...PRODUCTS, [FS]: { name: "Beanie", productType: "clothing", sizes: ["Free Size"] } };
  const stock = STOCK();
  stock.hub2[FS] = { _: cell(2) };
  const rr = Object.fromEntries(REFUSED_AT.map((at, i) => [`f${i}`, { ...refusal(at), productId: FS, size: "Free Size" }]));
  const db = world({ stock, rr, streak: { "marathon-pe": { [FS]: { Free_Size: { count: 4, by: "hub2", lastTs: REFUSED_AT[3] } } } } });
  const root = db.state.root;
  const snapshot = { nowMs: NOW, config: CONFIG, products, stock: structuredClone(root.stock), refillRequests: rr, movements: [], rejectStreak: structuredClone(root.refill_engine.rejectStreak), cursors: {}, windowStartMs: WINDOW_START };
  const plan = planRefusalWriteoffs(snapshot);
  const upd = async (p) => { await db.ref().update(sanitizeUpdate(p).safe); return true; };
  const res = await applyRefusalWriteoffs({ db, writeoffs: plan.writeoffs, snapshot, update: upd, nowMs: NOW });
  assert.equal(res.applied.length, 1);
  assert.equal((await read(db, `stock/hub2/${FS}/_`)).qty, 0);
  assert.equal(await read(db, `refill_engine/rejectStreak/marathon-pe/${FS}/Free_Size`), null, "the engine-keyed streak is cleared");
  const row = Object.values(db.state.root.stock_movements).find((m) => m.productId === FS);
  assert.equal(row.size, "Free Size");
  assert.deepEqual(row.writeoff.refusedBy, ["location:hub2", "location:hub2", "location:hub2", "location:hub2"]);
});

test("a qualifying run on a deleted product is reported as deferred, never silently dropped", async () => {
  const rr = Object.fromEntries(REFUSED_AT.map((at, i) => [`g${i}`, { ...refusal(at), productId: "p_gone" }]));
  const { plan } = await scan(world({ rr }));
  assert.equal(plan.writeoffs.length, 0);
  assert.equal(plan.deferred[0].reason, "product_deleted");
});

test("a request Central actually SENT is a fulfilment even if a stale Out of Stock tap marked it cancelled", async () => {
  const rr = RR();
  rr.raced = refusal("2026-09-17T12:00:00.000Z", { rejectedBy: "admin", fulfilledBy: { movementId: "rrf_raced", qty: 1 } });
  assert.equal((await scan(world({ rr }))).plan.writeoffs.length, 0);
});

test("a transfer OUT of the cell in the ledger restarts the count, with no request row at all — and so does one INTO it", async () => {
  const movements = { s: { type: "transfer_out", productId: PID, size: "M", qty: 1, from: "hub2", to: "marathon-pe", ts: "2026-09-17T12:00:00.000Z", before: { hub2: 4 }, after: { hub2: 3 } } };
  assert.equal((await scan(world({ movements }))).plan.writeoffs.length, 0);
  // Since 5 Dec 2026 a transfer INTO the cell is a stock movement too: 12, 14 | in 15 | 16, 17 → two rejects.
  const stock = STOCK(); stock.hub2[PID].M = cell(4, { updatedAt: "2026-09-15T10:00:00.000Z" });
  const inbound = { s: { type: "transfer_in", productId: PID, size: "M", qty: 1, from: "central", to: "hub2", ts: "2026-09-15T10:00:00.000Z", before: { hub2: 3 }, after: { hub2: 4 } } };
  assert.equal((await scan(world({ movements: inbound, stock }))).plan.writeoffs.length, 0);
});

test("a repair gives the engine the LIVE count, not the old ledger after", async () => {
  const db = world();
  const snapshot1 = { nowMs: NOW, config: CONFIG, products: PRODUCTS, stock: structuredClone(db.state.root.stock), refillRequests: RR(), movements: [], rejectStreak: STREAK(), cursors: {}, windowStartMs: WINDOW_START };
  await applyRefusalWriteoffs({ db, writeoffs: planRefusalWriteoffs(snapshot1).writeoffs, snapshot: snapshot1, update: async () => false, nowMs: NOW });
  // 2 arrive after the write-off landed but before the repair scan.
  db.state.root.stock.hub2[PID].M.qty = 2;
  const { snapshot } = await scan(db, { now: NOW + 3600e3 });
  assert.equal(snapshot.stock.hub2[PID].M.qty, 2);
});

test("a shadow-mode preview row never defers a write-off (nobody picks it)", async () => {
  const rr = RR();
  rr["SHDWrr-hub2-x"] = { ...refusal("2026-09-23T09:00:00.000Z"), status: "open", resolvedAt: null, shadow: true };
  assert.equal((await scan(world({ rr }))).plan.writeoffs.length, 1);
});

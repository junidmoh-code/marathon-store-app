// The whole scan, on a fixture with a Central delivery and NO session (S125, 20 Dec 2026).
// A product received into Central in the last 2 h waits; everything else flows (shop
// from hub, and Central legs for products NOT being received); the run is a real run;
// the first scan after the window raises the held leg exactly once; a stale or
// hand-written /receiving_session flag changes nothing and is never even read.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const admin = require("firebase-admin");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

const T0 = Date.parse("2026-12-21T08:10:00.000Z"); // 10:10 SAST, a Monday, inside the trading day
const iso = (ms) => new Date(ms).toISOString();
const cell = (qty) => ({ qty, v: 1 });

function world() {
  return {
    config: { refillEngine: { enabled: true, mode: { hub2: "live", "marathon-pe": "live" }, routes: { "marathon-pe": "hub2", hub2: "central" }, ruleBasedTargets: true, maxIntentsPerRun: 200, maxUnitsPerIntent: 20, staleIntentHours: 48 } },
    receiving_session: { active: true, openedAt: iso(T0 - 9 * 3600e3) },   // a STALE hand-written flag: must change nothing
    products: { pA: { name: "A", productType: "clothing", sizes: ["M"] }, pB: { name: "B", productType: "clothing", sizes: ["M"] }, pD: { name: "D", productType: "clothing", sizes: ["M"] } },
    stock_targets: { hub2: { pA: { M: { target: 5, minQty: 2 } }, pD: { M: { target: 5, minQty: 2 } } }, "marathon-pe": { pB: { M: { target: 4, minQty: 2 } } } },
    stock: { hub2: { pA: { M: cell(1) }, pD: { M: cell(1) }, pB: { M: cell(20) } }, central: { pA: { M: cell(50) }, pD: { M: cell(50) } }, "marathon-pe": { pB: { M: cell(0) } } },
    stock_movements: { m1: { type: "received", to: "central", productId: "pA", size: "M", qty: 5, ts: iso(T0 - 600e3) } },
    locations: { central: { name: "Central" }, hub2: { name: "Hub 2" }, "marathon-pe": { name: "PE", kind: "store" } },
  };
}
const read = async (db, p) => (await db.ref(p).once("value")).val();
const requests = async (db) => Object.values((await read(db, "refill_requests")) || {});
const bySource = (rows, pid) => rows.filter((r) => r.productId === pid).map((r) => `${r.requestingLocation}<-${r.createdFrom?.source}`);

function install(db) {
  try { admin.initializeApp({ projectId: "t" }); } catch (e) { /* already */ }
  const fn = () => db; fn.ServerValue = admin.database.ServerValue;
  Object.defineProperty(admin, "database", { value: fn, configurable: true, writable: true });
}

test("Central delivery, no session: shop and untouched-product legs flow, the just-received product waits, then is raised once", async () => {
  const reads = [];
  const db = makeFakeDb(world(), { beforeRead: async (path) => { reads.push(path); } });
  install(db);
  const realNow = Date.now; let now = T0; Date.now = () => now;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    let runs = await read(db, "refill_engine/runs");
    const r1 = runs[Object.keys(runs)[0]];
    assert.equal(r1.skipped, undefined, "a run during a delivery is a real run, not a skip");
    assert.ok(r1.finishedAt, "it finished");
    assert.ok(r1.counts.receiveHold && r1.counts.receiveHold.intents === 1, "one Central leg held, logged: " + JSON.stringify(r1.counts.receiveHold));
    assert.deepEqual(r1.counts.receiveHold.byDest, { hub2: 1 });
    assert.deepEqual(r1.counts.receiveHold.pids, ["pA"]);
    assert.equal(r1.counts.receiveHold.windowHours, 2);
    let rows = await requests(db);
    assert.deepEqual(bySource(rows, "pB"), ["marathon-pe<-hub2"], "shop-from-hub flowed");
    assert.deepEqual(bySource(rows, "pD"), ["hub2<-central"], "a Central leg for a product NOT being received is raised");
    assert.deepEqual(bySource(rows, "pA"), [], "the just-received product's Central leg waits");
    assert.ok(await read(db, "stock_exceptions/latest"), "exceptions are still recomputed during a delivery");
    assert.equal(reads.filter((p) => /receiving_session/.test(p)).length, 0, "the engine never reads /receiving_session");
    assert.equal((await read(db, "receiving_session")).active, true, "the stale flag is untouched and changes nothing");
    // an hour later: still inside the 2 h window (a second receive extends it)
    await db.ref("stock_movements/m2").set({ type: "received", to: "central", productId: "pA", size: "M", qty: 3, ts: iso(T0 + 3000e3) });
    now = T0 + 3600e3; await _runScan();
    runs = await read(db, "refill_engine/runs");
    assert.equal(Object.values(runs).filter((r) => r.skipped).length, 0, "no skipped run");
    assert.equal(await read(db, "refill_engine/skipAlert"), null, "no 2-skip alert: these were real runs");
    assert.deepEqual(bySource(await requests(db), "pB"), ["marathon-pe<-hub2"], "not duplicated");
    assert.deepEqual(bySource(await requests(db), "pA"), []);
    // the window passes (2 h after the LAST receive at T0+50min)
    now = T0 + 3000e3 + 7260e3; await _runScan();
    rows = await requests(db);
    assert.deepEqual(bySource(rows, "pA"), ["hub2<-central"], "the held Central leg is raised, once");
    assert.deepEqual(bySource(rows, "pB"), ["marathon-pe<-hub2"], "and the shop request is not raised again");
    now += 3600e3; await _runScan();
    rows = await requests(db);
    assert.equal(bySource(rows, "pA").length, 1, "no duplicate on the following scan");
    assert.equal(bySource(rows, "pB").length, 1);
    assert.equal(bySource(rows, "pD").length, 1);
    const last = Object.values(await read(db, "refill_engine/runs")).pop();
    assert.equal(last.counts.receiveHold, undefined, "no hold once the window has passed");
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

test("no receive in the last 2 h: the run is a normal run with no hold record, whatever /receiving_session says", async () => {
  const w = world();
  w.stock_movements = { old: { type: "received", to: "central", productId: "pA", size: "M", qty: 5, ts: iso(T0 - 3 * 3600e3) } };
  const db = makeFakeDb(w);
  install(db);
  const realNow = Date.now; Date.now = () => T0;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    const r = Object.values(await read(db, "refill_engine/runs"))[0];
    assert.equal(r.counts.receiveHold, undefined);
    const rows = await requests(db);
    assert.deepEqual(bySource(rows, "pA"), ["hub2<-central"]);
    assert.deepEqual(bySource(rows, "pD"), ["hub2<-central"]);
    assert.deepEqual(bySource(rows, "pB"), ["marathon-pe<-hub2"]);
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

test("a delivery does not block the one-shot division release; Central shadow entries of the received product are kept", async () => {
  const w = world();
  w.config.refillEngine.divisionReleaseOnce = { requested: true };
  const db = makeFakeDb(w);
  install(db);
  const realNow = Date.now; Date.now = () => T0;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    const cfg = await read(db, "config/refillEngine");
    assert.ok(cfg.divisionReleaseOnce.consumedAt, "the one-shot is claimed as normal: a delivery is not a reason to skip it");
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

test("a distribution that lands BETWEEN the movements read and the stock reads is still guarded (CodeRabbit #1276)", async () => {
  const w = world();
  w.stock.hub2.pB = { M: cell(20) };
  w.stock_movements.mr = { type: "received", to: "central", productId: "pB", size: "M", qty: 9, ts: iso(T0 - 900e3) };
  let injected = false;
  let movReads = 0;
  const db = makeFakeDb(w, { beforeRead: async (path, state) => {
    // fires on the scan's SECOND stock_movements read (the guard's re-read, after every stock read);
    // the first read has already resolved by then, so only a re-read can see this row
    if (path === "stock_movements" && ++movReads === 2 && !injected) {
      injected = true;
      state.root.stock_movements.mx = { type: "transfer_out", from: "central", to: "hub2", productId: "pB", size: "M", qty: 6, ts: iso(T0 - 30e3), reason: "initial_distribution" };
    }
  } });
  install(db);
  const realNow = Date.now; Date.now = () => T0;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    assert.ok(injected, "fixture: the late movement was injected before the re-read");
    const rows = await requests(db);
    assert.deepEqual(bySource(rows, "pB"), [], "marathon-pe is not asked of hub2 for a cell Central just distributed into");
    const run = Object.values(await read(db, "refill_engine/runs"))[0];
    assert.equal(run.counts.receiveHold.hubCellGuard, 1);
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

test("a Central cell of a product being received is not written off (per product), and is once the window has passed", async () => {
  const w = world();
  w.products.pA.sizes = ["M", "L"];
  w.stock.central.pA = { M: cell(50), L: cell(9) };
  // three engine-sourced refusals BY Central of size L, spread over days, before the delivery
  w.refill_requests = Object.fromEntries([3, 2, 1].map((d, i) => [`r${i}`, { productId: "pA", size: "L", qty: 2, requestingLocation: "hub2", status: "cancelled",
    createdAt: iso(T0 - d * 864e5 - 3600e3), resolvedAt: iso(T0 - d * 864e5), rejectedBy: "warehouse", createdFrom: { engine: true, source: "central" } }]));
  const db = makeFakeDb(w);
  install(db);
  const realNow = Date.now; let now = T0; Date.now = () => now;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    const r1 = Object.values(await read(db, "refill_engine/runs"))[0];
    assert.equal(r1.counts.writeoffsHeldForReceive, 1, "the Central L write-off is held while pA is being received: " + JSON.stringify(r1.counts));
    assert.equal((await read(db, "stock/central/pA/L")).qty, 9, "the count is untouched");
    now = T0 + 3 * 3600e3; await _runScan();
    assert.equal((await read(db, "stock/central/pA/L")).qty, 0, "after the window the same refusals write the cell off");
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

test("Central shadow entries are kept only for the product being received; any other is recomputed as normal", async () => {
  const w = world();
  w.refill_engine = { shadow: { hub2: {
    pA: { M: { qty: 3, source: "central", priority: "normal", runId: "old" } },
    pQ: { M: { qty: 4, source: "central", priority: "normal", runId: "old" } },
  } } };
  const db = makeFakeDb(w);
  install(db);
  const realNow = Date.now; Date.now = () => T0;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    const sh = (await read(db, "refill_engine/shadow")) || {};
    assert.equal(sh.hub2?.pA?.M?.qty, 3, "the received product's previous Central shadow entry survived");
    assert.equal(sh.hub2?.pQ, undefined, "an untouched product's stale entry is recomputed away");
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

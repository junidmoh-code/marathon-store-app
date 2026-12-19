// The whole scan, on a fixture with a LIVE Central receive (S125 Part 3).
// Shop-from-hub flows every hour, the Central-sourced leg waits, the run is a real
// run (never a skip), and the first scan after the session closes raises the held
// leg exactly once.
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
    receiving_session: { active: true, openedAt: iso(T0 - 1800e3) },
    products: { pA: { name: "A", productType: "clothing", sizes: ["M"] }, pB: { name: "B", productType: "clothing", sizes: ["M"] } },
    stock_targets: { hub2: { pA: { M: { target: 5, minQty: 2 } } }, "marathon-pe": { pB: { M: { target: 4, minQty: 2 } } } },
    stock: { hub2: { pA: { M: cell(1) }, pB: { M: cell(20) } }, central: { pA: { M: cell(50) } }, "marathon-pe": { pB: { M: cell(0) } } },
    stock_movements: { m1: { type: "received", to: "central", productId: "pA", size: "M", qty: 5, ts: iso(T0 - 600e3) } },
    locations: { central: { name: "Central" }, hub2: { name: "Hub 2" }, "marathon-pe": { name: "PE", kind: "store" } },
  };
}
const read = async (db, p) => (await db.ref(p).once("value")).val();
const requests = async (db) => Object.values((await read(db, "refill_requests")) || {});
const bySource = (rows, pid) => rows.filter((r) => r.productId === pid).map((r) => `${r.requestingLocation}<-${r.createdFrom?.source}`);

test("live Central receive: shop request raised, Central leg held, real run, no alert; after close the Central leg is raised once", async () => {
  const db = makeFakeDb(world());
  try { admin.initializeApp({ projectId: "t" }); } catch (e) { /* already */ }
  const origDb = admin.database; const fn = () => db; fn.ServerValue = origDb.ServerValue;
  Object.defineProperty(admin, "database", { value: fn, configurable: true, writable: true });
  const realNow = Date.now; let now = T0; Date.now = () => now;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    // run 1: session live
    await _runScan();
    let runs = await read(db, "refill_engine/runs");
    const r1 = runs[Object.keys(runs)[0]];
    assert.equal(r1.skipped, undefined, "a live-receive run is a real run, not a skip");
    assert.ok(r1.finishedAt, "it finished");
    assert.ok(r1.counts.receivingHold && r1.counts.receivingHold.intents === 1, "one Central leg held, logged: " + JSON.stringify(r1.counts.receivingHold));
    assert.deepEqual(r1.counts.receivingHold.byDest, { hub2: 1 });
    assert.deepEqual(r1.counts.receivingHold.writesHeld, ["exceptions", "confidence", "stockAudit"]);
    let rows = await requests(db);
    assert.deepEqual(bySource(rows, "pB"), ["marathon-pe<-hub2"], "shop-from-hub flowed");
    assert.deepEqual(bySource(rows, "pA"), [], "nothing sourced from Central was raised");
    assert.equal(await read(db, "stock_exceptions/latest"), null, "exceptions are not recomputed mid-receive");
    assert.equal((await read(db, "receiving_session")).active, true, "the session is untouched");
    // run 2 an hour later: still live (fresh activity) -> still a real run, same single shop request
    (await read(db, "stock_movements")); await db.ref("stock_movements/m2").set({ type: "received", to: "central", productId: "pA", size: "M", qty: 3, ts: iso(T0 + 3000e3) });
    now = T0 + 3600e3; await _runScan();
    runs = await read(db, "refill_engine/runs");
    assert.equal(Object.values(runs).filter((r) => r.skipped).length, 0, "no skipped run");
    assert.equal(await read(db, "refill_engine/skipAlert"), null, "no 2-skip alert: these were real runs");
    assert.deepEqual(bySource(await requests(db), "pB"), ["marathon-pe<-hub2"], "not duplicated");
    assert.deepEqual(bySource(await requests(db), "pA"), []);
    // the session closes (the button, or the limit)
    await db.ref("receiving_session").set({ active: false, openedAt: iso(T0 - 1800e3), closedAt: iso(T0 + 4000e3) });
    now = T0 + 7200e3; await _runScan();
    rows = await requests(db);
    assert.deepEqual(bySource(rows, "pA"), ["hub2<-central"], "the held Central leg is raised, once");
    assert.deepEqual(bySource(rows, "pB"), ["marathon-pe<-hub2"], "and the shop request is not raised again");
    now = T0 + 10800e3; await _runScan();
    rows = await requests(db);
    assert.equal(bySource(rows, "pA").length, 1, "no duplicate on the following scan");
    assert.equal(bySource(rows, "pB").length, 1);
    const last = Object.values(await read(db, "refill_engine/runs")).pop();
    assert.equal(last.counts.receivingHold, undefined, "no hold once the session is closed");
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

test("live receive: the one-shot division release is not claimed, and previous Central shadow entries are kept", async () => {
  const w = world();
  w.config.refillEngine.divisionReleaseOnce = { requested: true };
  w.refill_engine = { shadow: { hub2: { pZ: { M: { qty: 3, source: "central", priority: "normal", runId: "old" } } } } };
  const db = makeFakeDb(w);
  try { admin.initializeApp({ projectId: "t" }); } catch (e) { /* already */ }
  const fn = () => db; fn.ServerValue = admin.database.ServerValue;
  Object.defineProperty(admin, "database", { value: fn, configurable: true, writable: true });
  const realNow = Date.now; Date.now = () => T0;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    const cfg = await read(db, "config/refillEngine");
    assert.equal(cfg.divisionReleaseOnce.consumedAt, undefined, "the one-shot flag is still unspent");
    assert.equal((await read(db, "refill_engine/shadow")).hub2.pZ.M.qty, 3, "the Central-sourced shadow entry survived");
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

test("a distribution that lands BETWEEN the movements read and the stock reads is still guarded (CodeRabbit #1276)", async () => {
  const w = world();
  w.stock.hub2.pB = { M: cell(20) };
  let injected = false;
  const db = makeFakeDb(w, { beforeRead: async (path, state) => {
    // fires when the scan reads stock/hub2 — AFTER its movements read has resolved
    if (path === "stock/hub2" && !injected) {
      injected = true;
      state.root.stock_movements.mx = { type: "transfer_out", from: "central", to: "hub2", productId: "pB", size: "M", qty: 6, ts: iso(T0 - 30e3), reason: "initial_distribution" };
    }
  } });
  try { admin.initializeApp({ projectId: "t" }); } catch (e) { /* already */ }
  const fn = () => db; fn.ServerValue = admin.database.ServerValue;
  Object.defineProperty(admin, "database", { value: fn, configurable: true, writable: true });
  const realNow = Date.now; Date.now = () => T0;
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const { _runScan } = require("../refill-scan.cjs");
    await _runScan();
    assert.ok(injected, "fixture: the late movement was injected during the stock reads");
    const rows = await requests(db);
    assert.deepEqual(bySource(rows, "pB"), [], "marathon-pe is not asked of hub2 for a cell Central just distributed into");
    const run = Object.values(await read(db, "refill_engine/runs"))[0];
    assert.equal(run.counts.receivingHold.hubCellGuard, 1);
  } finally { Date.now = realNow; console.log = log; console.warn = warn; }
});

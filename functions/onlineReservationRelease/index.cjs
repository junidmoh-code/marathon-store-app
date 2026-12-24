// ─── Stale website holds release by themselves (S115-RESERVED, 18 Dec 2026) ───
// docs/ONLINE-ORDERS.md "Releasing a finished order's holds". Logic: ../lib/online-reservation-release.cjs.
//
// DEPLOY (scoped — NEVER a bare --only functions, the POS shares this project):
//   firebase deploy --only functions:onlineReservationRelease
//
// When /online_orders/{orderId}/status becomes cancelled, closed or fulfilled_elsewhere, the order's hold rows
// (online_reservations/{pid}/{sizeKey}/{orderId}) are removed — unless the row has `out` units (onlineReserveSweep
// returns those). Every removed row is copied to /online_reservations_released/{orderId}/{pid}__{sizeKey} first-class
// so it can be put back, and the website count is refreshed through the same dirty counters the reserve sync bumps.
// Exact paths only; no whole-node read.

const { onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const L = require("../lib/online-reservation-release.cjs");

const OPTS = { instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retry: false };
const DIRTY_PATHS = ["shopify_inventory_dirty", "shopify_inventory_dirty_concrete"]; // as onlineReserve/sync.cjs
const BY = "onlineReservationRelease";

const read = async (db, path) => (await db.ref(path).get()).val();

/** Release one order. deps: { timestamp, increment } (admin sentinels in production). */
async function releaseOrder(db, orderId, deps = {}) {
  const SV = () => admin.database.ServerValue;
  const timestamp = deps.timestamp !== undefined ? deps.timestamp : SV().TIMESTAMP;
  const increment = deps.increment || ((n) => SV().increment(n));
  if (!L.orderIdOk(orderId)) return { released: [], kept: [], skipped: "bad order id" };
  const status = await read(db, `online_orders/${orderId}/status`);
  if (!L.isTerminalStatus(status)) return { released: [], kept: [], skipped: "not terminal" };
  const lines = await read(db, `online_orders/${orderId}/lines`);
  const cells = L.cellsOfOrder({ lines });
  const rows = {};
  for (const { pid, sizeKey } of cells) rows[`${pid}/${sizeKey}`] = await read(db, `online_reservations/${pid}/${sizeKey}/${orderId}`);
  const plan = L.planRelease({ status, lines }, rows);
  const released = [];
  for (const { pid, sizeKey } of plan.remove) {
    // Re-check status right before each removal: a reopened order keeps its hold.
    if (!L.isTerminalStatus(await read(db, `online_orders/${orderId}/status`))) break;
    // The undo copy goes down FIRST, so a crash after the removal can never lose the row.
    const logPath = `online_reservations_released/${orderId}/${pid}__${sizeKey}`;
    const planned = plan.remove.find((x) => x.pid === pid && x.sizeKey === sizeKey);
    await db.ref(logPath).set({ row: planned.row, status, releasedAt: timestamp, by: BY, state: "releasing" });
    let removed = null;
    const res = await db.ref(`online_reservations/${pid}/${sizeKey}/${orderId}`).transaction((cur) => {
      removed = null;
      if (cur === null || cur === undefined) return null;
      if (!L.rowRemovable(cur)) return undefined; // gained `out` units meanwhile: leave it
      removed = cur;
      return null;
    });
    if (!res.committed || !removed) { await db.ref(logPath).set(null).catch(() => {}); continue; }
    await db.ref(logPath).set({ row: removed, status, releasedAt: timestamp, by: BY });
    const up = {};
    for (const p of DIRTY_PATHS) up[`${p}/${pid}`] = increment(1);
    await db.ref().update(up).catch(() => {});
    released.push({ pid, sizeKey });
  }
  return { released, kept: plan.keep };
}

exports.onlineReservationRelease = onValueWritten({ ...OPTS, ref: "/online_orders/{orderId}/status" }, async (event) => {
  const after = event.data.after.val();
  if (event.data.before.val() === after || !L.isTerminalStatus(after)) return;
  const orderId = event.params.orderId;
  try {
    const r = await releaseOrder(admin.database(), orderId);
    if (r.released.length || r.kept.length) console.log(`onlineReservationRelease ${orderId} (${after}): released ${r.released.length}, kept ${r.kept.length} with units out`);
  } catch (e) {
    console.error(`onlineReservationRelease ${orderId}: ${String((e && e.message) || e)}`);
  }
});

exports._releaseOrder = releaseOrder;

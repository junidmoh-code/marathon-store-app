// ─── Store customer-order holds: the trigger and the sweep (S76-WEBSTOCK, Junid 13 Dec 2026) ───
// docs/ONLINE-ORDERS.md "Store customer-order holds". Logic: lib/customer-order-holds.cjs; I/O here.
//
// DEPLOY (scoped — NEVER a bare --only functions, the POS shares this project):
//   firebase deploy --only functions:customerOrderHold,functions:customerOrderHoldSweep
//
// Switch: /config/onlineOrders/customerHoldsOff = true stops NEW holds and removes each existing one the next time its
// order is looked at (the sweep looks at every one within 15 minutes). Absent = on.

const { onValueWritten } = require("firebase-functions/v2/database");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");
const L = require("../lib/customer-order-holds.cjs");

// retry: a failed first pass would leave the order with no index entry, which the sweep never sees. The sync is
// idempotent (it re-reads the order and writes the whole row), so a retried event is safe (architect review, S76).
const OPTS = { instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retry: true };
const SWITCH_PATH = "config/onlineOrders/customerHoldsOff";

const val = async (db, path) => (await db.ref(path).once("value")).val();

/** Re-read the order (never the event payload: ids recycle, delivery can be late) and make its hold match it. */
async function syncOrderHold(db, orderId, { nowMs = Date.now() } = {}) {
  if (!L.orderIdHoldable(orderId)) return { skipped: "not a customer order id" };
  for (let pass = 0; pass < 2; pass++) {
    const [order, prevIndex, off] = await Promise.all([val(db, `orders/${orderId}`), val(db, `${L.INDEX_PATH}/${orderId}`), val(db, SWITCH_PATH)]);
    let hold = null;
    if (off !== true && order && typeof order === "object") {
      const loc = L.sourceOf(order);
      const sent = order.status === L.SENT_STATUS;
      // Two tiny exact reads: the source is a real stock location, and (sent orders only) is it footwear?
      const locs = new Set();
      for (const l of [loc, sent ? order.destShop : null]) if (typeof l === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(l) && (await val(db, `locations/${l}`)) != null) locs.add(l);
      let product = null;
      if (sent && typeof order.productId === "string" && /^[^.#$[\]/]{1,200}$/.test(order.productId)) {
        const [categoryKey, category] = await Promise.all([val(db, `products/${order.productId}/categoryKey`), val(db, `products/${order.productId}/category`)]);
        product = { categoryKey, category };
      }
      hold = L.holdFor(orderId, order, { isStockLocation: (l) => locs.has(l), product });
    }
    const prevRow = prevIndex && typeof prevIndex === "object" && prevIndex.pid && prevIndex.sizeKey && prevIndex.holdKey
      ? await val(db, `${L.HOLDS_PATH}/${prevIndex.pid}/${prevIndex.sizeKey}/${prevIndex.holdKey}`) : null;
    const plan = L.planHold({ orderId, order, hold, prevIndex, prevRow, nowMs });
    if (!plan.changed) return { changed: false, hold };
    await applyPlan(db, orderId, plan.updates);
    // No Shopify dirty mark (S76-RESERVE-SHIP, Junid 13 Dec): the website listing quantity does not read these holds,
    // so it stays exactly as it was. The website ROUTER reads them (a held unit is never picked for a website order).
    // Settle a race with a second write to the same order: if the order moved while this pass worked, look once more.
    const again = await val(db, `orders/${orderId}`);
    if (L.holdFingerprint(again) === L.holdFingerprint(order)) return { changed: true, hold };
  }
  return { changed: true, settled: false };
}

/**
 * Apply a plan so that two overlapping syncs of one order can never strand a row the index no longer names
 * (CodeRabbit, #1203): 1) write the new row, 2) swap the index entry in a transaction and learn what it named
 * before, 3) delete that earlier row unless it is the one just written. Whoever replaces an index entry deletes
 * the row it named, and that row was always written before its index entry, so every row ends up indexed or gone.
 */
async function applyPlan(db, orderId, updates) {
  const idxPath = `${L.INDEX_PATH}/${orderId}`;
  const rows = {};
  let newRowPath = null;
  for (const [k, v] of Object.entries(updates)) {
    if (k.startsWith(`${L.HOLDS_PATH}/`) && v != null) { rows[k] = v; newRowPath = k; }
  }
  if (Object.keys(rows).length) await db.ref().update(rows);
  const nextIdx = Object.prototype.hasOwnProperty.call(updates, idxPath) ? updates[idxPath] : null;
  let prior = null;
  await db.ref(idxPath).transaction((cur) => { prior = cur; return nextIdx; });
  const stale = new Set();
  for (const [k, v] of Object.entries(updates)) if (k.startsWith(`${L.HOLDS_PATH}/`) && v == null) stale.add(k);
  if (prior && typeof prior === "object" && prior.pid && prior.sizeKey && prior.holdKey) stale.add(`${L.HOLDS_PATH}/${prior.pid}/${prior.sizeKey}/${prior.holdKey}`);
  stale.delete(newRowPath);
  if (stale.size) await db.ref().update(Object.fromEntries([...stale].map((k) => [k, null])));
}

async function run(orderId, why, { rethrow = false } = {}) {
  try {
    const r = await syncOrderHold(admin.database(), orderId);
    if (r.changed) console.log(`customerOrderHold ${orderId} (${why}): ${r.hold ? `held at ${r.hold.loc} (${r.hold.status})` : "released"}`);
  } catch (e) {
    console.error(`customerOrderHold ${orderId} (${why}): ${String((e && e.message) || e)}`);
    if (rethrow) throw e; // the trigger: let Functions retry the event
  }
}

// Any write to a store order: placed, sent, out of stock, collected, cancelled, re-pointed at another hub, deleted.
// The payload is only used to skip writes that change nothing a hold depends on (updatedAt, notes, flags).
exports.customerOrderHold = onValueWritten({ ...OPTS, ref: "/orders/{orderId}" }, async (event) => {
  const orderId = event.params.orderId;
  if (!L.orderIdHoldable(orderId)) return;
  const b = event.data.before.val();
  const a = event.data.after.val();
  if (L.holdFingerprint(b) === L.holdFingerprint(a)) return;
  await run(orderId, `${(b && b.status) || "∅"}→${(a && a.status) || "∅"}`, { rethrow: true });
});

// Every 15 minutes: every standing hold is checked against its order again (a missed trigger, a deleted order, the
// switch turned off). An order whose FIRST pass failed has no index entry; the trigger's retry covers that one.
// Reads only the small index node, then one exact order read per hold.
exports.customerOrderHoldSweep = onSchedule({ schedule: "*/15 * * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", memory: "256MiB", timeoutSeconds: 300 }, async () => {
  const db = admin.database();
  const index = (await val(db, L.INDEX_PATH)) || {};
  for (const orderId of Object.keys(index)) await run(orderId, "sweep");
});

exports._syncOrderHold = syncOrderHold;
exports._applyPlan = applyPlan; // tests and the backfill script

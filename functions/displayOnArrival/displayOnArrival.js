// ─── DISPLAY ON ARRIVAL — stock reaching a hub refills the walls it serves ────
// (Junid, S32, 8 Dec 2026 — asked for explicitly.)
//
// When sneakers ARRIVE at Hub 1, Hub 2 or Hub 3 — a transfer landing there
// (Central→hub or hub→hub: the transfer_in off in_transit) or a supplier receipt
// into the hub (supplierReceipt.cjs) — every shop that hub serves whose wall has
// no display of that shoe standing, and no display request already open for it,
// gets ONE display request: the very order the "Not on the wall" button raises
// (wallWalkOrder, bundled from the app), so it lands on that hub's Display
// Refill card and the picker chooses and sends the size as always.
//
// NOT on sales, counts, corrections, merges, returns, refill/display
// bookkeeping rows, or stock leaving the hub. Sneakers only (productIsFootwear —
// soccer boots included; paper bags and perfumes are never footwear).
// Nothing about the after-sale fifteen-minute display refill, refill policy,
// targets or the refill engine changes.
//
// WHO: storesServedBy(hub) from /network (the app's own hub→shop mapping),
// narrowed by the section wall.
// NEEDS FILLING: no OPEN display row at settings/displayRows/{store}/{pid}
// (a row closed sold/returned/cancelled = depleted; no row = never displayed).
// ALREADY ASKED: an open request named by the request lock
// (settings/displayRows_meta/requestLocks/{store}/{pid}) or by the open-request
// index /display_requests_open/{store}/{pid}/{orderId}, which displayOpenIndex
// keeps from every /orders write — so no trigger ever reads /orders whole.
// IDEMPOTENT: the same request lock the button takes (2-minute fence), plus
// /display_requests_auto/{movementId}_{store} written with the order — a burst
// of arrivals for one shoe raises one request; a retried event raises none.
//
// DEPLOY BY NAME (functions are shared with marathon-pos-app):
//   firebase deploy --only functions:displayRequestOnArrival,functions:displayOpenIndex
"use strict";

const { onValueCreated, onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const S = require("./shared.generated.cjs");
const { isSupplierReceipt } = require("../specialRevert/supplierReceipt.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");
const { locationOf, resolveLocationId, storesServedBy, wallAllows } = require("../lib/network-registry.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const OPEN_INDEX_ROOT = "display_requests_open";
const AUTO_LOG_ROOT = "display_requests_auto";
const SAFE = /^[^.#$/[\]\s]+$/;
const ARRIVAL_TYPES = new Set(["transfer_in", "transfer_out", "received"]);

/**
 * The hub this movement put sneakers INTO, or null. Every arrival shape the
 * app writes (Fable review — most sends do NOT go through in_transit):
 *   transfer_in  from in_transit → hub         (stock-hold lanes)
 *   transfer_out from a real location → hub    (direct sends: hub refill,
 *                Transfer, Network Transfer, Move Excess, Initial Distribution)
 *   received     reason "{hub}_refill_uncounted" → hub  (uncounted refill send)
 *   received     supplier receipt into the hub (supplierReceipt.cjs)
 * A transfer_out INTO in_transit, or OUT of the hub, is not an arrival.
 */
function arrivalHub(m, registry) {
  if (!m || !m.productId || !(Number(m.qty) > 0) || typeof m.to !== "string") return null;
  const loc = locationOf(registry, m.to);
  if (!loc || loc.type !== "hub") return null;
  const hub = resolveLocationId(registry, m.to);
  const lof = (id) => locationOf(registry, id);
  if (m.type === "transfer_in") return m.from === "in_transit" ? hub : null;
  if (m.type === "transfer_out") {
    const from = m.from ? resolveLocationId(registry, m.from) : null;
    return from && from !== hub && lof(m.from) ? hub : null;
  }
  if (m.type === "received") {
    if (!m.from && m.reason === `${hub}_refill_uncounted`) return hub;
    if (isSupplierReceipt(m, lof)) return hub;
  }
  return null;
}

/** SA calendar-day key, exactly as the app's saTodayKey (month is 0-based there). */
function saDayKey(nowMs) {
  const d = new Date(nowMs + 2 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
}

async function drawOrderNumber(db, registry, store, nowMs) {
  const prefix = S.orderPrefixFor(registry, store);
  const path = S.orderCounterPath(registry, store);
  const day = saDayKey(nowMs);
  // The counter wraps 999 → 1 within a day. Never take a number that already
  // names an order created TODAY (Fable review): draw again, a few times, then
  // give up rather than overwrite a live customer order.
  for (let i = 0; i < 5; i++) {
    const tx = await db.ref(path).transaction((cur) => S.nextCounterValue(cur, day));
    const n = (tx.snapshot.val() && tx.snapshot.val().counter) || 1;
    const id = S.formatOrderKey(prefix, n);
    const existing = await val(db, `orders/${id}/createdAt`);
    const exMs = Date.parse(existing || "");
    if (!Number.isFinite(exMs) || saDayKey(exMs) !== day) return id;
  }
  throw new Error(`no free order number for ${store} today`);
}

const val = async (db, path) => (await db.ref(path).once("value")).val();

/** Is there a display STANDING on this shop's wall for the product? */
async function displayStanding(db, store, pid) {
  const rows = await val(db, `${S.DISPLAY_ROWS_ROOT}/${store}/${pid}`);
  return Object.values(rows || {}).some((r) => S.rowIsOpen(r));
}

/** Is a display request for this product+shop already open? */
async function requestOpen(db, store, pid, nowMs, { ignoreLock = false } = {}) {
  const ids = new Set(Object.keys((await val(db, `${OPEN_INDEX_ROOT}/${store}/${pid}`)) || {}));
  const lock = ignoreLock ? null : await val(db, S.requestLockPath(store, pid));
  if (lock && S.lockHeld(lock, nowMs)) return { open: true, why: "lock_held" };
  if (lock && lock.orderId) ids.add(String(lock.orderId));
  for (const id of ids) {
    if (!SAFE.test(id)) continue;
    const o = await val(db, `orders/${id}`);
    if (o && o.productId === pid && S.requestStoreFor(o) === store && S.isOpenDisplayRequest(o)) return { open: true, why: "request_open", orderId: id };
  }
  return { open: false };
}

async function handleArrival(db, movementId, m, { nowMs = Date.now(), registry = null } = {}) {
  if (!m || !ARRIVAL_TYPES.has(m.type)) return { skip: "not_arrival" };
  const reg = registry || await loadNetwork(db);
  const hub = arrivalHub(m, reg);
  if (!hub) return { skip: "not_hub_arrival" };
  // Only a hub the app sends sneakers from (the button's own hub list).
  if (!S.gatedSneakerHubs(reg).includes(hub)) return { skip: "hub_not_gated" };
  const pid = m.productId;
  if (!SAFE.test(pid) || !SAFE.test(String(movementId))) return { skip: "unsafe_id" };
  const product = await val(db, `products/${pid}`);
  if (!product || !S.productIsFootwear(product)) return { skip: "not_sneakers" };
  if (product.deactivated) return { skip: "deactivated" };

  const out = [];
  for (const store of storesServedBy(reg, hub)) {
    if (!wallAllows(reg, store, hub) || !SAFE.test(store)) { out.push({ store, skip: "wall" }); continue; }
    const logKey = `${AUTO_LOG_ROOT}/${movementId}_${store}`;
    if (await val(db, logKey)) { out.push({ store, skip: "already_raised_for_this_movement" }); continue; }
    if (await displayStanding(db, store, pid)) { out.push({ store, skip: "display_standing" }); continue; }
    const open = await requestOpen(db, store, pid, nowMs);
    if (open.open) { out.push({ store, skip: open.why, orderId: open.orderId }); continue; }

    // THE BUTTON'S FENCE: claim the request lock; a held claim means someone
    // (a tap, or another arrival) is raising it right now.
    const lockPath = S.requestLockPath(store, pid);
    const claimAt = nowMs;
    const claim = await db.ref(lockPath).transaction((cur) => (S.lockHeld(cur, claimAt) ? undefined : { claimAt, by: "auto-arrival", orderId: null, orderCreatedAt: null }));
    if (!claim.committed) { out.push({ store, skip: "lock_held" }); continue; }
    // Re-check under our claim (Fable review): an assistant's display-partner
    // order takes no lock and reaches the index a moment after it is written.
    const again = await requestOpen(db, store, pid, nowMs, { ignoreLock: true });
    if (again.open) {
      await db.ref(lockPath).transaction((cur) => (cur && cur.claimAt === claimAt && cur.by === "auto-arrival" && !cur.orderId ? null : undefined)).catch(() => {});
      out.push({ store, skip: again.why, orderId: again.orderId }); continue;
    }

    const nowIso = new Date(nowMs).toISOString();
    let orderId;
    try {
      orderId = await drawOrderNumber(db, reg, store, nowMs);
      const order = S.wallWalkOrder({ orderId, store, hub, product: { ...product, id: pid }, nowIso, by: null });
      order.raisedByEmail = null;
      order.raisedVia = "arrival";
      order.autoRaisedFromMovement = movementId;
      await db.ref().update({
        [`orders/${orderId}`]: order,
        [`${lockPath}/orderId`]: orderId,
        [`${lockPath}/orderCreatedAt`]: nowIso,
        [`${OPEN_INDEX_ROOT}/${store}/${pid}/${orderId}`]: true,
        [logKey]: { movementId, movementType: m.type, from: m.from || null, hub, store, productId: pid, productName: product.name || "",
                    size: m.size || null, qty: Number(m.qty) || null, orderId, at: nowIso, atMs: nowMs },
      });
    } catch (e) {
      await db.ref(lockPath).transaction((cur) => (cur && cur.claimAt === claimAt && cur.by === "auto-arrival" && !cur.orderId ? null : undefined)).catch(() => {});
      throw e;
    }
    out.push({ store, raised: true, orderId, hub });
  }
  return { hub, pid, out };
}

/** Keep /display_requests_open in step with /orders: one keyed write per change. */
function openIndexUpdates(orderId, before, after) {
  const key = (o) => (o && S.isOpenDisplayRequest(o) && o.productId && S.requestStoreFor(o)
    && SAFE.test(o.productId) && SAFE.test(S.requestStoreFor(o)) ? `${OPEN_INDEX_ROOT}/${S.requestStoreFor(o)}/${o.productId}/${orderId}` : null);
  const b = key(before), a = key(after);
  if (b === a) return null;
  const u = {};
  if (b) u[b] = null;
  if (a) u[a] = true;
  return u;
}

const displayRequestOnArrival = onValueCreated(
  // ONE AT A TIME (Fable review): a big delivery is hundreds of arrivals; in
  // series they share the order counter politely with the tills and the lock
  // + index checks see each other's writes.
  { ref: "/stock_movements/{mvId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retry: false, maxInstances: 1, concurrency: 1 },
  async (event) => {
    const m = event.data.val();
    if (!m || !ARRIVAL_TYPES.has(m.type)) return; // no read for the rest
    try {
      const r = await handleArrival(admin.database(), event.params.mvId, m);
      for (const o of (r && r.out) || []) if (o.raised) console.log(`displayRequestOnArrival: #${o.orderId} ${r.pid} → ${o.store} from ${o.hub}`);
    } catch (e) {
      console.error(`displayRequestOnArrival ${event.params.mvId}: ${String(e?.message || e)}`);
    }
  }
);

// The index is written from the order AS IT IS NOW (re-read), not from the
// event's before/after, so out-of-order delivery cannot leave it wrong; a
// failed write throws and is retried. (Fable review.)
async function syncOpenIndex(db, orderId, before, after) {
  const current = await val(db, `orders/${orderId}`);
  const u = {};
  for (const stale of [before, after]) {
    const k = openIndexUpdates(orderId, stale, null);
    if (k) Object.assign(u, k);
  }
  const now = openIndexUpdates(orderId, null, current);
  if (now) Object.assign(u, now);
  if (Object.keys(u).length) await db.ref().update(u);
  return u;
}

const displayOpenIndex = onValueWritten(
  { ref: "/orders/{orderId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: true },
  async (event) => {
    const id = event.params.orderId;
    if (!SAFE.test(id)) return;
    const b = event.data.before.val(), a = event.data.after.val();
    if (!openIndexUpdates(id, b, null) && !openIndexUpdates(id, null, a)) return; // neither side is an open display request: no read
    await syncOpenIndex(admin.database(), id, b, a);
  }
);

module.exports = { displayRequestOnArrival, displayOpenIndex, handleArrival, syncOpenIndex, arrivalHub, openIndexUpdates, saDayKey, OPEN_INDEX_ROOT, AUTO_LOG_ROOT };

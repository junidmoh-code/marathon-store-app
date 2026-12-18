// ─── DISPLAY ON ARRIVAL — stock reaching a hub refills the walls it serves ────
// (Junid, S32, 8 Dec 2026 — asked for explicitly.)
//
// When sneakers ARRIVE at Hub 1, Hub 2 or Hub 3 — a transfer landing there, an
// uncounted refill send, or a supplier receipt into the hub — the hub's
// DIVISION gets ONE display request for that shoe (Junid's correction, 9 Dec
// 2026): Marathon = Marathon PE + Trophy, Concrete = Concrete + Pine, from the
// app's own section mapping. The two shops of a division never carry the same
// shoe, so ONE pair is sent per side. The request names NO shop — the card
// reads "Display refill" — and the pair is registered to a shop when staff
// confirm "On the wall" in the display check.
//
// The request is the "Not on the wall" button's own order (wallWalkOrder,
// bundled from the app) with destShop null and displayDivision set, so it
// lands on the hub's Display Refill card and the picker sends one pair.
//
// NOT on sales, counts, corrections, merges, returns, refill/display
// bookkeeping rows, or stock leaving the hub. Sneakers only (productIsFootwear —
// soccer boots included; paper bags and perfumes are never footwear).
// The after-sale fifteen-minute display refill (it refills a named shop's
// wall), refill policy, targets and the refill engine are untouched.
//
// NEEDS FILLING: no OPEN display row at either shop of the division
// (settings/displayRows/{shop}/{pid}).
// ALREADY ASKED: an open request at the division or at either shop, named by
// the request lock (settings/displayRows_meta/requestLocks/{key}/{pid}) or by
// the open-request index /display_requests_open/{key}/{pid}/{orderId}
// (key = a shop id or "division_{n}"), which displayOpenIndex keeps from every
// /orders write — so no trigger ever reads /orders whole.
// IDEMPOTENT: the division's request lock (2-minute fence), plus
// /display_requests_auto/{movementId}_division_{n} written with the order — a
// burst of arrivals for one shoe raises one request; a retried event none.
//
// DEPLOY BY NAME (functions are shared with marathon-pos-app):
//   firebase deploy --only functions:displayRequestOnArrival,functions:displayOpenIndex
"use strict";

const { onValueCreated, onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const S = require("./shared.generated.cjs");
const { isSupplierReceipt } = require("../specialRevert/supplierReceipt.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");
const { locationOf, resolveLocationId, sectionOf, listLocations } = require("../lib/network-registry.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const OPEN_INDEX_ROOT = "display_requests_open";
const AUTO_LOG_ROOT = "display_requests_auto";
const DIVISION_REQUEST_LABEL = "Display refill";
const SAFE = /^[^.#$/[\]\s]+$/;
const ARRIVAL_TYPES = new Set(["transfer_in", "transfer_out", "received"]);
/** RefillQueue.jsx SOURCE_UNCOUNTED_REASON — the Source tab's uncounted send. */
const SOURCE_UNCOUNTED_REASON = "source_uncounted_send";
/** Numbers tried before giving up. Each try costs one counter step and one keyed read. */
const MAX_NUMBER_TRIES = 150;
/** A failed arrival is retried, but not for ever. */
const MAX_EVENT_AGE_MS = 6 * 3600 * 1000;

/**
 * The hub this movement put sneakers INTO, or null. Every arrival shape the
 * app writes (Fable review — most sends do NOT go through in_transit):
 *   transfer_in  from in_transit → hub         (stock-hold lanes)
 *   transfer_out from a real location → hub    (direct sends: hub refill,
 *                Transfer, Network Transfer, Move Excess, Initial Distribution)
 *   received     reason "{hub}_refill_uncounted" → hub  (uncounted refill send)
 *   received     reason "source_uncounted_send" → hub (the Source tab's send when the
 *                place it was picked from was never counted — S87: this one was
 *                missed, so those arrivals never asked for a display)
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
    if (!m.from && (m.reason === `${hub}_refill_uncounted` || m.reason === SOURCE_UNCOUNTED_REASON)) return hub;
    if (isSupplierReceipt(m, lof)) return hub;
  }
  return null;
}

/**
 * STOCK THAT CROSSES SIDES ASKS FOR A DISPLAY (Junid, 15 Dec 2026 11:52, S78 — this REPLACES the
 * 08:47 rule that stopped Hub 2 <-> Hub 3 moves; that rule was backwards).
 * Two sides: Marathon (Hub 1, Hub 2 / Marathon PE, Trophy) and Concrete (Hub 3 / Pine, Concrete).
 * A move that lands at a hub of the OTHER side, by any route (direct send, Hub 3 pull, designer
 * move, manual transfer received from in_transit), is treated exactly like new stock for the
 * receiving division: ONE request, no shop named, to the hub that received it — unless a display
 * already stands at either shop of that division (displayStanding) or a request is already open
 * there (requestOpen + the division lock). Several sizes landing together make one request.
 * Moves inside one side (Hub 1 <-> Hub 2) and new stock from Central behave exactly as before.
 *
 * originOf: where the stock CAME FROM. A direct send names it in `from`; a receipt out of
 * in_transit names it in `transitFrom` only when the writer kept it (the app's ledger write drops
 * it), so /transfers/{link.transferId}/from is the fallback (one keyed read). Used by the catch-up
 * script and the tests to say whether a move crossed sides.
 */
async function originOf(db, m) {
  if (m.from !== "in_transit") return m.from;
  if (m.transitFrom) return m.transitFrom;
  const tid = m.link && m.link.transferId;
  if (typeof tid !== "string" || !SAFE.test(tid)) return null;
  return val(db, `transfers/${tid}/from`);
}
/** Did this arrival at `hub` cross from the other side? (false when the origin is unknown) */
async function crossesSides(db, m, hub, registry) {
  const raw = m && await originOf(db, m);
  if (!raw || typeof raw !== "string") return false;
  const from = locationOf(registry, raw);
  if (!from) return false;
  const a = sectionOf(registry, resolveLocationId(registry, raw));
  const b = sectionOf(registry, hub);
  return a !== null && a !== undefined && b !== null && b !== undefined && a !== b;
}

/** Someone holds the lock but has no order yet: they may still fail, so come back
 *  (the trigger retries) until there is an order or the two-minute lock expires. */
function retryIfPending(r) {
  if (r && r.skip === "lock_held" && r.pending) throw new Error(`${r.pid}: another request is being written; will look again`);
  return r;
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
  // Nor one that still holds an OPEN display request from an earlier day (S87):
  // numbers restart at 1 every morning, and taking it would wipe that request.
  for (let i = 0; i < MAX_NUMBER_TRIES; i++) {
    const tx = await db.ref(path).transaction((cur) => S.nextCounterValue(cur, day));
    const n = (tx.snapshot.val() && tx.snapshot.val().counter) || 1;
    const id = S.formatOrderKey(prefix, n);
    const existing = await val(db, `orders/${id}`);
    if (S.isOpenDisplayRequest(existing)) continue;
    const exMs = Date.parse((existing && existing.createdAt) || "");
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

/** Is a display request for this product at this shop (or division key) already open? */
async function requestOpen(db, store, pid, nowMs, { ignoreLock = false } = {}) {
  const ids = new Set(Object.keys((await val(db, `${OPEN_INDEX_ROOT}/${store}/${pid}`)) || {}));
  const lock = ignoreLock ? null : await val(db, S.requestLockPath(store, pid));
  if (lock && S.lockHeld(lock, nowMs)) return { open: true, why: "lock_held", pending: !lock.orderId };
  if (lock && lock.orderId) ids.add(String(lock.orderId));
  for (const id of ids) {
    if (!SAFE.test(id)) continue;
    const o = await val(db, `orders/${id}`);
    const where = S.requestStoreFor(o) || (o && o.displayDivision != null ? divisionKey(o.displayDivision) : null);
    if (o && o.productId === pid && where === store && S.isOpenDisplayRequest(o)) return { open: true, why: "request_open", orderId: id };
  }
  return { open: false };
}

/** The index/lock key of a division: "division_2" (Marathon), "division_1" (Concrete). */
const divisionKey = (n) => `division_${n}`;

/** The shops of a division — the app's own section mapping, never a literal list. */
function divisionShops(reg, n) {
  return listLocations(reg, { type: "store", section: n }).map((l) => l.id).filter((id) => SAFE.test(id));
}

/**
 * ONE request per product per DIVISION (Junid, 9 Dec 2026). The two shops of a
 * division never carry the same shoe — Junid's team decides which shop gets
 * it — so new stock asks for ONE display pair per side, names NO shop, and the
 * card calls it "Display refill". The pair is registered to a shop later, when
 * staff confirm "On the wall" in the display check.
 * Skipped when a display already stands at either shop of the division, or an
 * open request for the product exists at the division or at either shop.
 */
async function handleArrival(db, movementId, m, { nowMs = Date.now(), registry = null } = {}) {
  if (!m || !ARRIVAL_TYPES.has(m.type)) return { skip: "not_arrival" };
  const reg = registry || await loadNetwork(db);
  const hub = arrivalHub(m, reg);
  if (!hub) return { skip: "not_hub_arrival" };
  // Only a hub the app sends sneakers from (the button's own hub list).
  if (!S.gatedSneakerHubs(reg).includes(hub)) return { skip: "hub_not_gated" };
  const pid = m.productId;
  if (!SAFE.test(pid) || !SAFE.test(String(movementId))) return { skip: "unsafe_id" };
  const division = sectionOf(reg, hub);
  if (division === null || division === undefined) return { skip: "hub_has_no_division" };
  const product = await val(db, `products/${pid}`);
  if (!product || !S.productIsFootwear(product)) return { skip: "not_sneakers" };
  if (product.deactivated) return { skip: "deactivated" };

  return raiseForDivision(db, { reg, hub, division, pid, product, movementId, nowMs,
    logKey: `${AUTO_LOG_ROOT}/${movementId}_${divisionKey(division)}`,
    log: { movementId, movementType: m.type, from: m.from || null, size: m.size || null, qty: Number(m.qty) || null } });
}

/**
 * The raise itself, behind every guard: one request for the division unless a
 * display stands at either shop or a request is already open. Shared by the
 * arrival rule, the re-raise of a wiped request, and the catch-up script.
 * `logKey` makes it idempotent: written in the same update as the order.
 */
async function raiseForDivision(db, { reg, hub, division, pid, product, movementId = null, nowMs, logKey, log = {}, patch = {} }) {
  const dkey = divisionKey(division);
  const shops = divisionShops(reg, division);
  const done = (skip, extra = {}) => ({ hub, pid, division, skip, ...extra });
  if (await val(db, logKey)) return done("already_raised_for_this_movement");
  for (const shop of shops) if (await displayStanding(db, shop, pid)) return done("display_standing", { shop });
  for (const key of [dkey, ...shops]) {
    const open = await requestOpen(db, key, pid, nowMs);
    if (open.open) return done(open.why, { orderId: open.orderId, at: key, pending: open.pending === true });
  }

  // THE FENCE: the request lock, keyed by the division.
  const lockPath = S.requestLockPath(dkey, pid);
  const claimAt = nowMs;
  const release = () => db.ref(lockPath).transaction((cur) => (cur && cur.claimAt === claimAt && cur.by === "auto-arrival" && !cur.orderId ? null : undefined)).catch(() => {});
  const claim = await db.ref(lockPath).transaction((cur) => (S.lockHeld(cur, claimAt) ? undefined : { claimAt, by: "auto-arrival", orderId: null, orderCreatedAt: null }));
  if (!claim.committed) return done("lock_held", { pending: !(claim.snapshot.val() || {}).orderId });
  // Re-check under our claim: an assistant's display-partner order takes no
  // lock and reaches the index a moment after it is written.
  const nowIso = new Date(nowMs).toISOString();
  let orderId;
  try {
    for (const key of [dkey, ...shops]) {
      const again = await requestOpen(db, key, pid, nowMs, { ignoreLock: true });
      if (again.open) { await release(); return done(again.why, { orderId: again.orderId, at: key }); }
    }
    // No shop → the shared number sequence (a shop's own prefix would name it).
    orderId = await drawOrderNumber(db, reg, null, nowMs);
    const order = { ...divisionOrder({ orderId, division, hub, product: { ...product, id: pid }, nowIso, movementId }), ...patch };
    await db.ref().update({
      [`orders/${orderId}`]: order,
      [`${lockPath}/orderId`]: orderId,
      [`${lockPath}/orderCreatedAt`]: nowIso,
      [`${OPEN_INDEX_ROOT}/${dkey}/${pid}/${orderId}`]: true,
      [logKey]: { ...log, hub, division, store: null, productId: pid, productName: product.name || "",
                  orderId, at: nowIso, atMs: nowMs },
    });
  } catch (e) {
    await release();
    throw e;
  }
  return { hub, pid, division, raised: true, orderId };
}

/**
 * The button's own wall-walk order (wallWalkOrder) with the shop taken OFF:
 * destShop null, a division instead, labelled "Display refill". Send on the
 * Display Refill card resolves it exactly as before; with no shop, no display
 * row is opened — the hub keeps the pair booked and the shop registers it at
 * "On the wall".
 */
function divisionOrder({ orderId, division, hub, product, nowIso, movementId }) {
  const order = S.wallWalkOrder({ orderId, store: null, hub, product, nowIso, by: null });
  return {
    ...order,
    customerName: DIVISION_REQUEST_LABEL,
    destShop: null,
    placedStore: null,
    displayDivision: division,
    raisedByEmail: null,
    raisedVia: "arrival",
    autoRaisedFromMovement: movementId,
  };
}

/**
 * A DISPLAY REQUEST WIPED BY A REUSED ORDER NUMBER COMES BACK (S87, Junid 16 Dec 2026).
 * Order numbers restart at 1 every morning, and a new order is written straight over
 * whatever held its number. A division request the hub had not sent by closing time was
 * therefore erased the next day by an unrelated customer order, and nothing asked again:
 * the arrival that raised it had long passed. This sees the overwrite itself (an open
 * division request replaced by an order with another createdAt) and raises the same
 * request again under a free number, keeping the time it was first asked.
 * A request that was sent, marked out of stock or cancelled is not open, so it never
 * returns; a deleted order is a deliberate act and is left alone.
 */
function wipedDivisionRequest(before, after) {
  return !!before && !!after && S.isOpenDisplayRequest(before)
    && !S.requestStoreFor(before) && before.displayDivision !== null && before.displayDivision !== undefined
    && !!before.productId && SAFE.test(before.productId)
    && !!before.createdAt && !!after.createdAt && after.createdAt !== before.createdAt;
}

async function reraiseWiped(db, orderId, before, after, { nowMs = Date.now(), registry = null } = {}) {
  if (!wipedDivisionRequest(before, after)) return { skip: "not_wiped" };
  const reg = registry || await loadNetwork(db);
  const hub = before.displayRefillHub;
  const division = before.displayDivision;
  const pid = before.productId;
  if (!hub || !S.gatedSneakerHubs(reg).includes(hub)) return { skip: "no_hub" };
  const product = await val(db, `products/${pid}`);
  if (!product || !S.productIsFootwear(product)) return { skip: "not_sneakers" };
  if (product.deactivated) return { skip: "deactivated" };
  const movementId = before.autoRaisedFromMovement || null;
  return raiseForDivision(db, { reg, hub, division, pid, product, movementId, nowMs,
    logKey: `${AUTO_LOG_ROOT}/wiped_${orderId}_${Date.parse(before.createdAt)}_${divisionKey(division)}`,
    log: { movementId, reraisedFrom: orderId, reraisedFromCreatedAt: before.createdAt },
    patch: { displayRefillScheduledAt: before.displayRefillScheduledAt || before.createdAt,
      raisedVia: before.raisedVia || "arrival", raisedByEmail: before.raisedByEmail || null,
      reraisedFrom: orderId, reraisedFromCreatedAt: before.createdAt } });
}

/**
 * HUBS WHERE A SOLD (OR OVERWRITTEN SHOP) DISPLAY ASKS FOR ITS REPLACEMENT (S111, owner's order).
 * Hub 3 / the Concrete division only. Hub 1 and Hub 2 behave exactly as before.
 * EXTENDING THIS LIST IS JUNID'S DECISION, not a code-review nicety.
 */
const REPLACE_ON_SOLD_HUBS = ["hub3"];

/** Units at a hub for one product, summed over its size cells (a cell is a number or {qty}). */
async function hubUnits(db, hub, pid) {
  const cells = (await val(db, `stock/${hub}/${pid}`)) || {};
  return Object.values(cells).reduce((n, c) => n + Math.max(0, Number(c && typeof c === "object" ? c.qty : c) || 0), 0);
}

/**
 * A SHOP-NAMED OPEN DISPLAY REQUEST WIPED BY A REUSED ORDER NUMBER (S111). The twin of
 * wipedDivisionRequest for a request that names a shop (e.g. a customer's display-partner
 * order for Concrete): it was overwritten and nothing asked again. Same test, but WITH a shop.
 */
function wipedShopRequest(before, after) {
  return !!before && !!after && S.isOpenDisplayRequest(before)
    && !!S.requestStoreFor(before)
    && !!before.productId && SAFE.test(before.productId)
    && !!before.createdAt && !!after.createdAt && after.createdAt !== before.createdAt;
}

/** Raises a DIVISION request (no customer data copied) for a wiped shop request. Hub 3 only. */
async function reraiseWipedShop(db, orderId, before, after, { nowMs = Date.now(), registry = null } = {}) {
  if (!wipedShopRequest(before, after)) return { skip: "not_wiped" };
  const shop = S.requestStoreFor(before);
  const hub = before.displayRefillHub || before.hub || before.placedAtHub;
  if (!hub || !REPLACE_ON_SOLD_HUBS.includes(hub)) return { skip: "hub_not_in_scope" };   // before any read
  const reg = registry || await loadNetwork(db);
  if (!S.gatedSneakerHubs(reg).includes(hub)) return { skip: "hub_not_in_scope" };
  const division = sectionOf(reg, hub);
  if (division === null || division === undefined) return { skip: "hub_has_no_division" };
  if (!divisionShops(reg, division).includes(shop)) return { skip: "shop_not_in_division" };
  const pid = before.productId;
  const product = await val(db, `products/${pid}`);
  if (!product || !S.productIsFootwear(product)) return { skip: "not_sneakers" };
  if (product.deactivated) return { skip: "deactivated" };
  if (!(await hubUnits(db, hub, pid) > 0)) return { skip: "nothing_at_hub" };
  return raiseForDivision(db, { reg, hub, division, pid, product, movementId: null, nowMs,
    logKey: `${AUTO_LOG_ROOT}/wipedshop_${orderId}_${Date.parse(before.createdAt)}_${divisionKey(division)}`,
    log: { reraisedFrom: orderId, reraisedFromCreatedAt: before.createdAt, wipedShop: shop },
    patch: { raisedVia: "wiped_shop_request", reraisedFrom: orderId, reraisedFromCreatedAt: before.createdAt } });
}

/** Keep /display_requests_open in step with /orders: one keyed write per change. */
function openIndexUpdates(orderId, before, after) {
  const at = (o) => S.requestStoreFor(o) || (o.displayDivision !== null && o.displayDivision !== undefined ? divisionKey(o.displayDivision) : null);
  const key = (o) => (o && S.isOpenDisplayRequest(o) && o.productId && at(o)
    && SAFE.test(o.productId) && SAFE.test(at(o)) ? `${at(o)}/${o.productId}/${orderId}` : null);
  const b = key(before), a = key(after);
  if (b === a) return null;
  const u = {};
  if (b) {
    u[`${OPEN_INDEX_ROOT}/${b}`] = null;
    u[`${S.OPEN_REQUEST_MIRROR_ROOT}/${b}`] = null;
  }
  if (a) {
    u[`${OPEN_INDEX_ROOT}/${a}`] = true;
    u[`${S.OPEN_REQUEST_MIRROR_ROOT}/${a}`] = mirrorEntry(after);
  }
  return u;
}

/** What a shop screen needs to know about an open request (S68): the app reads
 *  this copy because it may not read /display_requests_open or the order. */
function mirrorEntry(o) {
  return { open: true, at: o.createdAt || null, due: o.displayRefillScheduledAt || null, hub: o.displayRefillHub || null };
}

const displayRequestOnArrival = onValueCreated(
  // ONE AT A TIME (Fable review): a big delivery is hundreds of arrivals; in
  // series they share the order counter politely with the tills and the lock
  // + index checks see each other's writes.
  // RETRIED (S87): with one instance a big delivery can be turned away as busy,
  // and a failed arrival was only logged. Either way its request was lost. The
  // raise is idempotent (logKey + the division's lock), so a retry is safe.
  { ref: "/stock_movements/{mvId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retry: true, maxInstances: 1, concurrency: 1 },
  async (event) => {
    const m = event.data.val();
    if (!m || !ARRIVAL_TYPES.has(m.type)) return; // no read for the rest
    const age = Date.now() - Date.parse(event.time || "");
    if (age > MAX_EVENT_AGE_MS) { console.error(`displayRequestOnArrival ${event.params.mvId}: gave up after ${Math.round(age / 60000)} min`); return; }
    try {
      const r = retryIfPending(await handleArrival(admin.database(), event.params.mvId, m));
      if (r && r.raised) console.log(`displayRequestOnArrival: #${r.orderId} ${r.pid} → division ${r.division} from ${r.hub}`);
      else if (r && r.hub) console.log(`displayRequestOnArrival: ${r.pid} at ${r.hub} raised nothing: ${r.skip}${r.shop ? ` (${r.shop})` : ""}${r.orderId ? ` (#${r.orderId})` : ""}`);
    } catch (e) {
      console.error(`displayRequestOnArrival ${event.params.mvId}: ${String(e?.message || e)}`);
      throw e;   // retried
    }
  }
);

// The index is written from the order AS IT IS NOW (re-read), not from the
// event's before/after, so out-of-order delivery cannot leave it wrong; a
// failed write throws and is retried. (Fable review.)
async function syncOpenIndex(db, orderId, before, after) {
  let current = await val(db, `orders/${orderId}`);
  const stales = [before, after];
  let u = {};
  // Two events for one order can run at once, and the one holding the older
  // read can write last — which would leave a closed request in the mirror and
  // its shoe off the shops' lists. So read again after writing, and redo it if
  // the order moved. (S68, Opus review.)
  for (let attempt = 0; attempt < 3; attempt++) {
    u = {};
    for (const stale of stales) {
      const k = openIndexUpdates(orderId, stale, null);
      if (k) Object.assign(u, k);
    }
    const now = openIndexUpdates(orderId, null, current);
    if (now) Object.assign(u, now);
    if (!Object.keys(u).length) return u;
    await db.ref().update(u);
    const again = await val(db, `orders/${orderId}`);
    if (JSON.stringify(openIndexUpdates(orderId, null, again)) === JSON.stringify(now)) return u;
    stales.push(current);
    current = again;
  }
  throw new Error(`open index for order ${orderId} kept changing`);   // retried by the trigger
}

const displayOpenIndex = onValueWritten(
  { ref: "/orders/{orderId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: true },
  async (event) => {
    const id = event.params.orderId;
    if (!SAFE.test(id)) return;
    const b = event.data.before.val(), a = event.data.after.val();
    if (!openIndexUpdates(id, b, null) && !openIndexUpdates(id, null, a)) return; // neither side is an open display request: no read
    await syncOpenIndex(admin.database(), id, b, a);
    if (wipedDivisionRequest(b, a)) {
      const r = retryIfPending(await reraiseWiped(admin.database(), id, b, a));   // a throw is retried by the trigger
      console.log(`displayOpenIndex: #${id} ${b.productId} was overwritten by a new order: ${r.raised ? `asked again as #${r.orderId}` : `not asked again, ${r.skip}`}`);
    } else if (wipedShopRequest(b, a)) {
      const r = retryIfPending(await reraiseWipedShop(admin.database(), id, b, a));
      console.log(`displayOpenIndex: #${id} ${b.productId} (shop request for ${S.requestStoreFor(b)}) was overwritten by a new order: ${r.raised ? `asked again as #${r.orderId}` : `not asked again, ${r.skip}`}`);
    }
  }
);

module.exports = { requestOpen, divisionKey, divisionShops, divisionOrder, DIVISION_REQUEST_LABEL, displayRequestOnArrival, displayOpenIndex, handleArrival, raiseForDivision, reraiseWiped, reraiseWipedShop, wipedShopRequest, hubUnits, REPLACE_ON_SOLD_HUBS, retryIfPending, wipedDivisionRequest, syncOpenIndex, arrivalHub, originOf, crossesSides, openIndexUpdates, saDayKey, OPEN_INDEX_ROOT, AUTO_LOG_ROOT };

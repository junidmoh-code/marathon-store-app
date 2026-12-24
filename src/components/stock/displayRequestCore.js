// ─── "NOT ON THE WALL" → A DISPLAY REFILL TASK — the pure half ──────────────
//
// (Owner, 2026-09-24.) "Not on the wall raises a display request. The request
// goes to the Warehouse Queue at whichever hub holds that shoe, onto the Display
// Refill card. The picker taps Send, is asked what size they are sending,
// confirms, and the system registers that size as the display."
//
// ── WHAT WAS BROKEN ──────────────────────────────────────────────────────────
// The first version (2026-09-08) minted an ordinary CUSTOMER order with status
// `incoming` and no refill schedule. The Display Refill card only lists orders
// whose `displayRefillScheduledAt` is set, and the only thing that sets it is a
// warehouse person marking the order READY in the ORDER queue. So a wall-walk
// request landed in the customer queue as "Display wall — Trophy", and:
//   • order #093 (Trophy, 24 Sep 09:33) sat `incoming` and never reached the
//     Display Refill card;
//   • order #071 (PE) was marked Ready by hand, which made the picker choose a
//     size TWICE (a customer `sentSize` of 6, then again at Send), held a
//     20-minute ready-promise against Hub 1's size-6 cell, and put a "ready"
//     display wall on the customer pickup board;
//   • the screen never showed the row as requested, so a second tap met a red
//     "already on its way" error, which reads as the button not working.
//
// ── WHAT IT IS NOW ───────────────────────────────────────────────────────────
// The request is born in EXACTLY the state the fifteen-minute path leaves a
// display-partner order in after it is marked Ready — `requestDisplayPartner`,
// `displayRefillScheduledAt`, `displayRefillHub` and the four resolution fields
// null — so the Display Refill card lists it by the rule it already has, and
// Send → size → confirm resolves it through the path it already has. Nothing on
// that path is changed or copied.
//
// It skips the CUSTOMER half, because there is no customer: its status is
// WALL_WALK_STATUS, which no customer surface lists (the order queue's tabs,
// the pickup board and its announcer, the ready-promise map and the new-order
// push all select on `incoming` / `ready` / ... by name). It is still due on the
// card fifteen minutes after it is raised, because that is the rule the card
// applies to every task and this work does not touch it.
//
// PURE — no firebase, no react. displayRequestStore.js is the only writer.

import { availableUnits, promisedKey, gatedSneakerHubs } from "./availabilityCore";
import { shopUniverse } from "../../utils/stores";
import { wallAllows } from "../../utils/networkRegistry";
import { net } from "./sectionRouting";
import { isOpenDisplayRequest, requestKeyFor, requestClashKeys } from "./displayRowCore";
import { labelFor } from "./locations";

/** The status a wall-walk display request carries. Not a customer status. */
export const WALL_WALK_STATUS = "display_request";

/** Where the double-tap fence lives. Under /settings because that subtree is
 *  writable by every signed-in staff account under the live rules — no rules
 *  change is needed (verified against the live rules 2026-09-24). */
export const REQUEST_LOCK_ROOT = "settings/displayRows_meta/requestLocks";

/** How long a claim fences a second request by itself. After this the order is
 *  in every device's /orders stream and the ordinary guard answers instead. */
export const REQUEST_LOCK_MS = 2 * 60 * 1000;

/** The client-readable copy of /display_requests_open (S68), written only by
 *  the displayOpenIndex function: {shop | division_n}/{productId}/{orderId}.
 *  A shop-bound device's /orders feed holds only its own destShop, so it can
 *  never see a division request (no shop) any other way. Under /settings, so
 *  no rules change. */
export const OPEN_REQUEST_MIRROR_ROOT = "settings/displayRows_meta/openRequests";

/** The orders a screen streams, plus a stand-in for each mirrored open request
 *  it does not hold. An order the screen DOES hold wins over the mirror —
 *  unless the mirror's is a NEWER order under the same number (/orders ids are
 *  reused daily, and a feed can lag). */
export function withIndexedRequests(orders, index) {
  const have = new Map((orders || []).map((o) => [String(o?.id), o?.createdAt || ""]));
  const extra = [];
  for (const [key, byProduct] of Object.entries(index || {})) {
    const m = /^division_(.+)$/.exec(key);
    for (const [productId, ids] of Object.entries(byProduct || {})) {
      for (const [id, v] of Object.entries(ids || {})) {
        if (!v) continue;
        const heldAt = have.get(id);
        if (heldAt !== undefined && !(heldAt && v.at && String(v.at) > String(heldAt))) continue;
        have.set(id, v.at || "");
        extra.push({
          id, productId, requestDisplayPartner: true, status: WALL_WALK_STATUS,
          destShop: m ? null : key, displayDivision: m ? Number(m[1]) : null,
          createdAt: v.at || null, displayRefillScheduledAt: v.due || null,
          displayRefillHub: v.hub || null, fromIndex: true,
        });
      }
    }
  }
  return extra.length ? [...(orders || []), ...extra] : (orders || []);
}

const SAFE = /^[^.#$/[\]\s]+$/;
export const requestLockPath = (store, productId) =>
  SAFE.test(String(store ?? "")) && SAFE.test(String(productId ?? ""))
    ? `${REQUEST_LOCK_ROOT}/${store}/${productId}` : null;

/**
 * Units a hub can actually give out for a product: booked minus ready-promised,
 * per size, clamped at zero — the resolver's own arithmetic (availableUnits).
 * `cells` is the DECODED map useStockCellsState hands over; `promised` is
 * readyPromisedByCell's `{ "pid::sizeKey": n }`.
 */
export function hubUnitsFor({ cells, promised, productId }) {
  let n = 0;
  for (const [size, cell] of Object.entries(cells?.[productId] || {})) {
    if (!cell) continue;                                   // RTDB array holes
    const qty = typeof cell === "object" ? cell.qty : cell;
    n += availableUnits(qty, promised?.[promisedKey(productId, size)]);
  }
  return n;
}

/**
 * WHICH HUB SENDS THE DISPLAY.
 *
 * The product's own hub (its `hubs` tag — the hub the shop's orders for it are
 * routed to) when that hub can give a pair out; otherwise the other gated hub
 * that can. Neither → `{ hub: null }` and nothing is raised: a request no hub
 * can fill is a task the picker can only answer "Stock Depleted".
 *
 * A hub whose cells have not ANSWERED is not judged empty and is not chosen —
 * silence is not zero (the resolver's rule). If the tagged hub is unread the
 * answer is `{ hub: null, unread: true }`, which the caller reports as "still
 * loading", never as "none in any warehouse".
 *
 * THE SECTION WALL. `store` is the shop the display is for: the pair may only
 * come from a hub on THAT shop's side of the wall, so the candidates are the
 * gated hubs the wall allows from it (Hub 1 and Hub 2 for Marathon PE and
 * Trophy, Hub 3 for Pine and Concrete). A shoe held only across the wall is
 * "none in any warehouse" for this shop; it goes back to Central first.
 * Without `store` (an older caller) the list is not narrowed.
 */
export function pickDisplaySourceHub({ product, hubData, hubs: hubsIn, store = null, network }) {
  const gated = hubsIn || gatedSneakerHubs(network);
  const hubs = store ? gated.filter((h) => wallAllows(net(network), store, h)) : gated;
  const productId = product?.id;
  if (!productId) return { hub: null };
  const tag = (Array.isArray(product.hubs) && product.hubs[0]) || product.hub || null;
  const order = hubs.includes(tag) ? [tag, ...hubs.filter((h) => h !== tag)] : [...hubs];
  let unread = false;
  for (const hub of order) {
    const d = hubData?.[hub];
    // The product's own hub unread means we cannot know whether it should be
    // the one — so no answer yet, rather than a fall-through to the other hub.
    // (CodeRabbit.)
    if (!d?.ready && hub === tag) return { hub: null, unread: true };
    if (!d?.ready) { unread = true; continue; }
    const units = hubUnitsFor({ cells: d.cells, promised: d.promised, productId });
    if (units > 0) return { hub, units, tagged: hub === tag };
  }
  return unread ? { hub: null, unread: true } : { hub: null };
}

/**
 * IS THE DOUBLE-TAP FENCE HELD? `lock` is `{ claimAt, by, orderId }`.
 * Held only while the claim is younger than REQUEST_LOCK_MS; an older claim is
 * history — its order either reached the /orders stream (where the ordinary
 * guard sees it) or was never written.
 */
export function lockHeld(lock, nowMs) {
  const at = Number(lock?.claimAt);
  // Held within the window on EITHER side of now: two devices' server-anchored
  // clocks still differ by a little, and a claim that looks a second in the
  // future to this device is a live claim, not a stale one. (CodeRabbit.)
  return Number.isFinite(at) && Math.abs(nowMs - at) < REQUEST_LOCK_MS;
}

/**
 * The one order a wall-walk request is. The display-refill fields are exactly
 * the ones App.jsx's READY patch writes on the fifteen-minute path; everything
 * else is what the 2026-09-08 wall-walk order already carried.
 *
 * NO SIZE: the picker chooses it at Send (the absolute rule).
 */
export function wallWalkOrder({ orderId, store, hub, product, nowIso, by }) {
  return {
    id: orderId,
    productId: product.id,
    productName: product.name || "",
    productPhoto: product.photo ?? null,
    productPhotoUrl: product.photoUrl ?? null,
    productCategory: product.category || "",
    productType: product.productType || "sneaker",
    size: null,
    sentSize: null,
    customerName: `Display wall — ${labelFor(store)}`,
    customerPhone: null,
    customerId: null,
    customerCode: null,
    customerPending: false,
    hub,
    placedAtHub: hub,
    placedStore: shopUniverse(store) || "central",
    destShop: store,
    requestDisplay: false,
    requestDisplayPartner: true,
    displayPairRequest: false,
    displayPairStore: null,
    wallWalk: true,
    raisedBy: by || null,
    raisedAt: nowIso,
    status: WALL_WALK_STATUS,
    readyNotifyPending: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    readyAt: null,
    outOfStockAt: null,
    comingTomorrowAt: null,
    collectedAt: null,
    // ── THE FIFTEEN-MINUTE PATH'S OWN FIELDS (App.jsx, the READY patch) ──
    displayRefillScheduledAt: nowIso,
    displayRefillHub: hub,
    displayRefillStatus: null,
    displayRefilledAt: null,
    displayRefillStockDepletedAt: null,
    displayRefilledBy: null,
  };
}

/**
 * WHERE THIS SHOE STANDS FOR THIS WALL — what the screen prints on the row.
 *
 *   { state: "requested", order, dueAtMs }   an open request (either path)
 *   { state: "sent", order, size, at }       resolved `refilled` in the last day
 *   { state: "depleted", order, at }         resolved "Stock Depleted"
 *   null                                     nothing in flight
 *
 * The newest order wins. Read off the orders the screen already streams.
 */
export function wallRequestState(orders, { store, productId, network = null }, delayMs = 15 * 60 * 1000) {
  const keys = new Set(requestClashKeys({ store }, network));
  let best = null;
  // EVERY open request for this wall, not only the newest. Two can exist: the
  // wall walk and the fifteen-minute path each refuse to open a second one, but
  // only against the /orders their own device has already received, so two
  // taps on two devices within the same few seconds can both land. Newest-wins
  // would then HIDE one while the picker still sees both on the card — and
  // sends two pairs. The screen names them all instead. (Architect review.)
  const openIds = [];
  for (const o of orders || []) {
    if (!o || o.requestDisplayPartner !== true || o.productId !== productId) continue;
    if (!keys.has(requestKeyFor(o))) continue;
    const open = isOpenDisplayRequest(o);
    if (open) openIds.push(String(o.id));
    const t = Date.parse(o.createdAt || "") || 0;
    // An OPEN request outranks any resolved one, however new: while a pair is
    // still owed to this wall the shoe is "requested". (CodeRabbit.)
    if (best && best.state === "requested" && !open) continue;
    if (best && t <= best.t && !(open && best.state !== "requested")) continue;
    if (open) {
      const sched = Date.parse(o.displayRefillScheduledAt || "");
      best = { t, state: "requested", order: o, dueAtMs: Number.isFinite(sched) ? sched + delayMs : null };
    } else if (o.displayRefillStatus === "refilled") {
      best = { t, state: "sent", order: o, size: o.displayRefillSize || null, at: o.displayRefilledAt || null };
    } else if (o.displayRefillStatus === "stockDepleted") {
      best = { t, state: "depleted", order: o, at: o.displayRefillStockDepletedAt || null };
    }
  }
  if (!best) return null;
  const { t: _t, ...rest } = best;
  return { ...rest, openIds: openIds.sort() };
}

/**
 * THE WALL'S REQUESTS IN FLIGHT — the screen's "Requested" list: every open
 * display request for this store, plus the ones resolved in the last day so
 * the operator sees "sent, size 8, 12:03" before the pair reaches the wall.
 * Newest first. One entry per product (wallRequestState's newest-wins rule).
 */
export function wallRequestsFor(orders, store, nowMs, { windowMs = 24 * 60 * 60 * 1000, delayMs, network = null } = {}) {
  const keys = new Set(requestClashKeys({ store }, network));
  const mine = (orders || []).filter((o) => o && o.requestDisplayPartner === true && o.productId
    && keys.has(requestKeyFor(o)));
  const seen = new Set();
  const out = [];
  for (const o of mine) {
    if (seen.has(o.productId)) continue;
    seen.add(o.productId);
    const st = wallRequestState(mine, { store, productId: o.productId, network }, delayMs);
    if (!st) continue;
    if (st.state !== "requested") {
      const at = Date.parse(st.at || "");
      if (!Number.isFinite(at) || nowMs - at > windowMs) continue;
    }
    out.push({ productId: o.productId, ...st });
  }
  const when = (e) => Date.parse(e.at || e.order.createdAt || "") || 0;
  return out.sort((a, b) => when(b) - when(a));
}


/**
 * S129: THE OPEN DISPLAY REQUESTS A REGISTRATION CLOSES. A shoe registered as on the wall is on the
 * wall, so the warehouse must not send a pair for it. Every open request for this shoe at this wall
 * (the shop's own, or its division's) is returned, newest first, as { id, createdAt, destShop }.
 * `orders` is what the screen streams plus the open-request mirror (withIndexedRequests).
 */
export function openRequestsToClose(orders, { division, productId, network = null }) {
  const keys = new Set(requestClashKeys({ division }, network));
  return (orders || [])
    .filter((o) => o && o.id != null && o.productId === productId && o.requestDisplayPartner === true
      && isOpenDisplayRequest(o) && keys.has(requestKeyFor(o))
      // an unsold CUSTOMER partner order (not scheduled, not a wall request) is the customer's, not the wall's:
      // resolving it would stop the replacement request the sale raises
      && !(!o.displayRefillScheduledAt && (o.displayDivision === null || o.displayDivision === undefined) && o.status !== WALL_WALK_STATUS))
    .map((o) => ({ id: String(o.id), createdAt: o.createdAt || null, destShop: o.destShop || null }))
    .sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0));
}

/**
 * The /orders patch that resolves ONE open request because its shoe was registered as on the wall.
 * Same fields the warehouse's Refilled tap writes, so every screen already reads it as resolved
 * (not open, off the refill card, shown as sent). The size is written only where nothing else reacts
 * to it: a division request (no shop) with a size would make displayRegisterOnSend register a second
 * row, so there the row itself carries requestOrderId and the size stays off the order.
 */
export function registerClosePatch(req, { size, now, by = "display_registration", withSize = true }) {
  const base = `orders/${req.id}`;
  const out = {
    [`${base}/displayRefillStatus`]: "refilled",
    [`${base}/displayRefilledAt`]: now,
    [`${base}/displayRefillStockDepletedAt`]: null,
    [`${base}/displayRefilledBy`]: by,
    [`${base}/updatedAt`]: now,
  };
  if (withSize && req.destShop && size) out[`${base}/displayRefillSize`] = String(size);
  // A division request carries NO size from us, and a stale one (left by a warehouse undo) is cleared, so
  // displayRegisterOnSend can never re-register at an old size.
  else if (!req.destShop) out[`${base}/displayRefillSize`] = null;
  return out;
}

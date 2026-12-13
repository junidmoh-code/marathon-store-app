// ─── A STORE CUSTOMER ORDER RESERVES ITS UNIT (S76-WEBSTOCK, Junid 13 Dec 2026) ─
// docs/ONLINE-ORDERS.md "Store customer-order holds". The decision half: PURE, no
// firebase, no clock (test/customer-order-holds.test.cjs). The I/O is
// functions/customerOrderHolds/index.cjs.
//
// A customer order placed in a shop (the store app's checkout, /orders/{id})
// reserves the unit it will be sent from the moment it is placed, the way a
// website order's hold does (/online_reservations). The reserved unit:
//   • is not counted on the website (scripts/shopify/pickableStock.mjs sellableFor),
//   • is not routed to another website order (onlineOrders/poll.mjs availabilityFor),
//   • does not let another store customer order take it (App.jsx placeOrders),
//   • cannot be rung at any till: "Reserved for order #X" (marathon-pos-app
//     src/onlineOrders/walkinGuard.js), with no override.
// Nothing here moves stock or changes a count, a refill, a target or a request:
// the hold is a note beside the stock, like a website hold.
//
// ITS OWN NODE, NOT /online_reservations. The refill engine reads the website
// holds (Hub 3 pulls, the Pine designer). A store order's unit must not change
// what the engine plans, so these rows live apart:
//
//   /customer_order_holds/{pid}/{sizeKey}/{holdKey} =
//       { qty, ref: "#123", locs: { [locationId]: qty }, at, kind: "store_order",
//         orderId, createdAt, status }
//   /customer_order_holds_index/{orderId} = { pid, sizeKey, holdKey }
//
// The row has the website hold's shape (qty, ref, locs), so every reader that
// already sums website holds per location sums these the same way.
//
// WHERE THE UNIT IS, so where it is held:
//   incoming, coming_tomorrow  → the source hub (placedAtHub, else hub)
//   ready (sent)               → footwear stays booked at the hub until the till
//                                sells it (the send writes no transfer), so the hub;
//                                anything else was transferred to the shop on Send,
//                                so destShop — unless the transfer failed, then the hub
//   anything else (collected, out of stock, cancelled, gone) → no hold
// A reject by the source ("Out of stock") ends the hold; if the order is then
// pointed at another hub and set back to incoming, the hold follows it there,
// because the hold is always derived again from the order itself.
//
// NOT HELD (today's behaviour, on purpose): refill rows (R###-n), shadow rows
// (SHDW-…), a website order's hub units (channel "online": already held under
// /online_reservations), display requests and display-partner/display-pair
// orders (the pair comes off a wall, not a shelf), an order with no customer,
// and a source that is not a stock location (hubC).
"use strict";

const HOLDS_PATH = "customer_order_holds";
const INDEX_PATH = "customer_order_holds_index";
const KIND = "store_order";
const HOLD_STATUSES = Object.freeze(["incoming", "coming_tomorrow"]);
const SENT_STATUS = "ready";

const keyOk = (k) => typeof k === "string" && k !== "" && k.length <= 200 && !/[.#$[\]/\s]/.test(k);

// The store app's stockSizeKey (src/utils/sizeKey.js), verbatim rule.
function stockSizeKey(size) {
  if (size == null || size === "" || size === "Free Size") return "_";
  const s = typeof size === "number" ? String(size) : size;
  if (typeof s !== "string") return null;
  return s.replace(/[.#$[\]/\s]/g, "_");
}

// MIRROR of src/utils/footwearLine.js (isFootwearLine) — pinned equal by test.
const FOOTWEAR_CATEGORY_KEYS = Object.freeze(["sneakers", "running-shoes", "boots", "soccer-boots", "slides", "loafers", "kids-shoes"]);
const CLOTHING_LETTER_RE = /^(XS|S|M|L|X+L|[2-9]X+L)$/;
function sizeLooksLikeShoe(size) {
  if (typeof size !== "string" && typeof size !== "number") return false;
  const s = String(size).trim();
  if (!s || s === "_") return false;
  if (CLOTHING_LETTER_RE.test(s.toUpperCase())) return false;
  return /^\d+(\.\d+)?$/.test(s) || /^\d+_\d+$/.test(s);
}
function productIsFootwear(product) {
  if (!product) return false;
  const key = typeof product.categoryKey === "string" ? product.categoryKey.trim() : "";
  if (key) return FOOTWEAR_CATEGORY_KEYS.includes(key);
  return product.category === "Footwear";
}
const isFootwearLine = (product, size) => productIsFootwear(product) && sizeLooksLikeShoe(size);

/**
 * Is this /orders id a store customer order's (not a refill row, not a shadow row)? Refill keys always start with "R"
 * and always carry a "-": R001-1 (shared), RP001-1 (Pine), RC001-1 (Concrete) — src/utils/orderNumbering.js.
 */
function orderIdHoldable(orderId) {
  const id = String(orderId ?? "");
  return keyOk(id) && !/^R[A-Z]{0,3}\d{1,4}-/i.test(id) && !/^R\d/i.test(id) && !/^SHDW-/i.test(id);
}

/** The size the unit physically is: the sent size once sent, else the ordered one (POS sentPhysicalSize). */
function physicalSize(order) {
  return order.sentSize || order.displayRefillSize || order.size;
}

/** The source the order is sent from (recordDispatchTransfer's rule: placedAtHub, else hub). */
function sourceOf(order) {
  return order.placedAtHub || order.hub || null;
}

/**
 * Should this order hold a unit, and where? PURE.
 *   isStockLocation(loc) → bool   (is `loc` a /locations key)
 *   product                       /products/{pid} categoryKey + category, for the footwear question (ready only)
 * → null, or { pid, sizeKey, loc, qty, status, why }
 */
function holdFor(orderId, order, { isStockLocation, product = null }) {
  if (!orderIdHoldable(orderId) || !order || typeof order !== "object") return null;
  if (order.channel === "online" || order.onlineOrderId) return null;
  if (order.requestDisplay === true || order.requestDisplayPartner === true || order.displayPairRequest === true) return null;
  if (!order.customerName && !order.customerPhone && !order.customerId) return null;
  // A shop-refill line (src/utils/orderNumberLookup.js isRefillLine) is a stock move, not a customer's order.
  if (order.customerName === "Shop Refill") return null;
  const pid = order.productId;
  if (!keyOk(pid)) return null;
  const sizeKey = stockSizeKey(physicalSize(order));
  if (!keyOk(sizeKey)) return null;
  const qty = Math.max(1, Math.floor(Number(order.qty)) || 1);
  const status = order.status;
  const source = sourceOf(order);
  let loc = null;
  if (HOLD_STATUSES.includes(status)) loc = source;
  else if (status === SENT_STATUS) {
    loc = isFootwearLine(product, physicalSize(order)) || order.transferFailed ? source : order.destShop || null;
  } else return null;
  if (!keyOk(loc) || !isStockLocation(loc)) return null;
  return { pid, sizeKey, loc, qty, status };
}

/** The row's key: the daily id plus the order's createdAt, because /orders ids recycle (lib/order-push.cjs). */
function holdKeyFor(orderId, order) {
  const t = Date.parse(order && order.createdAt);
  return `o${String(orderId)}_${Number.isFinite(t) ? t : 0}`;
}

/**
 * The one multi-path update that makes the hold match the order. PURE.
 *   prevIndex  /customer_order_holds_index/{orderId} as it stands (or null)
 *   hold       holdFor(...) (or null)
 *   nowMs      server time, for `at` (kept from the old row when nothing moved)
 *   prevRow    the row prevIndex points at (or null)
 * → { updates, changed, pid } — `updates` is {} when the stored state already matches.
 */
function planHold({ orderId, order, hold, prevIndex, prevRow = null, nowMs }) {
  const updates = {};
  const idx = prevIndex && typeof prevIndex === "object" && keyOk(prevIndex.pid) && keyOk(prevIndex.sizeKey) && keyOk(prevIndex.holdKey) ? prevIndex : null;
  const oldPath = idx ? `${HOLDS_PATH}/${idx.pid}/${idx.sizeKey}/${idx.holdKey}` : null;
  if (!hold) {
    if (oldPath) { updates[oldPath] = null; updates[`${INDEX_PATH}/${orderId}`] = null; }
    else if (prevIndex != null) updates[`${INDEX_PATH}/${orderId}`] = null;
    return { updates, changed: Object.keys(updates).length > 0, pids: idx ? [idx.pid] : [] };
  }
  const holdKey = holdKeyFor(orderId, order);
  const path = `${HOLDS_PATH}/${hold.pid}/${hold.sizeKey}/${holdKey}`;
  const same = oldPath === path && prevRow && typeof prevRow === "object"
    && Number(prevRow.qty) === hold.qty && prevRow.status === hold.status
    && JSON.stringify(prevRow.locs || {}) === JSON.stringify({ [hold.loc]: hold.qty });
  if (same) return { updates, changed: false, pids: [hold.pid] };
  if (oldPath && oldPath !== path) updates[oldPath] = null;
  updates[path] = {
    qty: hold.qty,
    ref: `#${orderId}`,
    locs: { [hold.loc]: hold.qty },
    at: oldPath === path && Number(prevRow && prevRow.at) > 0 ? Number(prevRow.at) : nowMs,
    kind: KIND,
    orderId: String(orderId),
    createdAt: order.createdAt || null,
    status: hold.status,
  };
  updates[`${INDEX_PATH}/${orderId}`] = { pid: hold.pid, sizeKey: hold.sizeKey, holdKey };
  const pids = [hold.pid];
  if (idx && idx.pid !== hold.pid) pids.push(idx.pid);
  return { updates, changed: true, pids };
}

/** The fields a hold is derived from — a write that changes none of them changes no hold. */
function holdFingerprint(order) {
  if (!order || typeof order !== "object") return "∅";
  const f = ["status", "productId", "size", "sentSize", "displayRefillSize", "placedAtHub", "hub", "destShop", "qty", "createdAt",
    "channel", "onlineOrderId", "customerName", "customerPhone", "customerId", "transferFailed", "requestDisplay", "requestDisplayPartner", "displayPairRequest"];
  return JSON.stringify(f.map((k) => (order[k] === undefined ? null : order[k])));
}

module.exports = {
  HOLDS_PATH, INDEX_PATH, KIND, HOLD_STATUSES, SENT_STATUS,
  stockSizeKey, isFootwearLine, orderIdHoldable, holdFor, holdKeyFor, planHold, holdFingerprint, sourceOf, physicalSize,
};

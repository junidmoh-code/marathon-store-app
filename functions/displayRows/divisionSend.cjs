// ─── S94-DISPLAYSEND: a display SENT to a division registers itself ──────────
// A division request names a division and no shop, so the app's send used to write
// only the assistant-view marker (settings/displaySent). Registration then showed
// the shoe as "no display record here" until someone tapped On the wall. Junid
// (17 Dec 2026): sending with a picked size registers it, same step, same size.
//
// This is the SERVER's copy of that write. It covers (1) a phone still on the old
// app version, and (2) the one-time catch-up of sends already made. The new app
// writes the same record itself; this never makes a second one: a row for the same
// order (any shop of the division, open or closed) means "already registered".
// Pure of the firebase-functions runtime: takes an admin `db`.
"use strict";

const { stockSizeKey, claimClose, coldSafe, committedReal, openRowsInOrder, displayHubs } = require("./lib.cjs");
const { listLocations, sectionOf } = require("../lib/network-registry.cjs");
const S = require("../displayOnArrival/shared.generated.cjs");

const SAFE = /^[A-Za-z0-9_-]+$/;
const ROWS = "settings/displayRows";
const SLOTS = "settings/displaySlots";
const val = async (db, p) => (await db.ref(p).once("value")).val();
const evId = (what, stamp) => `${what}_${String(stamp).replace(/[.#$/[\]\s:]/g, "-")}`;

/** The shops of a division, in the registry's order. */
const shopsOfDivision = (reg, n) => listLocations(reg, { type: "store", section: n }).map((l) => l.id);

/** Same rule as the app's registerShopFor: the shop that has had a record for the shoe, else the first. */
function pickShop(shops, rowsByShop) {
  for (const s of shops) if (rowsByShop[s] && Object.keys(rowsByShop[s]).length) return s;
  return shops[0] || null;
}

/** Deterministic: two executions for one SEND write ONE row (the send's own instant is in the id,
 *  so a resend at another size, or a reused order number, gets its own row). */
const rowIdFor = (orderId, at) => `sv${String(Date.parse(at) || 0)}_${orderId}`;

/**
 * Register one division send. `order` is the resolved /orders record.
 * → { ok: true, rowId, store } | { skip: "<reason>" }
 * opts.at     the instant of the send (default: the order's displayRefilledAt)
 * opts.via    "send_server" (old phone) | "catchup"
 */
async function registerDivisionSend(db, orderId, order, { registry, via = "send_server", dryRun = false } = {}) {
  if (!SAFE.test(String(orderId)) || !order) return { skip: "no_order" };
  if (order.displayRefillStatus !== "refilled") return { skip: "not_refilled" };
  if (order.destShop || order.displayPairRequest === true) return { skip: "shop_named" };
  const n = order.displayDivision;
  if (n === null || n === undefined || !Number.isInteger(Number(n))) return { skip: "no_division" };
  const pid = order.productId;
  if (!pid || !SAFE.test(pid)) return { skip: "no_product" };
  const sizeRaw = String(order.displayRefillSize ?? "").trim();
  const sizeKey = stockSizeKey(sizeRaw);
  if (!sizeRaw || typeof sizeKey !== "string" || /^_+$/.test(sizeKey)) return { skip: "no_size" };
  const at = order.displayRefilledAt;
  if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) return { skip: "no_send_time" };
  const product = await val(db, `products/${pid}`);
  if (!product || !S.productIsFootwear(product)) return { skip: "not_footwear" };
  const shops = shopsOfDivision(registry, Number(n));
  if (!shops.length) return { skip: "no_shop_in_division" };

  const rowsByShop = {};
  for (const s of shops) rowsByShop[s] = (await val(db, `${ROWS}/${s}/${pid}`)) || {};

  // Already registered by THIS send (the new app, an earlier run). Rows closed as "cancelled" are an
  // undo and do not count; an OPEN row of another size is the old send being resized: it is replaced.
  const createdMs = Date.parse(order.createdAt || "") || 0;
  let resizeStore = null;
  for (const s of shops) for (const [id, r] of Object.entries(rowsByShop[s])) {
    if (!r || r.requestOrderId !== String(orderId) || (Date.parse(r.openedAt || "") || 0) < createdMs) continue;
    if (r.status === "open" && r.sizeKey !== sizeKey) { resizeStore = s; continue; }
    // Only an open row, or one a sale closed, is this send's registration; cancelled / replaced / corrected rows are not.
    if (r.status === "open" || r.closedReason === "sold") return { skip: "already_registered", rowId: id, store: s };
  }
  if (via === "catchup") {
    // A catch-up only fills a gap: any open row in the division means a record already exists.
    for (const s of shops) if (openRowsInOrder(rowsByShop[s]).length) return { skip: "open_row_exists", store: s };
  }

  const hub = order.displayRefillHub || order.placedAtHub || order.hub || null;
  // Same gate as the app: a send registers only at an in-service hub.
  if (!hub || !SAFE.test(hub) || !["hub1", "hub2", ...displayHubs(registry)].includes(hub)) return { skip: "hub_not_in_service" };
  const store = resizeStore || pickShop(shops, rowsByShop);
  const rowId = rowIdFor(orderId, at);
  const row = {
    rowId, store, productId: pid, productName: order.productName || product.name || "",
    size: sizeRaw, sizeKey, bookedHub: hub && SAFE.test(hub) ? hub : null,
    status: "open", openedAt: at, openedBy: `system:${via}`, openedVia: "send",
    requestOrderId: String(orderId), divisionSend: Number(n),
    closedAt: null, closedBy: null, closedReason: null, closedVia: null, closedRef: null,
    events: {
      [evId("requested", orderId)]: { at: order.createdAt || at, what: "requested", by: null, detail: { orderId: String(orderId) } },
      [evId("sent", at)]: { at, what: "sent", by: `system:${via}`, detail: { size: sizeRaw, orderId: String(orderId) } },
    },
  };
  if (dryRun) return { ok: true, dryRun: true, rowId, store, size: sizeRaw };

  const tx = await db.ref(`${ROWS}/${store}/${pid}/${rowId}`).transaction((cur) => (cur ? undefined : row));
  if (!tx.committed) return { skip: "already_registered", rowId, store };
  // A send replaces the wall's earlier record, as the app's send does.
  for (const o of openRowsInOrder(rowsByShop[store]).filter((x) => x.rowId !== rowId)) {
    await db.ref(`${ROWS}/${store}/${pid}/${o.rowId}`).transaction(coldSafe((cur) => claimClose(cur, { at, reason: "replaced", via: "send", movementId: rowId, inferred: null })));
  }
  // The count's display-slot mirror, never over a newer transition.
  await db.ref(`${SLOTS}/${store}/${pid}`).transaction((cur) => {
    if (cur && typeof cur.at === "string" && cur.at > at) return undefined;
    return { productId: pid, productName: row.productName, size: sizeRaw, sizeKey, bookedHub: row.bookedHub,
             source: "display_refill", at, by: null, orderId: String(orderId), prevSize: null };
  });
  return { ok: true, rowId, store, size: sizeRaw };
}

/** The old app's UNDO of a division send writes only the order, and closes no row. Cancel what this
 *  send opened (open rows of the same order, opened on/after the order was created). */
async function cancelDivisionSend(db, orderId, order, { registry }) {
  if (!order || !SAFE.test(String(orderId)) || order.destShop || order.displayPairRequest === true) return { skip: "not_division" };
  const n = order.displayDivision; const pid = order.productId;
  if (n === null || n === undefined || !pid || !SAFE.test(pid)) return { skip: "not_division" };
  // An undo quickly followed by a resend arrives as two events: never cancel a send that is live again.
  if ((await val(db, `orders/${orderId}/displayRefillStatus`)) === "refilled") return { skip: "refilled_again" };
  const createdMs = Date.parse(order.createdAt || "") || 0;
  const at = new Date().toISOString(); const closed = [];
  for (const s of shopsOfDivision(registry, Number(n))) {
    const rows = (await val(db, `${ROWS}/${s}/${pid}`)) || {};
    for (const r of openRowsInOrder(rows)) {
      if (r.requestOrderId !== String(orderId) || (Date.parse(r.openedAt || "") || 0) < createdMs) continue;
      const res = await db.ref(`${ROWS}/${s}/${pid}/${r.rowId}`).transaction(coldSafe((cur) => claimClose(cur, { at, reason: "cancelled", via: "undo", movementId: orderId, inferred: null })));
      if (committedReal(res)) closed.push(`${s}/${r.rowId}`);
    }
    if (closed.some((c) => c.startsWith(`${s}/`)) && !openRowsInOrder((await val(db, `${ROWS}/${s}/${pid}`)) || {}).length) {
      await db.ref(`${SLOTS}/${s}/${pid}`).transaction(coldSafe((cur) => (!cur || cur.sizeKey == null ? undefined
        : { ...cur, size: null, sizeKey: null, source: "display_undo", at, by: null, orderId: String(orderId), prevSize: cur.size || null })));
    }
  }
  return closed.length ? { ok: true, closed } : { skip: "nothing_open" };
}

module.exports = { cancelDivisionSend, registerDivisionSend, rowIdFor, pickShop, shopsOfDivision };

// ─── DISPLAY REPLACEMENT ON SALE — a wall is refilled only when its pair SELLS ─
// (Junid, S34, 9 Dec 2026 — asked for explicitly.)
//
// THE OLD TRIGGER: a shop asked for a display PARTNER (a customer wants the
// shoe on the wall), the hub marked the order Ready and sent it, and that READY
// tap scheduled a replacement display request fifteen minutes later — whether
// or not the customer bought. Often they did not: the partner went back, the
// old display stayed on the wall, and a new display pair still arrived. Dirty
// pair after dirty pair.
//
// THE NEW TRIGGER: the till SELLS the partner order. marathon-pos-app closes a
// rung order with status "collected" + collectedSaleId (src/offline/
// orderClose.js) — a completed POS sale of that product, for that shop, after
// the request. When that lands, and the size sold is the wall's registered
// display size, the order is scheduled onto the hub's Display Refill card
// exactly as the READY tap used to (displayRefillScheduledAt = now, so the
// task is due fifteen minutes later, the card's own rule). The display row the
// pair stood under closes ("sold") and the slot follows — the record stays as
// it is until then.
//
// Partner sent, no sale → nothing. Sale in a different size → nothing.
// IDEMPOTENT: /display_requests_sale/{orderId}_{createdAtMs} is claimed
// create-only before anything is written, so a double event raises one.
// ALREADY ASKED: an open request for the product at the shop or its division
// (display_requests_open + the request lock, as the arrival raise reads them)
// → nothing.
// The replacement keeps its SHOP — it fills a specific wall. New-stock arrivals
// keep the per-division rule (displayOnArrival.js). Footwear only: paper bags
// and perfumes are never footwear. No stock moves, no policy, no targets.
//
// DEPLOY BY NAME (functions are shared with marathon-pos-app):
//   firebase deploy --only functions:displayReplacementOnSale
"use strict";

const { onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const S = require("./shared.generated.cjs");
const { requestOpen, divisionKey } = require("./displayOnArrival.js");
const { stockSizeKey, claimClose, openRowsInOrder, rowSizeText } = require("../displayRows/lib.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");
const { sectionOf } = require("../lib/network-registry.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const SALE_LOG_ROOT = "display_requests_sale";
const SAFE = /^[^.#$/[\]\s]+$/;
const val = async (db, path) => (await db.ref(path).once("value")).val();

/** A CUSTOMER display-partner order — not a wall-walk request, not a new-stock
 *  division request, not a display-pair pull (those keep their own paths). */
const isPartnerOrder = (o) => !!o && o.requestDisplayPartner === true && o.displayPairRequest !== true
  && o.wallWalk !== true && (o.displayDivision === null || o.displayDivision === undefined)
  && o.status !== S.WALL_WALK_STATUS;

/** Rung at the till: collected, by a sale. */
const soldAtTill = (o) => !!o && o.status === "collected" && typeof o.collectedSaleId === "string" && o.collectedSaleId !== "";

/** No replacement scheduled yet. A request the S34 cleanup closed as
 *  "noSale" counts as unscheduled: if the customer buys after all, the sale
 *  still raises the wall's replacement. */
const unscheduled = (o) => !!o && (o.displayRefillStatus === "noSale" || (!o.displayRefillScheduledAt && !o.displayRefillStatus));

/** Cheap payload-only gate for the trigger: could this write be the sale? */
const mightBeSale = (before, after) => isPartnerOrder(after) && soldAtTill(after)
  && unscheduled(after) && !after.displaySoldAt;

const msOf = (t) => (typeof t === "number" ? t : Date.parse(t || ""));
const keyOf = (s) => { const k = stockSizeKey(s); return typeof k === "string" && !/^_+$/.test(k) ? k : null; };

/**
 * The wall's registered display size for a shop + product: the open row's
 * size, else the live slot's, else none on record. → { sizeKey|null, rows, how }
 */
async function displaySizeAt(db, shop, pid) {
  const rows = (await val(db, `${S.DISPLAY_ROWS_ROOT}/${shop}/${pid}`)) || {};
  const open = openRowsInOrder(rows);
  if (open.length) return { keys: [...new Set(open.map((r) => r.sizeKey))], open, how: "row" };
  const slot = await val(db, `settings/displaySlots/${shop}/${pid}`);
  if (slot && slot.sizeKey != null) return { keys: [slot.sizeKey], open, how: "slot" };
  return { keys: [], open, how: "none" };
}

/**
 * The partner order was rung at the till: maybe schedule the wall's
 * replacement. → { raised: true, ... } | { skip, ... }
 */
async function handlePartnerSale(db, orderId, order, { nowMs = Date.now(), registry = null } = {}) {
  if (!SAFE.test(String(orderId))) return { skip: "unsafe_id" };
  if (!isPartnerOrder(order)) return { skip: "not_partner_order" };
  if (!soldAtTill(order)) return { skip: "not_sold_at_till" };
  if (!unscheduled(order)) return { skip: "already_scheduled" };
  const createdMs = msOf(order.createdAt);
  const soldMs = msOf(order.collectedAt);
  if (!Number.isFinite(createdMs)) return { skip: "no_request_time" };
  // Only a sale made AFTER the partner request counts.
  if (Number.isFinite(soldMs) && soldMs < createdMs) return { skip: "sale_before_request" };
  const pid = order.productId;
  const shop = S.requestStoreFor(order);
  if (!pid || !SAFE.test(pid) || !shop || !SAFE.test(shop)) return { skip: "no_shop_or_product" };
  const soldKey = keyOf(order.sentSize ?? order.size);
  if (!soldKey) return { skip: "no_size_sold" };
  const product = await val(db, `products/${pid}`);
  if (!product || !S.productIsFootwear(product)) return { skip: "not_sneakers" };

  // IN THE REGISTERED DISPLAY SIZE. No record on the wall at all (the display
  // was never registered, or an order placed before this change already
  // cleared it) → the size sold is the size the wall is owed.
  const disp = await displaySizeAt(db, shop, pid);
  if (disp.keys.length && !disp.keys.includes(soldKey)) {
    return { skip: "different_size", shop, pid, soldKey, displayKeys: disp.keys };
  }

  // ONE SALE, ONE REQUEST. Claimed create-only before any write; /orders ids
  // recycle daily, so the request's own instant is part of the key.
  const logPath = `${SALE_LOG_ROOT}/${orderId}_${createdMs}`;
  const nowIso = new Date(nowMs).toISOString();
  const claim = await db.ref(logPath).transaction((cur) => (cur ? undefined : {
    orderId, productId: pid, shop, saleId: order.collectedSaleId, soldSize: order.sentSize ?? order.size ?? null,
    displayHow: disp.how, at: nowIso, atMs: nowMs, raised: false,
  }));
  if (!claim.committed) return { skip: "already_handled", shop, pid };
  const finish = (patch) => db.ref(logPath).update(patch).catch(() => {});

  const reg = registry || await loadNetwork(db);
  const division = sectionOf(reg, shop);
  const keys = [shop, ...(division === null || division === undefined ? [] : [divisionKey(division)])];
  for (const key of keys) {
    const open = await requestOpen(db, key, pid, nowMs);
    if (open.open && open.orderId !== orderId) {
      await finish({ skip: open.why, openOrderId: open.orderId || null, at: key });
      return { skip: open.why, orderId: open.orderId, at: key, shop, pid };
    }
  }

  const hub = order.displayRefillHub || order.placedAtHub || order.hub || null;
  if (!hub || !SAFE.test(hub)) { await finish({ skip: "no_hub" }); return { skip: "no_hub", shop, pid }; }

  // THE RAISE — the same fields the READY tap used to write, on the same
  // order, so the Display Refill card lists it by its own rule. A transaction,
  // so a recycled id or a concurrent schedule is never overwritten.
  const tx = await db.ref(`orders/${orderId}`).transaction((cur) => {
    if (!cur || cur.createdAt !== order.createdAt || !unscheduled(cur) || cur.displaySoldAt) return undefined;
    return {
      ...cur,
      displayRefillScheduledAt: nowIso,
      displayRefillHub: hub,
      displayRefillStatus: null,
      displayRefilledAt: null,
      displayRefillStockDepletedAt: null,
      displayRefilledBy: null,
      displaySoldAt: nowIso,
      displaySoldSaleId: order.collectedSaleId,
      displaySoldSize: order.sentSize ?? order.size ?? null,
    };
  });
  if (!tx.committed) { await finish({ skip: "order_changed" }); return { skip: "order_changed", shop, pid }; }

  // THE RECORD FOLLOWS THE SALE: the matching open row closes, the slot
  // mirrors what is left. Best-effort — the request is the fact.
  let closed = null;
  try { closed = await closeSoldRow(db, { shop, pid, soldKey, at: nowIso, saleId: order.collectedSaleId, orderId }); }
  catch (e) { console.warn(`displayReplacementOnSale #${orderId}: record not closed (${String(e?.message || e)})`); }

  await finish({ raised: true, hub, closedRow: closed });
  return { raised: true, orderId, shop, pid, hub, closedRow: closed };
}

/** Close the oldest open row at the sold size (CAS), then mirror the slot. */
async function closeSoldRow(db, { shop, pid, soldKey, at, saleId, orderId }) {
  const base = `${S.DISPLAY_ROWS_ROOT}/${shop}/${pid}`;
  const rows = (await val(db, base)) || {};
  let closed = null;
  for (const r of openRowsInOrder(rows).filter((x) => x.sizeKey === soldKey)) {
    const res = await db.ref(`${base}/${r.rowId}`).transaction((cur) =>
      claimClose(cur, { at, reason: "sold", via: "partner_sale", movementId: saleId, inferred: { orderId } }));
    if (res.committed) { closed = r.rowId; break; }
  }
  const stillOpen = openRowsInOrder((await val(db, base)) || {});
  const slotRef = db.ref(`settings/displaySlots/${shop}/${pid}`);
  if (!stillOpen.length) {
    await slotRef.transaction((cur) => {
      if (!cur || cur.sizeKey == null) return undefined;
      if (typeof cur.at === "string" && cur.at > at) return undefined;   // newer truth won
      return { ...cur, size: null, sizeKey: null, source: "display_sold", at, by: "system:displayReplacementOnSale",
               orderId, prevSize: cur.size || null };
    });
  } else if (closed) {
    const keep = stillOpen[stillOpen.length - 1];
    await slotRef.transaction((cur) => {
      if (cur && typeof cur.at === "string" && cur.at > at) return undefined;
      return { ...(cur || {}), productId: pid, productName: keep.productName || (cur && cur.productName) || "",
               size: rowSizeText(keep), sizeKey: keep.sizeKey, bookedHub: keep.bookedHub || null,
               source: keep.openedVia === "send" ? "display_refill" : "registration",
               at, by: "system:displayReplacementOnSale", orderId: keep.requestOrderId || null, prevSize: null };
    });
  }
  return closed;
}

const displayReplacementOnSale = onValueWritten(
  { ref: "/orders/{orderId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    const b = event.data.before.val(), a = event.data.after.val();
    if (!mightBeSale(b, a)) return; // payload-only: no read for any other order write
    try {
      const r = await handlePartnerSale(admin.database(), event.params.orderId, a);
      if (r && r.raised) console.log(`displayReplacementOnSale: #${r.orderId} ${r.pid} sold at ${r.shop} → Display Refill at ${r.hub}`);
      else if (r && r.skip && r.skip !== "already_handled") console.log(`displayReplacementOnSale: #${event.params.orderId} raised nothing — ${r.skip}`);
    } catch (e) {
      console.error(`displayReplacementOnSale ${event.params.orderId}: ${String(e?.message || e)}`);
    }
  }
);

module.exports = { displayReplacementOnSale, handlePartnerSale, mightBeSale, unscheduled, isPartnerOrder, displaySizeAt, SALE_LOG_ROOT };

// ── Orders shipping together: ONE parcel, ONE booking (S135, Junid 21 Dec 2026) ─────────────────────
// online_orders/{id}/shipGroup = { id, members: { "<orderId>": <order number> }, at, by } on EVERY member, written only
// by scripts/online-orders/ship-together.mjs (never guessed from names). Each order is still packed by its own POS pack
// sale (stock per line, from where it was picked). Here: nothing is booked until every live member is packed, ONE member
// (the booker) books with every member's packed lines, and the others get its waybill in shipping/sharedParcel and are
// fulfilled with it. An order with no shipGroup never comes through this file.
import { ONLINE_ORDERS_PATH, ORDER_STATUS, ATTENTION_KIND } from "../../../src/utils/onlineOrders.js";
import { linesOf } from "./orderModel.mjs";
import { partShipBlockers, partShipReason } from "./partialFulfil.mjs";
import { isHeld, COURIER_HOLD } from "./courierHold.mjs";

const DEAD_STATUSES = new Set(["cancelled", "closed", "fulfilled_elsewhere", "release_requested"]);
/** Not part of the shared parcel (any more): cancelled, settled, fully refunded or collected in person. Pure. */
export const isOutOfParcel = (o) => !o || DEAD_STATUSES.has(o.status) || !!o.cancelledAfterPack || o.courierHold?.refunded === true || !!o.collected
  || String(o.courierHold?.note || "").startsWith("Cancelled:") || o.shipping?.stop?.state === "shared"; // chat cancel (stopCancelled.mjs)

/** The ids of the group this order is in ([] = none). Pure. */
export function groupIds(order) {
  const m = order?.shipGroup?.members;
  if (!order?.shipGroup?.id || !m || typeof m !== "object") return [];
  const ids = Object.keys(m).filter((k) => /^\d+$/.test(k));
  return ids.length > 1 ? ids.sort() : [];
}

const byNumber = (a, b) => (Number(a.order.orderNumber) || 0) - (Number(b.order.orderNumber) || 0);
// partial: some parcels of a split were created before a refusal. Nobody else may book those lines again.
export const hasBooking = (o) => !!o?.shipping?.shipmentId || !!o?.shipping?.partial || (!!o?.shipping?.courierBooking && o.shipping.courierBooking.state !== "failed");

/**
 * Who books the one parcel: the member that already has a booking (or an unconfirmed claim), even if it has since left
 * the parcel — a second member must never book again; else the one the others were already told; else the live member
 * with the lowest order number. → { id, order } | null. Pure.
 */
export function pickBooker(members) {
  const sorted = [...members].sort(byNumber);
  const booked = sorted.find((m) => hasBooking(m.order));
  if (booked) return booked;
  const named = sorted.map((m) => m.order.shipping?.sharedParcel?.from).find(Boolean);
  return sorted.find((m) => m.id === String(named)) ?? sorted.find((m) => !isOutOfParcel(m.order)) ?? null;
}

/** Every packed line of every order still in the parcel, plus the booker's own — what the courier estimate is made from. Pure. */
export function parcelLinesOf(members, bookerId) {
  return members.filter((m) => m.id === bookerId || !isOutOfParcel(m.order))
    .flatMap((m) => linesOf(m.order).filter((l, i) => l && (!m.order.packedLines || m.order.packedLines[i])));
}

/** What the booker's courier booking puts on every other order, so the waybill is on all of them. Pure. */
export function sharedShipping(booker) {
  const s = booker.order.shipping ?? {};
  const waybill = s.waybill ?? (s.courierBooking?.state === "booked" ? s.courierBooking.waybill ?? null : null);
  const out = { sharedParcel: { from: booker.id, ...(waybill ? { waybill } : {}) } };
  if (waybill) out.waybill = waybill;
  // Where it is going, for Jamie's message. NOT provider / shipmentId: only the booker's record may cancel the booking.
  for (const k of ["waybills", "deliveryLocker", "deliveryMode", "doorFallback", "bookedAt"]) if (waybill && s[k] != null) out[k] = s[k];
  return out;
}

const refuse = (db, id, why) => db.ref(`${ONLINE_ORDERS_PATH}/${id}`).update({
  fulfilState: "courier_failed", "fulfil/state": "courier_failed", courierError: why,
  attention: { kind: ATTENTION_KIND.COURIER_FAILED, reason: `Packed, but not shipped: ${why}`, at: Date.now() }, attentionOpen: true,
});

/**
 * Ship a grouped order. The caller holds every member's ship lock. shipOne(id, order) is poll.mjs shipOrder.
 * → "shipped" | "group_waiting" (a member is not packed yet) | "group_held" | "group_booking" (no waybill yet) |
 *   "out_of_parcel" | "not_pending".
 */
export async function shipGroup({ db, log = () => {} }, id, shipOne) {
  const read = async (oid) => (await db.ref(`${ONLINE_ORDERS_PATH}/${oid}`).get()).val();
  const own = await read(id);
  if (own?.status !== ORDER_STATUS.PACKED || own.fulfilState !== "pending") return "not_pending";
  const members = (await Promise.all(groupIds(own).map(async (oid) => ({ id: oid, order: await read(oid) }))))
    .filter((m) => m.order && m.order.shipGroup?.id === own.shipGroup.id);
  const live = members.filter((m) => !isOutOfParcel(m.order));
  // Left the parcel after being packed (cancelled, refunded): it must never book one of its own.
  if (isOutOfParcel(own)) return "out_of_parcel";
  const unpacked = live.filter((m) => m.order.status !== ORDER_STATUS.PACKED);
  if (unpacked.length) {
    log(`  … #${own.orderNumber}: ships with ${unpacked.map((m) => `#${m.order.orderNumber}`).join(", ")}, not packed yet — nothing booked`);
    return "group_waiting";
  }
  // The others are left "pending" and looked at again each tick, so lifting the one hold is all it takes.
  const held = live.filter((m) => isHeld(m.order));
  if (held.length) {
    for (const m of held) if (m.order.fulfilState === "pending") await db.ref(`${ONLINE_ORDERS_PATH}/${m.id}/fulfilState`).set(COURIER_HOLD);
    return "group_held";
  }
  // NO PART-SHIPPING, for EVERY member before anything is booked. Written here, never through shipOne: it must not be
  // able to book that one order alone if its pack completes a moment later.
  const short = live.find((m) => partShipBlockers(m.id, m.order).length);
  if (short) {
    if (short.order.fulfilState === "pending") {
      await refuse(db, short.id, partShipReason(partShipBlockers(short.id, short.order)));
    }
    return "group_held";
  }
  const booker = pickBooker(members);
  // A booker that has left the parcel is never shipped or fulfilled; its booking still carries the others.
  const gone = isOutOfParcel(booker.order);
  if (!gone && booker.order.fulfilState === "pending") {
    await shipOne(booker.id, { ...booker.order, parcelLines: parcelLinesOf(members, booker.id) });
    booker.order = await read(booker.id);
  }
  // Past the courier step only: done, or booked and waiting on Shopify.
  const past = ["done", "failed"].includes(booker.order.fulfilState) || (gone && (!!sharedShipping(booker).waybill || !!booker.order.shipping?.partial));
  if (!past) return "group_booking";
  const shared = sharedShipping(booker);
  if (gone && !shared.waybill && booker.order.shipping?.partial) {
    const why = `part of this parcel is already booked with The Courier Guy under #${booker.order.orderNumber}, which has left it: cancel those parcels in the portal first`;
    for (const m of live) if (m.order.fulfilState === "pending") await refuse(db, m.id, why);
    return "group_held";
  }
  for (const m of live) {
    if (m.id === booker.id || m.order.fulfilState !== "pending") continue;
    const patch = Object.fromEntries(Object.entries(shared).map(([k, v]) => [`shipping/${k}`, v]));
    await db.ref(`${ONLINE_ORDERS_PATH}/${m.id}`).update(patch);
    try { await shipOne(m.id, await read(m.id)); }
    catch (e) { log(`  ✗ #${m.order.orderNumber}: shared parcel not finished (${String(e?.message || e).slice(0, 200)}) — the next tick retries`); }
  }
  return "shipped";
}

const norm = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); // "1/23" is not "123"
const addressKey = (o) => { const a = o?.shipping?.address ?? {}; return [a.address1 ?? a.street, a.address2, a.city, a.province, a.country, a.zip ?? a.code ?? a.postalCode].map(norm).join("|"); };
const OPEN = new Set(["new", "picking", "ready", "needs_attention"]);
export const addressesDiffer = (orders) => new Set(orders.map(addressKey)).size > 1;

/** Why these orders cannot be marked to ship together — [] when they can. entries: [{ id, order }]. Pure. */
export function groupProblems(entries, { differentAddressOk = false } = {}) {
  const out = [];
  if (entries.length < 2) out.push("name at least two orders");
  if (new Set(entries.map((e) => e.id)).size !== entries.length) out.push("an order is named twice");
  for (const { id, order: o } of entries) {
    const n = `#${o?.orderNumber ?? id}`;
    if (!o) { out.push(`${n} is not in the app`); continue; }
    if (!/^\d+$/.test(String(id)) || o.exchange || o.reship || o.followUpOf) out.push(`${n} is not an ordinary website order`);
    else if (!OPEN.has(o.status) || o.packClaim || o.pack) out.push(`${n} is not open (${o.status}) or is already being packed`);
    else if (o.shipping?.waybill || hasBooking(o)) out.push(`${n} already has a courier booking`);
    else if (o.shipping?.ownCourier) out.push(`${n} goes with the customer's own courier`);
    if (groupIds(o).some((m) => !entries.some((e) => e.id === m))) out.push(`${n} is already marked with other orders: --clear them all first`);
  }
  if (!differentAddressOk && !out.length && addressesDiffer(entries.map((e) => e.order))) out.push("the delivery addresses differ (--different-address-ok sends the parcel to the lowest order number's address)");
  return out;
}

/** The shipGroup every member carries. Pure. */
export function groupRecord(entries, { at, by }) {
  const members = Object.fromEntries(entries.map((e) => [e.id, e.order.orderNumber]));
  return { id: Object.keys(members).sort().join("-"), members, at, by };
}

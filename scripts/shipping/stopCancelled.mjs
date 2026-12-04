// ── A CANCELLED ORDER'S WAYBILL IS CANCELLED AT ONCE (Junid, 4 Dec 2026, #2275) ──
// #2275 was cancelled, packed anyway, and its booking stayed live: the courier collected it hours later.
//
// Two things put an order on the stop queue, online_orders_meta/waybillStops/{id} = { why, at, cancelledAt?, tries? }:
//   · it is cancelled on Shopify after it was packed (poll.mjs cancelOrder);
//   · the refund list gives back everything in its parcel (refundStops, read from Jamie's database).
// The same tick then, under the ship lock:
//   1. sets the courier hold, so the till says "do not hand to the courier" and nothing books it again;
//   2. not collected → every waybill on it is cancelled (cancelShipment, charges reversed);
//   3. collected and still on its way → it cannot be cancelled: Junid is emailed at once, one time.
//
// NEVER an order that is meant to ship: a store credit (given, stripped or held) is not a cancellation; a refund for some
// of the parcel is not one either; a courier booked AFTER the Shopify cancel was booked on purpose (#2771).
// NOT COVERED: a customer who cancels only in the chat, with nothing recorded on Shopify or the refund list.
import { holdOrder } from "../shopify/onlineOrders/courierHold.mjs";
import { cancelShipment } from "./bookShipment.mjs";

export const MAX_TRIES = 5;
/** Refund cases that stand: owed, being paid or paid. Declined, settled and replaced ones are not here. */
export const REFUND_ACTIVE = Object.freeze(["DUE", "FAILED", "APPROVED", "PENDING_DETAILS", "EXECUTING", "DONE"]);
const OFF_LINE = new Set(["resolved", "moved", "cancelled", "unavailable", "no_stock", "not_found"]);
const list = (x) => (Array.isArray(x) ? x.map((l, i) => [i, l]) : Object.entries(x || {}).map(([i, l]) => [Number(i), l])).filter(([, l]) => l);

/** The lines in the parcel: what the packer ticked, else every line not taken off. Pure. */
export function parcelLines(order) {
  const ticked = list(order?.packedLines).filter(([, v]) => v === true).map(([i]) => i);
  return ticked.length ? ticked : list(order?.lines).filter(([, l]) => !OFF_LINE.has(String(l.source?.status || ""))).map(([i]) => i);
}

/** Do the standing refunds give back everything in the parcel? cases: [{ lineIndex | null, amountCents, itemsPaidCents }]. Pure. */
export function refundCoversParcel(order, cases) {
  const going = parcelLines(order);
  if (!going.length) return false;
  // An order-level refund counts only when it is for everything the customer paid for the items (#2374: one item's refund was filed for the order).
  if (cases.some((c) => c.lineIndex == null && Number(c.itemsPaidCents) > 0 && Number(c.amountCents) >= Number(c.itemsPaidCents))) return true;
  return going.every((i) => cases.some((c) => c.lineIndex === i));
}

/** All the waybills on an order that Courier Guy made and nobody cancelled. Pure. */
export function liveWaybills(order) {
  const s = order?.shipping;
  if (!s || s.provider !== "courier_guy" || s.cancelledAt || !(s.trackingReference || s.waybill)) return [];
  const all = list(s.shipments).map(([, m]) => m.trackingReference || m.waybill).filter(Boolean);
  return [...new Set(all.length ? all : [s.trackingReference || s.waybill])];
}

/** Put an order on the queue. The first reason stays. */
export async function requestStop(db, path, id, why, at, cancelledAt = null) {
  await db.ref(`${path}/${id}`).transaction((cur) => cur ?? { why, at, ...(cancelledAt ? { cancelledAt } : {}) });
}

/** Orders whose whole parcel is being refunded. `cases` = rows of { orderKey, lineIndex, amountCents, itemsPaidCents }. */
export async function refundStops({ db, get, path, cases, now }) {
  const by = new Map();
  for (const c of cases) if (/^\d+$/.test(String(c.orderKey || ""))) by.set(String(c.orderKey), [...(by.get(String(c.orderKey)) || []), c]);
  for (const [id, mine] of by) {
    if (!(await get(`online_orders/${id}/shipping/waybill`))) continue; // one small read for most orders
    const order = await get(`online_orders/${id}`);
    if (order?.status !== "packed" || order.shipping?.stop || !liveWaybills(order).length || !refundCoversParcel(order, mine)) continue;
    await requestStop(db, path, id, "everything in its parcel is being refunded", now);
  }
}

const alertMail = (order, refs, why) => ({
  subject: `#${order.orderNumber}: cancelled, but the courier already has the parcel`,
  text: `Order #${order.orderNumber} must not go out (${why}), but Courier Guy has already collected it.\n\nWaybill: ${refs.join(", ")}\n\nIt can't be cancelled any more. Ask Courier Guy to stop it and send it back.`,
});
const stuckMail = (order, refs, error) => ({
  subject: `#${order.orderNumber}: cancelled, but its courier booking could not be cancelled`,
  text: `Order #${order.orderNumber} must not go out, but Courier Guy did not cancel waybill ${refs.join(", ")} after ${MAX_TRIES} tries.\n\nKeep the parcel away from the courier.\n\nLast answer: ${error}`,
});

/**
 * Work the queue. lock(id) → token | null, unlock(id, token): the ship lock, so a booking under way finishes first.
 * An entry leaves the queue only when its order needs nothing more; anything unclear stays for the next tick.
 */
export async function workStops({ db, get, path, client, lock, unlock, send, now, log = () => {}, cancel = cancelShipment }) {
  for (const [id, entry] of Object.entries((await get(path)) || {})) {
    const token = await lock(id);
    if (!token) continue;
    try {
      const ref = db.ref(`online_orders/${id}`);
      let order = await get(`online_orders/${id}`);
      if (!order || order.shipping?.stop) { await db.ref(`${path}/${id}`).set(null); continue; }
      const refs = liveWaybills(order);
      // Booked after the order was cancelled on Shopify: somebody sent it on purpose.
      if (refs.length && Number(entry.cancelledAt) > 0 && Number(order.shipping.bookedAt) > Number(entry.cancelledAt)) { await db.ref(`${path}/${id}`).set(null); continue; }
      const seen = [];
      for (const w of refs) seen.push(((await client.trackShipment(w))?.shipments || [])[0] || null);
      if (seen.some((s) => !s?.status)) continue; // Courier Guy did not say where it is: asked again next tick
      const over = (s) => /deliver|return|cancel/i.test(s.status) && !/out.?for/i.test(s.status);
      const gone = seen.filter((s) => s.shipment_collected_date);
      if (gone.length && gone.every(over)) { await db.ref(`${path}/${id}`).set(null); continue; } // delivered or back long ago: an ordinary refund
      await ref.transaction((o) => (o == null ? null : holdOrder(o, { note: `Cancelled: ${entry.why}. Do not hand to the courier.`, now }) ?? undefined));
      if (gone.length) {
        await send(alertMail(order, refs, entry.why));
        await db.ref(`online_orders/${id}/shipping/stop`).set({ state: "collected", at: now, why: entry.why });
        log(`  ‼ #${order.orderNumber}: cancelled but already collected (${refs.join("+")}) — Junid emailed`);
      } else if (refs.length) {
        order = await get(`online_orders/${id}`);
        try {
          const r = await cancel({ ...order, key: id }, { db, client, log, now: () => now });
          if (r?.skipped && !r.shipping) throw new Error(r.reason || "the courier switch is off");
        } catch (e) {
          const tries = (Number(entry.tries) || 0) + 1, error = String(e?.message || e).slice(0, 200);
          log(`  ✗ #${order.orderNumber}: waybill not cancelled (${error}), try ${tries}`);
          if (tries >= MAX_TRIES) {
            await send(stuckMail(order, refs, error));
            await db.ref(`online_orders/${id}/shipping/stop`).set({ state: "failed", at: now, why: entry.why, error });
            await db.ref(`${path}/${id}`).set(null);
          } else await db.ref(`${path}/${id}`).update({ tries, error });
          continue;
        }
        await db.ref(`online_orders/${id}/shipping/stop`).set({ state: "cancelled", at: now, why: entry.why });
        log(`  − #${order.orderNumber}: cancelled, waybill ${refs.join("+")} cancelled with it`);
      }
      await db.ref(`${path}/${id}`).set(null);
    } finally {
      await unlock(id, token);
    }
  }
}

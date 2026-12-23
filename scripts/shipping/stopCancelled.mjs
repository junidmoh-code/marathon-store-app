// ── A CANCELLED ORDER'S WAYBILL IS CANCELLED AT ONCE (Junid, 4 Dec 2026, #2275) ──
// #2275 was cancelled, packed anyway, and its booking stayed live: the courier collected it hours later.
//
// Three things put an order on the stop queue, online_orders_meta/waybillStops/{id} = { why, at, askedAt?, tell?, refund?, pausedAt?, tries? }:
//   · it is cancelled on Shopify after it was packed (poll.mjs cancelOrder);
//   · a refund actually paid (or being paid) gives back everything in its parcel (refundStops, read from Jamie's database).
// A cancel or refund only ASKED for in the chat stops nothing (Junid, 12 Dec 2026).
// The same tick then, under the ship lock:
//   1. sets the courier hold, so the till says "do not hand to the courier" and nothing books it again;
//   2. not collected → every waybill on it is cancelled (cancelShipment, charges reversed);
//   3. collected and still on its way → it cannot be cancelled: Junid is emailed at once, one time.
//
// NEVER an order that is meant to ship: a store credit (given, stripped or held) is not a cancellation, and neither is a
// refund for some of the parcel. An order is stopped ONCE (shipping/stop): sent again on purpose afterwards (hold lifted,
// rebook-locker.mjs), it is left alone.
// An order not shipped yet whose money has all gone back is taken off the pack list (refundedAway).
import { holdOrder, liftHold } from "../shopify/onlineOrders/courierHold.mjs";
import { groupIds, isOutOfParcel } from "../shopify/onlineOrders/shipGroup.mjs";
import { cancelShipment, readLive } from "./bookShipment.mjs";

export const MAX_TRIES = 5;
/** A booking whose answer was lost is looked for at Courier Guy by unknownBooking.mjs; after this long Junid is told. */
export const LOST_MS = 3600e3;
/** A refund stop that nothing asks for any more cancels nothing. Its hold is never lifted by code: after this long Junid is told. */
export const PAUSE_MS = 2 * 3600e3;
/** The refund rule starts here: parcels booked earlier were checked by hand on 4 Dec 2026 (#2588 was already reported). */
export const REFUND_RULE_FROM = Date.parse("2026-12-04T16:00:00Z");
/**
 * Only a refund actually INITIATED or PAID stops anything (Junid, 12 Dec 2026, #2487): the automated payout fired
 * (EXECUTING) or the money is recorded as sent (DONE). A request, an open case (DUE, approved, waiting for bank
 * details, failed) or a place on a refund list blocks neither packing nor booking.
 */
export const REFUND_PAID = Object.freeze(["EXECUTING", "DONE"]);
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

/** Has everything still to be sent on an unshipped order been refunded? Needs at least one paid refund. Pure. */
export function refundCoversUnshipped(order, cases) {
  const live = list(order?.lines).filter(([, l]) => !["cancelled", "moved"].includes(String(l.source?.status || "")));
  if (!live.length) return false;
  const paid = ([i, l]) => l.resolution?.outcome?.kind === "refund" || cases.some((c) => c.lineIndex === i);
  if (cases.some((c) => c.lineIndex == null && Number(c.itemsPaidCents) > 0 && Number(c.amountCents) >= Number(c.itemsPaidCents))) return true;
  // A line settled in store credit is off the parcel already; it is no refund, but nothing of it is left to send.
  const settled = ([, l]) => l.source?.status === "resolved" && l.resolution?.outcome?.kind === "store_credit";
  return live.some(paid) && live.every((e) => paid(e) || settled(e));
}

const PAYOUT_NOTE = "A refund payout for this order has been started.";
// The orders held for a payout under way, so a failed one is found again and the hold comes off.
export const PAYOUT_HOLDS_PATH = "online_orders_meta/payoutHolds";
const UNSHIPPED = new Set(["new", "picking", "ready", "needs_attention", "awaiting_payment"]);
/**
 * An order not shipped yet whose money has all gone back (a DONE refund case, or Shopify shows it REFUNDED) leaves the
 * packing list: courierHold.refunded, which the till hides and which nothing packs or books. A payout only STARTED
 * (EXECUTING) holds it with a card that stays on screen, so a payout that then fails never vanishes an order. `full` =
 * Set of order ids Shopify shows as fully refunded. → the ids newly held.
 */
export async function refundedAway({ db, get, cases, full = new Set(), now, log = () => {} }) {
  const by = new Map([...full].map((id) => [String(id), []]));
  for (const c of cases) if (/^\d+$/.test(String(c.orderKey || ""))) by.set(String(c.orderKey), [...(by.get(String(c.orderKey)) || []), c]);
  // A payout that failed (no paid case left, not refunded on Shopify): the order is packable again. Never on a tick
  // where Jamie's records could not be read.
  if (!cases.partial) for (const id of Object.keys((await get(PAYOUT_HOLDS_PATH)) || {})) {
    if (by.has(id)) continue;
    const r = await db.ref(`online_orders/${id}`).transaction((o) => (o == null ? null : o.courierHold?.note === PAYOUT_NOTE && !o.courierHold.refunded ? liftHold(o) : undefined));
    await db.ref(`${PAYOUT_HOLDS_PATH}/${id}`).set(null);
    if (r.committed && r.snapshot.val()) log(`  + #${r.snapshot.val().orderNumber}: the refund payout did not go through, hold lifted`);
  }
  const done = [];
  for (const [id, mine] of by) {
    const at = `online_orders/${id}`;
    // Small reads first: most of these orders have shipped, closed or were taken off already.
    const status = await get(`${at}/status`);
    if (!UNSHIPPED.has(status) && !(status === "packed" && await get(`${at}/fulfilState`) === "pending" && !(await get(`${at}/shipping/waybill`)))) continue;
    if (await get(`${at}/courierHold/refunded`)) continue;
    const gone = full.has(id) || mine.every((c) => c.state !== "EXECUTING");
    if (!gone && await get(`${at}/courierHold`)) continue; // held already, waiting for the payout
    const order = await get(at);
    if (!order || !(full.has(id) || refundCoversUnshipped(order, mine))) continue;
    const r = await db.ref(at).transaction((o) => {
      if (o == null) return null;
      if (o.courierHold) return gone ? { ...o, courierHold: { ...o.courierHold, refunded: true } } : undefined;
      return holdOrder(o, { note: gone ? "Refunded in full: nothing is sent." : PAYOUT_NOTE, now, refunded: gone }) ?? undefined;
    });
    if (!r.committed || !r.snapshot.val()) continue;
    if (!gone) await db.ref(`${PAYOUT_HOLDS_PATH}/${id}`).set(true);
    done.push(id);
    log(`  − #${order.orderNumber}: ${gone ? "refunded in full, off the packing list" : "refund payout started, held"}`);
  }
  return done;
}

/** All the waybills on an order that Courier Guy made and nobody cancelled. Pure. */
export function liveWaybills(order) {
  const s = order?.shipping;
  if (!s || s.provider !== "courier_guy" || s.cancelledAt || !(s.trackingReference || s.waybill)) return [];
  const all = list(s.shipments).map(([, m]) => m.trackingReference || m.waybill).filter(Boolean);
  return [...new Set(all.length ? all : [s.trackingReference || s.waybill])];
}

/**
 * Put an order on the queue. A refund stop (refund: true) is refreshed on every tick and pauses when nothing asks for it (refundStops);
 * a Shopify cancel replaces it and never changes. keep: what is queued stays as it is (Jamie's log could not be read).
 */
export async function requestStop(db, path, id, why, at, { askedAt = null, tell = false, refund = false, keep = false, paid = false } = {}) {
  await db.ref(`${path}/${id}`).transaction((cur) => (cur && (!cur.refund || keep) ? cur : {
    why, at: cur?.at ?? at, ...(askedAt ? { askedAt } : {}), ...(tell ? { tell } : {}), ...(refund ? { refund } : {}), ...(paid ? { paid } : {}),
    ...(cur?.tries ? { tries: cur.tries } : {}), ...(cur?.error ? { error: cur.error } : {}),
  }));
}

/** Orders whose whole parcel is being refunded. `cases` = rows of { orderKey, lineIndex, amountCents, itemsPaidCents, askedAt }. */
export async function refundStops({ db, get, path, cases, now }) {
  const by = new Map();
  for (const c of cases) if (/^\d+$/.test(String(c.orderKey || ""))) by.set(String(c.orderKey), [...(by.get(String(c.orderKey)) || []), c]);
  const wanted = new Set();
  for (const [id, mine] of by) {
    // Small reads first: the whole order is read only when its refunds could cover the parcel and it was never stopped.
    if (!(await get(`online_orders/${id}/shipping/waybill`)) || await get(`online_orders/${id}/shipping/stop/state`)) continue;
    const packedLines = await get(`online_orders/${id}/packedLines`);
    if (packedLines && !refundCoversParcel({ packedLines }, mine)) continue;
    const order = await get(`online_orders/${id}`);
    if (order?.status !== "packed" || order.shipping?.stop || !(liveWaybills(order).length || order.shipping?.sharedParcel) || !refundCoversParcel(order, mine)) continue;
    if (!(Number(order.shipping.bookedAt) >= REFUND_RULE_FROM)) continue;
    wanted.add(id);
    await requestStop(db, path, id, "everything in its parcel has been refunded", now, { askedAt: Math.max(...mine.map((c) => Number(c.askedAt) || 0)), refund: true, keep: !!cases.partial, paid: mine.every((c) => c.state !== "EXECUTING") });
  }
  // Queued on an earlier tick and not asked for now ("just send it", or the refund is being judged again): it waits, see
  // PAUSE_MS. Never when Jamie's records could not be read. Asked for again: requestStop writes it without the pause.
  if (cases.partial) return;
  for (const [id, entry] of Object.entries((await get(path)) || {})) if (entry.refund && !entry.pausedAt && !wanted.has(id)) await db.ref(`${path}/${id}/pausedAt`).set(now);
}

// Over for good: nothing left to stop. Anything else that was collected is still with the courier.
const OVER = /^(delivered|returned-to-sender|returned$|cancell?ed)/;
/** Where one waybill is: "uncollected" | "moving" | "over" | "unknown" (Courier Guy did not say). Pure. */
export function waybillState(s, askedAt = 0) {
  const st = String(s?.status || "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (!st) return "unknown";
  if (OVER.test(st)) return "over";
  if (!s.shipment_collected_date) return "uncollected";
  return Date.parse(s.shipment_collected_date) < askedAt ? "over" : "moving"; // a refund asked for once it was on its way is an ordinary return
}

const mailFor = (order, stop) => stop.state === "shared"
  ? { subject: `#${order.orderNumber}: cancelled, but it is in one parcel with #${(stop.others || []).join(", #")}`,
    text: `Order #${order.orderNumber} must not go out (${stop.why}), but it is packed in ONE parcel with #${(stop.others || []).join(", #")} (waybill ${(stop.waybills || []).join(", ") || "none"}).\n\nNo courier booking was cancelled, because the other order still ships. ${stop.moving ? `Courier Guy has ALREADY COLLECTED the parcel: ask them to stop it, or get #${order.orderNumber}'s items back from the customer.` : `Take #${order.orderNumber}'s items out of the parcel before it goes.`}` }
  : stop.state === "cancelled"
  ? { subject: `#${order.orderNumber}: courier booking cancelled, the customer cancelled the order`,
    text: `The customer of order #${order.orderNumber} cancelled the whole order in the chat, so its courier booking (${stop.waybills.join(", ")}) was cancelled before collection.\n\nWhat was on that booking is on hold: keep it away from the courier. This did not refund anything or message the customer.` }
  : stop.state === "review"
  ? { subject: `#${order.orderNumber}: packed and on hold, its cancellation no longer stands`,
    text: `Order #${order.orderNumber} was put on hold because ${stop.why}. That no longer stands in Jamie's records.\n\nCourier booking: ${(stop.waybills || []).join(", ") || "none live"}. The parcel stays on hold until someone lifts it:\nnode scripts/online-orders/courier-hold.mjs ${order.orderNumber} --clear --commit` }
  : stop.state === "collected"
  ? { subject: `#${order.orderNumber}: cancelled, but the courier already has the parcel`,
    text: `Order #${order.orderNumber} must not go out (${stop.why}), but Courier Guy has already collected it.\n\nWaybill: ${stop.waybills.join(", ")}\n\nIt can't be cancelled any more. Ask Courier Guy to stop it and send it back.` }
  : { subject: `#${order.orderNumber}: cancelled, but its courier booking could not be cancelled`,
    text: `Order #${order.orderNumber} must not go out (${stop.why}), but its courier booking ${stop.waybills.join(", ")} could not be cancelled after ${MAX_TRIES} tries.\n\nKeep the parcel away from the courier.\n\nLast answer: ${stop.error}` };

/** One order on the queue. → true when it needs nothing more. */
async function workOne({ db, get, path, client, send, now, log, cancel }, id, entry, fail) {
  const at = `online_orders/${id}`;
  let order = await get(at);
  if (!order || order.status !== "packed") return true; // not packed: the cancel itself released it, and nothing was booked
  const done = async (stop) => {
    await db.ref(`${at}/shipping/stop`).set({ at: now, why: entry.why, ...stop });
    // Off the packing list only once nothing can leave: paid back AND no live waybill (cancelled, or never booked). A
    // parcel whose waybill is still live, or with the courier, keeps its card on the till.
    if (entry.refund && entry.paid && ["cancelled", "held"].includes(stop.state)) await db.ref(`${at}/courierHold/refunded`).set(true);
    if (!stop.mail) return true;
    await send(mailFor(order, { why: entry.why, ...stop })); // a failed email throws: sent on the next tick, from the record
    await db.ref(`${at}/shipping/stop/mailedAt`).set(now);
    return true;
  };
  const hold = () => db.ref(at).transaction((o) => (o == null ? null : holdOrder(o, { note: `Cancelled: ${entry.why}. Do not hand to the courier.`, now }) ?? undefined));
  const old = order.shipping?.stop;
  if (old) {
    if (old.mail && !old.mailedAt) { await send(mailFor(order, old)); await db.ref(`${at}/shipping/stop/mailedAt`).set(now); }
    return true;
  }
  if (entry.pausedAt) {
    if (now - Number(entry.pausedAt) < PAUSE_MS) return false;
    if (!String(order.courierHold?.note || "").startsWith("Cancelled: ")) return true; // it was never held: it ships as usual
    return done({ state: "review", waybills: liveWaybills(order), mail: true });
  }
  // ORDERS SHIPPING TOGETHER (shipGroup.mjs): the parcel carries the others' goods too, so their booking is never
  // cancelled or held for one of them. "shared" takes this order out of the parcel and Junid is told to take its items out.
  if (groupIds(order).length) {
    const rest = [];
    for (const oid of groupIds(order)) if (oid !== String(id)) { const o = await get(`online_orders/${oid}`); if (o) rest.push({ id: oid, order: o }); }
    const others = rest.filter((m) => !isOutOfParcel(m.order)).map((m) => m.order.orderNumber);
    if (others.length) {
      if (!liveWaybills(order).length && !order.shipping?.sharedParcel) await hold();
      const waybill = order.shipping?.waybill;
      let where = "unknown";
      if (waybill) { try { where = waybillState(((await client.trackShipment(waybill))?.shipments || [])[0], Number(entry.askedAt) || 0); } catch { /* not said: the ordinary warning */ } }
      if (where === "over") return done({ state: "over" }); // delivered or back: an ordinary refund
      return done({ state: "shared", waybills: [waybill].filter(Boolean), others, mail: true, ...(where === "moving" ? { moving: true } : {}) });
    }
    // The last one out, and another order holds the booking: that order goes back on the queue and it is cancelled there.
    const booker = liveWaybills(order).length ? null : rest.find((m) => liveWaybills(m.order).length);
    if (booker) {
      await db.ref(`online_orders/${booker.id}/shipping/stop`).set(null);
      await requestStop(db, path, booker.id, entry.why, now, { askedAt: entry.askedAt, tell: true });
      return done({ state: "shared", others: [] }); // out of the parcel, so the holder sees nobody left
    }
  }
  const refs = liveWaybills(order), where = {};
  for (const w of refs) {
    try { where[w] = waybillState(((await client.trackShipment(w))?.shipments || [])[0], Number(entry.askedAt) || 0); }
    catch { where[w] = "unknown"; }
  }
  const of = (s) => refs.filter((w) => where[w] === s);
  if (refs.length && of("over").length === refs.length) return done({ state: "over" }); // delivered or back: an ordinary refund
  if (!refs.length && order.fulfilState === "done") return done({ state: "none" }); // collected in the shop, or the customer's own courier
  // Its booking's answer was lost: unknownBooking.mjs finds the shipment (or books once more), and it is cancelled then. A hold would hide it from that check.
  if (!refs.length && order.shipping?.courierBooking?.state === "unknown") {
    if (now - Number(entry.at) < LOST_MS) return false;
    await hold();
    return done({ state: "failed", waybills: ["(not known)"], error: "the booking's answer was lost and Courier Guy has not shown it", mail: true });
  }
  // The hold comes before anything that can fail: no new booking, and the till says "do not hand to the courier".
  await hold();
  if (!refs.length) return done({ state: "held" });
  const open = of("uncollected");
  try {
    if (of("unknown").length) throw new Error("Courier Guy did not say where the parcel is");
    if (open.length === refs.length) {
      order = await get(at);
      const r = await cancel({ ...order, key: id }, { db, client, log, now: () => now });
      if (r?.dryRun) { log(`  · #${order.orderNumber}: courier switch is off, waybill not cancelled yet`); return false; }
    } else if (open.length) {
      if (!(await readLive(db))) { log(`  · #${order.orderNumber}: courier switch is off, waybill not cancelled yet`); return false; }
      for (const w of open) await client.cancelShipment(w);
      await db.ref(`${at}/shipping/cancel`).set({ state: "partial", at: now, cancelled: open });
    }
  } catch (e) {
    const tries = (Number(entry.tries) || 0) + 1, error = String(e?.message || e).slice(0, 200);
    log(`  ✗ #${order.orderNumber}: waybill not cancelled (${error}), try ${tries}`);
    if (tries >= MAX_TRIES) return done({ state: "failed", waybills: refs, error, mail: true });
    await fail({ tries, error });
    return false;
  }
  if (open.length) log(`  − #${order.orderNumber}: cancelled, waybill ${open.join("+")} cancelled with it`);
  const moving = of("moving");
  if (!moving.length) return done({ state: "cancelled", waybills: open, ...(entry.tell ? { mail: true } : {}) });
  log(`  ‼ #${order.orderNumber}: cancelled but already collected (${moving.join("+")}), Junid is emailed`);
  return done({ state: "collected", waybills: moving, mail: true });
}

/**
 * Work the queue. lock(id) → token | null, unlock(id, token): the ship lock, so a booking under way finishes first.
 * One order that fails never stops the next; an entry stays until its order needs nothing more.
 */
export async function workStops({ db, get, path, client, lock, unlock, send, now, log = () => {}, cancel = cancelShipment }) {
  for (const [id, entry] of Object.entries((await get(path)) || {})) {
    let token = null;
    try {
      token = await lock(id);
      if (!token) continue;
      const fin = await workOne({ db, get, path, client, send, now, log, cancel }, id, entry, (p) => db.ref(`${path}/${id}`).update(p));
      if (fin) await db.ref(`${path}/${id}`).set(null);
    } catch (e) {
      log(`  ✗ stop ${id}: ${String(e?.message || e)}, tried again next tick`);
    } finally {
      if (token) await unlock(id, token).catch(() => {});
    }
  }
}

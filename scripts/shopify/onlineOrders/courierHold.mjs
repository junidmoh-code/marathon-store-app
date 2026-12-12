// A stopped order: online_orders/{id}/courierHold { at, note, before }. On a packed one fulfilState becomes "courier_hold",
// which the pack screen follows and the ship pass never takes up; fulfil/state keeps what Shopify was told.
export const COURIER_HOLD = "courier_hold";
export const isHeld = (o) => !!o?.courierHold;
const CLOSED = new Set(["cancelled", "closed"]);

/** → the held order | null (nothing to change). Pure. */
export function holdOrder(o, { note = "", now, refunded = false }) {
  if (!o || isHeld(o) || CLOSED.has(o.status)) return null;
  const packed = o.status === "packed";
  return { ...o, courierHold: { at: now, ...(note ? { note } : {}), ...(refunded ? { refunded: true } : {}), ...(packed && o.fulfilState ? { before: o.fulfilState } : {}), ...(packed && o.shipping?.waybill ? { waybill: o.shipping.waybill } : {}) }, ...(packed ? { fulfilState: COURIER_HOLD } : {}) };
}

/** The hold lifted, the courier step as it was before. → the order | null. Pure. */
export function liftHold(o) {
  if (!isHeld(o)) return null;
  const { courierHold, ...rest } = o;
  const before = courierHold.before || "done";
  return o.fulfilState === COURIER_HOLD ? { ...rest, fulfilState: before, ...(o.fulfil ? { fulfil: { ...o.fulfil, state: before } } : {}) } : rest;
}

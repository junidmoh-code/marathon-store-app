// ─── WHICH ORDERS A TV BOARD SHOWS ────────────────────────────────────────────
// Every TV board — Marathon's (#tv), Concrete's (?section=1#tv) and the in-app
// DISPLAY role — draws its orders through tvBoardOrders, called once in App.jsx
// TvWithAutoCollect. That one call feeds the columns, the timers AND the pickup
// voice, so an order dropped here is neither shown nor spoken.
//
// WEBSITE ORDERS ARE ON NO TV BOARD (Junid, 30 Nov 2026). This replaces the
// deliberate keep in sharedOrders.boardShowsOrder for the TV boards only:
// hub screens, the Orders card, Display Checks' website strip, packing and
// every other surface still show website orders exactly as before — none of
// them call this.
//
// A website order is known by its STRUCTURE, never by the name "Shopify":
//   1. channel "online" — set at creation on every website hub order since the
//      first one (scripts/shopify/onlineOrders/orderModel.mjs hubOrderRecord,
//      #777, 21 Oct 2026); it is the only writer of website orders;
//   2. onlineOrderId — the Shopify order it belongs to (same record);
//   3. fallback for an odd older row missing both: its key IS a website code
//      (three letters A–Z without I/O, then nothing or "-…": "KQZ", "KQZ-2").
//      Walk-in orders are digits ("071") or a store prefix + digits ("P001"),
//      laybys are "L-45" — none of them can look like a code.
import { keyInTvOnlineOrdersRange } from "./tvOrdersRange";
import { boardShowsOrder } from "./sharedOrders";

export function isWebsiteOrder(o) {
  if (!o || typeof o !== "object") return false;
  if (o.channel === "online") return true;
  if (o.onlineOrderId != null && o.onlineOrderId !== "") return true;
  return o.id != null && keyInTvOnlineOrdersRange(o.id);
}

/**
 * The orders a board for `section` shows: customer orders only — no shop
 * refill carts ("Shop Refill" rows share /orders), no website orders — and
 * only its own division's (boardShowsOrder).
 */
export function tvBoardOrders(orders, network, section) {
  return (orders || []).filter((o) => o
    && o.customerName !== "Shop Refill"
    && !isWebsiteOrder(o)
    && boardShowsOrder(network, section, o));
}

// The board's look follows its division: Section 1 (Concrete + Pine) is the
// Concrete board; everything else is Marathon's.
export function tvDivisionForSection(section) {
  return Number(section) === 1 ? "concrete" : "marathon";
}

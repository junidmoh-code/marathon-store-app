// ─── "ITEM FOUND" on a website-order line — the pure half (Junid, 17 Dec 2026, S90-PACKFIX) ───────────────
// Yusuf has the item in his hands but the packing list says it is unavailable / not found (order #3054 sat 10 days). One tap
// on that line (the POS packing list) asks functions/onlineItemFound to make it a line like any other that is in the packer's
// hands: green, in the basket, packable and bookable.
//
// WHAT IT UNDOES, and how it stays safe:
//   • ONE atomic claim per line: the line flips in a single transaction on the order that also checks the order is still open,
//     not being packed, and the line still is what the packer looked at. A double tap, a second tablet, or a tap while the Pack
//     or a search is being written meets the claim (or the pack's) and is answered "already" / refused in plain words.
//   • THE STOCK PUT-BACK happens AT MOST ONCE: its movement ids are fixed by the order, line and what was written down, the
//     writers skip an id they have seen, and the claim records each step so a retry resumes instead of repeating.
//   • THE SEARCH ELSEWHERE (the escalation request, the hub orders still incoming, the open strip entry) is cancelled for THIS
//     line only, by the Mac mini's next tick (scripts/shopify/onlineOrders/itemFoundCleanup.mjs); the claim records what to cancel.
//   • A settled line (refunded, credited, replaced and paid, shipped, packed) is never reopened.
"use strict";

const OPEN_STATUSES = Object.freeze(["new", "picking", "ready", "needs_attention"]);
// The lines the button is for: the item "is not there" (or the chain gave up), or it is still being looked for elsewhere.
const FOUND_STATUSES = Object.freeze(["unavailable", "not_found", "no_stock", "resolving"]);
const PACKING_LOC = "marathon-pe";
const SAFE_KEY = /^[A-Za-z0-9_-]+$/;
const isSafeKey = (s) => SAFE_KEY.test(String(s ?? ""));
const keySafe = (s) => String(s ?? "").replace(/[^A-Za-z0-9_-]/g, "_");

const linesOf = (order) => (Array.isArray(order?.lines) ? order.lines : Object.values(order?.lines || {}));
const lineAt = (order, i) => {
  const l = Array.isArray(order?.lines) ? order.lines[i] : order?.lines?.[String(i)];
  return l && typeof l === "object" ? l : null;
};

/** The id of this claim: fixed by order + line + route generation + product + size, so a repeat finds the same claim. */
function foundId(orderKey, lineIndex, line) {
  return `if_${keySafe(orderKey)}_l${Number(lineIndex)}_g${Number(line?.routeGen) || 0}_${keySafe(line?.pid)}_${keySafe(line?.sizeKey ?? "_")}`;
}

const requestsFor = (order, key, lineIndex) => Object.entries(order?.[key] || {}).filter(([, r]) => r && typeof r === "object" && Number(r.lineIndex) === Number(lineIndex));

/**
 * Why line i cannot be marked found right now, in plain words for the packer — null when it can. PURE.
 * { already: true } when this very line was already claimed found (a double tap / second tablet): not a refusal.
 */
function cannotFind(order, orderKey, lineIndex, line) {
  if (!order) return { why: "That order could not be found." };
  // Claimed already (a double tap, a second tablet, or a retry after a failed stock step): never a refusal — even once the order is packed,
  // so the put-back a failed first run left pending can still be finished.
  if (line?.itemFound && line.itemFound.rid === foundId(orderKey, lineIndex, line)) return { already: true };
  if (!OPEN_STATUSES.includes(order.status)) return { why: order.status === "packed" ? "This order is already packed." : "This order is not open any more." };
  if (order.pack || order.packClaim) return { why: "This order is being packed right now." };
  if (!line || !line.pid) return { why: "That line is not on the order any more." };
  if (line.reship) return { why: "That item was already sold in the first parcel." };
  const st = line.source?.status ?? null;
  if (st === "resolved") return { why: "This line is already settled — refunded or credited." };
  if (st === "moved") return { why: "This item already ships in a follow-up parcel." };
  if (st === "cancelled") return { why: "This line was cancelled." };
  if (!FOUND_STATUSES.includes(st)) return { why: st === "handed" ? "This line is already with you." : "This line is not marked unavailable." };
  // The customer chose a replacement, or money was recorded on the line: settled, never reopened.
  if (line.swappedFrom) return { why: "The customer already chose a replacement for this line." };
  if (line.resolution?.outcome || line.resolution?.money) return { why: "A refund, credit or replacement is already recorded on this line." };
  if (line.escalationOverride && !line.escalationOverride.appliedAt) return { why: "Junid's decision on this line is still being applied." };
  if (requestsFor(order, "swapRequests", lineIndex).some(([, r]) => r.state === "pending" || r.state === "applying")) return { why: "A replacement is being put on this line — wait a minute." };
  // A request the Mac mini is working on this very minute cannot be taken out from under it.
  for (const key of ["orderNowRequests", "agentRepicks"]) {
    if (requestsFor(order, key, lineIndex).some(([, r]) => r.state === "applying")) return { why: "A search for it is being set up right now — try again in a minute." };
  }
  // Jamie holds a dearer replacement the customer has been sent a payment link for: shipping the original now would leave that link live.
  const js = Array.isArray(order.jimmyStatus) ? order.jimmyStatus : Object.values(order.jimmyStatus || {});
  if (js.some((r) => r && r.pid === line.pid && r.state === "awaiting_payment" && Number(r.diffCents) > 0)) return { why: "The customer has been sent a payment link for a replacement. Wait for the answer, or ask Junid." };
  for (const [, r] of requestsFor(order, "unavailableRequests", lineIndex)) {
    if (r.state === "pending" || r.state === "committing" || r.state === "stuck") return { why: "It is still being recorded as not available — try again in a minute." };
    if (r.state === "committed" && r.reason === "damaged") return { why: "It was marked damaged, so it is not shipped. Ask Junid." };
  }
  return null;
}

/**
 * Where the piece goes back and what to put back. PURE.
 *   writeDowns   { [loc]: row } the /online_writedowns rows read for this product + size (row.orderId / row.line say whose)
 *   committed    the committed "not here" unavailable request for this line, or null
 *   ledgerHas    (movementId) → true when the ledger holds that movement (proof the count really was written down)
 * → { loc, restore: null | { kind: "writedown", loc } | { kind: "unavailable", loc, movementId, rid, gen } , why }
 * `loc` is where packing will deduct the one piece: where it was written down, else where the line came from, else Marathon PE.
 */
function stockPlan({ orderKey, lineIndex, line, writeDowns = {}, committed = null, ledgerHas = () => false }) {
  // 1. A website not-found wrote this shelf down for THIS line: that is the proof, and that shelf is where the piece goes back.
  for (const [loc, row] of Object.entries(writeDowns || {})) {
    if (row && row.mvId && String(row.orderId) === String(orderKey) && Number(row.line) === Number(lineIndex)) return { loc, restore: { kind: "writedown", loc, expectMvId: row.mvId }, why: "the shelf that was written down for this line" };
  }
  // 2. The packer's "Not here" mark wrote the source's count down by one (an adjustment out): put exactly that back.
  if (committed && committed.reason === "not_here" && committed.steps?.stock?.state === "done") {
    const mv = (committed.steps.stock.movements || []).find((m) => m && m.type === "adjustment" && m.from && !m.to);
    if (mv && mv.id && ledgerHas(mv.id)) return { loc: mv.from, restore: { kind: "unavailable", loc: mv.from, movementId: `item_found_${keySafe(orderKey)}_${committed.rid}_g${Number(committed.gen) || 1}`, rid: committed.rid, gen: Number(committed.gen) || 1, undoes: mv.id }, why: "the count the Not here mark wrote down" };
  }
  // 3. No write-down can be proven: no count changes. The piece is at the place the line was sent to, else here at Marathon PE.
  // (Not the place the line is being SEARCHED at now: the piece is in the packer's hands at Marathon PE.)
  return { loc: line?.unavailable?.fromSource?.locationId || PACKING_LOC, restore: null, why: "no write-down to put back" };
}

/**
 * The line after Item found: in the packer's hands, off the search, nothing left asking the customer. PURE.
 * `prev` is what it was, kept on the line (itemFound) so the Mac mini can cancel exactly that search and the story reads back.
 */
function foundLine(line, { rid, now, by, plan }) {
  const { escalation, awaitingCustomer, source, ...rest } = line;
  const conv = rest.resolution?.conversation;
  const resolution = conv && conv.state !== "closed"
    ? { ...rest.resolution, conversation: { ...conv, state: "closed", closedAt: now, closedBy: "item_found" } } : rest.resolution;
  return {
    ...rest,
    ...(resolution ? { resolution } : {}),
    source: { locationId: plan.loc, status: "handed", handedAt: now, handedBy: by.uid, foundVia: "item_found" },
    itemFound: {
      rid, at: now, by: { uid: by.uid, name: by.name || null }, loc: plan.loc,
      prevStatus: source?.status ?? null,
      prevSource: source || null,
      prevEscalation: escalation || null,
      prevAwaiting: awaitingCustomer || null,
      // The put-back is decided ONCE, here: a retry or a second caller runs exactly this directive (movement ids fixed), never a new plan.
      stock: plan.restore ? { state: "pending", ...plan.restore } : { state: "none", why: plan.why },
      cleanup: { state: "pending" },
    },
  };
}

/** The order after Item found: the line, its basket tick (the packer holds it), and this line's not-yet-started searches cancelled. PURE. */
function foundOrder(order, lineIndex, { rid, now, by, plan }) {
  const line = lineAt(order, lineIndex);
  const lines = Array.isArray(order.lines) ? order.lines.slice() : { ...order.lines };
  lines[Array.isArray(lines) ? lineIndex : String(lineIndex)] = foundLine(line, { rid, now, by, plan });
  const setAt = (box, v) => { const c = Array.isArray(box) ? box.slice() : { ...(box || {}) }; while (Array.isArray(c) && c.length < lineIndex) c.push(null); c[Array.isArray(c) ? lineIndex : String(lineIndex)] = v; return c; };
  const cancelled = (requests) => {
    if (!requests) return requests;
    const out = {};
    for (const [k, r] of Object.entries(requests)) {
      out[k] = r && typeof r === "object" && Number(r.lineIndex) === Number(lineIndex) && r.state === "pending"
        ? { ...r, state: "cancelled", cancelledAt: now, cancelledBy: "item_found" } : r;
    }
    return out;
  };
  const next = { ...order, lines, basket: setAt(order.basket, true), basketBy: setAt(order.basketBy, { at: now, method: "manual", name: by.name || null, reason: "tap", uid: by.uid }), updatedAt: now };
  if (order.orderNowRequests) next.orderNowRequests = cancelled(order.orderNowRequests);
  if (order.agentRepicks) next.agentRepicks = cancelled(order.agentRepicks);
  return next;
}

module.exports = { OPEN_STATUSES, FOUND_STATUSES, PACKING_LOC, isSafeKey, keySafe, linesOf, lineAt, foundId, cannotFind, stockPlan, foundLine, foundOrder };

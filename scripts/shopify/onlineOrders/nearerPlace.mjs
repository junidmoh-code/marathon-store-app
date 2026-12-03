// ── ORDER FROM A NEARER PLACE (Junid, 3 Dec 2026) ────────────────────────────
// "When a website line is waiting on Central and another location shows that
// size in stock, request it from the nearest one first, automatically; if they
// reject, go back to Central."
//
// Central is the chain's last stop: a piece found there rides the next morning
// stock run. A line routed to Central stays there even when stock lands at a
// hub or a shop afterwards. Each keep tick this looks at every line WAITING ON
// CENTRAL (source central / "display": Central has not tapped Found) with the
// very reads a new order's routing uses (availabilityFor: the cells, minus
// other website orders' holds, minus shelves that rejected a pick and have not
// moved since). When a place on the line's own chain shows the whole line
// free, it raises ONE request for the existing re-pick (agentRepick.mjs):
//
//   /online_orders/{id}/agentRepicks/nearer_{lineIndex}_{routeGen} =
//       { lineIndex, expectPid, expectSizeKey, expectStatus: "display", expectRouteGen,
//         exclude: [central], by: "nearer", at, state: "pending" }
//
// A shelf that REJECTED this line before is counted out by its shelf hold (the
// routing's own rule) for as long as it has not moved since; a delivery there
// afterwards is new stock and may be asked.
//
// "Nearest" is the chain's own order (routing.mjs chainOrder): the hubs first
// for sneakers, Marathon PE first for everything else, trusted shelves before
// doubtful ones. The same tick applies it; the keep pass then raises the pick
// at that place and moves the hold there, so the piece is blocked from sale at
// that ONE place and Central's is free again.
//
// ONCE PER LINE. The moved line is stamped `nearerAsk`; this module never asks
// for a line that carries one. If the place rejects, chainMove.mjs sends the
// line straight back to Central, where it then stays until Central answers or
// a person uses the POS Order button (by "order-button", written by the POS).
//
// IT RAISES NO STOCK REQUEST AND MOVES NO STOCK. Stock deducts only at the Pack.
// Switch: /config/onlineOrders/routing/nearerOff === true turns the automatic
// ask off (the POS button still works).
import { ONLINE_ORDERS_PATH, LINE_STATUS, orderLabel } from "../../../src/utils/onlineOrders.js";
import { linesOf } from "./orderModel.mjs";
import { REPICK, REPICK_PATH, NEARER_BY, waitsOnCentral, repickBlocker, planRepick } from "./agentRepick.mjs";
import { CHAIN_CONFIG_PATH, transientRefusal } from "./chainMove.mjs";

export const nearerKey = (i, gen) => `nearer_${i}_${Number(gen) || 0}`;
/** May the poller ask a nearer place for this line by itself? Waiting on Central, and never asked away before. PURE. */
export const mayAskNearer = (line) => !!line?.pid && !!line.sizeKey && waitsOnCentral(line) && !!line.source.entryKey && !line.nearerAsk;

/**
 * Raise the ask for every line of this order waiting on Central that a nearer
 * place can give in full. → true when a request was raised (the caller applies
 * it in this tick with applyAgentRepicks).
 *   helpers  { availabilityFor } — poll.mjs's own
 */
export async function raiseNearerAsks(ctx, id, order, helpers) {
  if (!ctx.enabled || ctx.nearerOff === true) return false;
  if (!order || order.packClaim || order.pack) return false;
  const lines = linesOf(order);
  if (!lines.some(mayAskNearer)) return false;
  if (ctx.nearerOff === undefined) {
    try { ctx.nearerOff = (await ctx.get(`${CHAIN_CONFIG_PATH}/nearerOff`)) === true; } catch { ctx.nearerOff = false; }
    if (ctx.nearerOff) return false;
  }
  const reqs = order[REPICK_PATH] && typeof order[REPICK_PATH] === "object" ? order[REPICK_PATH] : {};
  let raised = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!mayAskNearer(line)) continue;
    const gen = Number(line.routeGen) || 0;
    const rid = nearerKey(i, gen);
    const had = reqs[rid];
    // One ask per route generation; one that found nothing, or was refused for a moment, may be asked again.
    if (had && had.state !== REPICK.NOT_IN_STOCK && !transientRefusal(had)) continue;
    const req = {
      lineIndex: i, expectPid: String(line.pid), expectSizeKey: String(line.sizeKey), expectStatus: LINE_STATUS.DISPLAY, expectRouteGen: gen,
      exclude: ["central"], by: NEARER_BY, at: ctx.now, state: REPICK.PENDING,
      evidence: { why: "waiting on Central while a nearer place shows the size" },
    };
    if (repickBlocker({ line, req, enabled: ctx.enabled, order, i })) continue;
    const key = `${line.pid}|${line.sizeKey}`;
    const ownOther = {};
    lines.forEach((l, k) => {
      if (k === i || !l?.pid || !l.source?.locationId || `${l.pid}|${l.sizeKey}` !== key) return;
      if (![LINE_STATUS.PICK, LINE_STATUS.DISPLAY, LINE_STATUS.HANDED].includes(l.source.status)) return;
      (ownOther[key] ||= {})[l.source.locationId] = ((ownOther[key] || {})[l.source.locationId] || 0) + (Number(l.qty) || 0);
    });
    const available = (await helpers.availabilityFor(ctx, id, [{ pid: line.pid, sizeKey: line.sizeKey }], ownOther))[key] || {};
    const plan = planRepick({ line, available, exclude: req.exclude, risk: ctx.shelfRisk?.[key] || {}, central: false });
    if (!plan.pieces.length) continue;
    const res = await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${id}/${REPICK_PATH}/${rid}`).transaction((cur) => {
      if (cur == null) return req;
      return cur.state === REPICK.NOT_IN_STOCK || transientRefusal(cur) ? req : undefined;
    });
    if (res.committed) {
      raised = true;
      ctx.summary.nearerAsked = (ctx.summary.nearerAsked || 0) + 1;
      ctx.log?.(`  → ${orderLabel(order)} line ${i + 1}: waiting on Central, ${plan.pieces[0].locationId} shows it — asking there first`);
    }
  }
  return raised;
}

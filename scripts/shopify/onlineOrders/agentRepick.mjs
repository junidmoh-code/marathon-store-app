// ── The order agent's RE-PICK, applied on the Mac mini (Junid, 14 Nov 2026) ──
// A website line a place could not produce — Not found at a shop, Out of stock
// at a hub, or a held unit a walk-in sale took (needs_attention) — waits at that
// status until a person taps "Order it now" (Junid's 1 Nov rule: the scan is the
// only requester, so nothing is raised for it). The order agent
// (scripts/online/order-agent.mjs) looks at those lines every 15 minutes; when
// another place on the line's EXISTING route has a free unit it asks this tick
// to put the line on that place's pick:
//
//   /online_orders/{id}/agentRepicks/{lineIndex}_{routeGen}_{hourSlot} =
//     { lineIndex, expectPid, expectSizeKey, expectStatus, expectRouteGen,
//       exclude: [locationId…], by: "order-agent", at, state: "pending", evidence }
//     → "ordered"      { routedTo, checked, answeredAt }
//     → "not_in_stock" { checked, answeredAt }   the line is left as it is
//     → "refused"      { why, answeredAt }
//
// HOW IT DIFFERS FROM "Order it now". Order it now sends the line to `reroute`,
// which rebuilds it from the ORIGINAL Shopify item — on a line the customer
// swapped that would quietly undo the swap, so Order it now refuses swapped
// lines and they stayed red for good (#2085, 12 Nov: the G-Star tee XXL the
// customer chose was sold to a walk-in; a fresh XXL landed at Marathon PE at
// 12:55 and the line still waited). A re-pick KEEPS THE LINE'S ITEM (pid and
// size as they stand) and only moves its `source` to the first place on the
// route with a free unit — the very availability a new order's routing reads
// (availabilityFor: the cells minus what OTHER website orders hold there),
// minus the places in `exclude` (the place that just said it cannot find it,
// unless stock reached it since — the agent decides that and says why in
// `evidence`). The keep pass that follows raises the pick exactly as for a new
// line: a hub order per unit at a hub, a strip entry at a shop, and the hold.
//
// NEVER TWICE, NEVER A REQUEST. A line with an escalation, an open customer
// conversation, money on it, a pick already open, or any part in the basket is
// refused. Nothing here raises, changes or cancels a stock or refill request;
// nothing moves stock (stock deducts only at the Pack); no policy is read or
// written. The routing order is routing.mjs's, unchanged.
import { ONLINE_ORDERS_PATH, LINE_STATUS, orderLabel } from "../../../src/utils/onlineOrders.js";
import { linesOf } from "./orderModel.mjs";
import { waitMoneyStop } from "../../lib/order-money.mjs";
import { isHeld } from "./courierHold.mjs";
import { routeLines, routeFor, chainOrder } from "./routing.mjs";
import { clearAttentionIfSettled, PLACE } from "./orderNowRequests.mjs";

export const REPICK = Object.freeze({ PENDING: "pending", APPLYING: "applying", ORDERED: "ordered", NOT_IN_STOCK: "not_in_stock", REFUSED: "refused" });
export const REPICK_PATH = "agentRepicks";
export const STUCK_REPICK_MS = 5 * 60 * 1000;
/** The agent's ask for a waiting line stands this long (S179): refunds and stock were looked at when it asked. */
export const WAIT_ASK_MS = 30 * 60 * 1000;
// The statuses a place gave when it could not produce the line. Only these are re-picked.
export const REPICK_LINE = Object.freeze([LINE_STATUS.NOT_FOUND, LINE_STATUS.NO_STOCK, LINE_STATUS.NEEDS_ATTENTION]);
// OTHER LOCATIONS BEFORE ALTERNATIVES (Junid, 20 Nov 2026): Jamie (src/jimmy/relocateFirst.js in the DM agent) asks for a
// line the packer marked Not available / Damaged on the POS (source.status "unavailable", the POS's `unavailable` record,
// escalation phase "unavailable") to be picked again at another place on its route. Only a request from Jamie's relocate
// may move such a line, and only before the customer is asked about it (the usual blockers below still apply). The unit
// that failed was written off or flagged for a recount by the POS, so the basket tick and code confirmations of the dead
// unit are cleared when the line moves; nothing a hub already sent can be "sent twice" (that unit is the failed one).
export const RELOCATE_BY = "jamie-relocate";
// THE CHAIN MOVE (Junid, 24 Nov 2026 — chainMove.mjs): the poller itself raises the same request the moment a place
// rejects a line, `by: "chain"`. On a line the packer marked Not here / Damaged it moves exactly as Jamie's relocate does.
export const CHAIN_BY = "chain";
// THE LAST CHECK (Junid, 4 Dec 2026, 13:15: "where a customer has paid and we have the goods, we ship"). The item came in again
// after the customer was offered something else and before they answered: it is picked after all, instead of credited. Moves a
// packer-marked line as Jamie's relocate does, and is the only request that may do so while Jamie waits for the customer's
// answer. A customer who already chose, or a line with money, a decision or a conversation on it, is refused as always.
export const LAST_CHECK_BY = "last-check";
// ORDER FROM A NEARER PLACE (Junid, 3 Dec 2026 — nearerPlace.mjs). A line WAITING ON CENTRAL (routed there as the last
// stop, Central has not tapped Found) may be moved to a place nearer the packing table that shows the size:
//   by "nearer"        the poller itself, once per line, to the first such place in the chain's own order;
//   by "order-button"  Junid or Yusuf on the POS line, to the ONE place they chose (`to`). Their say outranks a shelf
//                      hold, as "Order it now" does. On a line a place failed it works too (the usual statuses).
// The move is the re-pick below, unchanged: the line keeps its item, its hold follows it to that ONE place (so the piece
// is blocked from sale only there), and nothing is deducted before the Pack. A line moved off Central is stamped
// `nearerAsk`; if the place asked rejects it, the chain move sends it straight back to Central (chainMove.mjs).
export const NEARER_BY = "nearer";
export const ORDER_BY = "order-button";
const CENTRAL_LOC = "central";
export const asksNearer = (req) => req?.by === NEARER_BY || req?.by === ORDER_BY;
/** The line waits on Central: routed there, not yet found by Central staff. PURE. */
export const waitsOnCentral = (line) => line?.source?.locationId === CENTRAL_LOC && line.source.status === LINE_STATUS.DISPLAY;
const RELOCATE_PHASES = new Set(["unavailable", "resolved", "done"]);
const relocates = (req) => [RELOCATE_BY, CHAIN_BY, LAST_CHECK_BY].includes(req?.by);
const isRelocate = (req, line) => relocates(req) && line?.source?.status === LINE_STATUS.UNAVAILABLE;

const clean = (v) => JSON.parse(JSON.stringify(v ?? null));
const place = (loc) => PLACE[loc] || loc;
const CUSTOMER_STATES = new Set(["waiting_reply", "no_answer", "not_contacted", "unreachable"]);

/**
 * The customer told Jamie they will wait for THIS item (jimmyStatus state "chose" about the line's own product and
 * size): an `unavailable` line parked for that wait may go on a pick the moment a place has it. PURE.
 */
export function customerChoseToWait(order, i, line) {
  const all = order?.jimmyStatus;
  const rec = all && typeof all === "object" ? all[i] ?? all[String(i)] : null;
  if (!rec || typeof rec !== "object" || rec.state !== "chose") return false;
  if (!rec.pid || String(rec.pid) !== String(line?.pid)) return false;
  if (rec.size != null && line?.size != null && String(rec.size) !== String(line.size)) return false;
  return /\bwhen it arrives\b|\bwait/i.test(String(rec.next || "")) || /\bwait\b/i.test(String(rec.customerSaid?.text || ""));
}

/** Why line `line` cannot be re-picked, or null. PURE. */
export function repickBlocker({ line, req, enabled, order = null, i = Number(req?.lineIndex) }) {
  if (!enabled) return "the website-order feeds are switched off, so no pick can be raised";
  if (order?.packClaim || order?.pack) return "the order is being packed";
  if (!line?.pid) return "the line is gone or not linked to a product";
  // A line waiting for stock never goes to picking on a held order (S179): somebody stopped it, often for a refund.
  if (req?.by === "order-agent" && isHeld(order) && customerChoseToWait(order, i, line)) return "the order is on hold";
  // Asked for a customer waiting for stock: they must still be waiting at the moment the pick is written (this runs again
  // inside the transaction), not turned to a refund or another item while the shelves were read.
  if (req?.evidence?.waiting) {
    if (isHeld(order)) return "the order is on hold";
    const rec = order?.jimmyStatus?.[i] ?? order?.jimmyStatus?.[String(i)];
    if (rec?.state !== "chose") return "the customer no longer waits for this item";
  }
  if (line.reship) return "the line is a re-sent item already sold (a second parcel)";
  if (String(line.pid) !== String(req?.expectPid ?? "") || String(line.sizeKey ?? "") !== String(req?.expectSizeKey ?? "")) return "the line changed since the agent looked (another item or size)";
  if ((Number(line.routeGen) || 0) !== (Number(req?.expectRouteGen) || 0)) return "the line was routed again since the agent looked";
  const st = line.source?.status;
  if (req?.expectStatus && st !== req.expectStatus) return `the line is "${st || "unknown"}" now, not "${req.expectStatus}"`;
  const relocate = isRelocate(req, line);
  // A line of several units: part may be packed, so a relocate of the whole line could send extras (architect review M3).
  if (relocate && Math.max(1, Number(line.qty) || 1) > 1) return "a line of several units needs a person";
  const offCentral = asksNearer(req) && waitsOnCentral(line);
  if (req?.by === NEARER_BY && !offCentral) return "the line is not waiting on Central any more";
  // Once per line, whoever wrote the request (nearerPlace.mjs raises none for such a line).
  if (req?.by === NEARER_BY && line.nearerAsk) return "a nearer place was already asked for this line once";
  if (req?.by === ORDER_BY) {
    const to = String(req.to || "");
    if (!routeFor(!!line.isFootwear).some((s) => s.locationId === to)) return `"${to || "no place"}" is not a place this line can be picked at`;
    if (to === line.source?.locationId && offCentral) return `the line is already at ${place(to)}`;
  }
  if (!offCentral && !REPICK_LINE.includes(st) && !(st === LINE_STATUS.UNAVAILABLE && (relocate || customerChoseToWait(order, i, line)))) return `the line is "${st || "unknown"}", not one a place failed`;
  if (line.escalation && !(relocates(req) && RELOCATE_PHASES.has(String(line.escalation.phase || "")))) return "the line has an escalation under way";
  if (line.awaitingCustomer || line.resolution?.conversation) return "the customer is being asked about this line";
  if (line.escalationOverride && !line.escalationOverride.appliedAt) return "Junid's decision on this line is still being applied";
  if (["unavailable", "resolved"].includes(line.escalationOverride?.kind)) return `Junid decided this line (${line.escalationOverride.kind})`;
  const rec = order?.jimmyStatus && typeof order.jimmyStatus === "object" ? order.jimmyStatus[i] ?? order.jimmyStatus[String(i)] : null;
  if (rec && !(req?.by === LAST_CHECK_BY && isRelocate(req, line)) && CUSTOMER_STATES.has(String(rec.state)) && (!rec.pid || String(rec.pid) === String(line.pid))) return "Jamie is waiting on the customer about this line";
  if (line.resolution?.money) return "money is recorded on this line";
  const outcome = line.resolution?.outcome?.kind;
  if (outcome && outcome !== "swap") return `the line was settled (${outcome})`;
  const codes = Array.isArray(line.source?.orderKeys) ? line.source.orderKeys : [];
  if (!relocate && (order?.basket?.[i] || codes.some((c) => order?.codesIn?.[c] === true))) return "part of this line is already in the basket";
  return null;
}

/**
 * The place a re-pick goes to, from the free units and the exclusions. PURE.
 * → { pieces, routedQty, checked }  (pieces in route order; one place for the whole line or nothing)
 */
export function planRepick({ line, available, exclude = [], risk = {}, central = true, only = null, onlyWhy = null }) {
  const qty = Math.max(1, Number(line?.qty) || 1);
  const key = `${line.pid}|${line.sizeKey}`;
  const free = { ...(available || {}) };
  const isFootwear = !!line.isFootwear;
  // `only`: the ONE place a person chose (the POS Order button). Every other place is skipped, whatever it shows.
  if (only) exclude = [...new Set([...(exclude || []).filter((l) => l !== only), ...routeFor(isFootwear).map((s) => s.locationId).filter((l) => l !== only)])];
  for (const loc of exclude || []) free[loc] = 0;
  const checked = { free: routeFor(isFootwear).map((s) => ({ loc: s.locationId, free: Math.max(0, Number(free[s.locationId]) || 0), excluded: (exclude || []).includes(s.locationId) || undefined, risky: risk?.[s.locationId]?.risky || undefined })) };
  // ONE place for the whole line: a split would turn one line into several and a
  // half-sent line reads as handed one unit short. A split needs a person.
  // The order is routing's own: trusted shelves, then doubtful ones, Central last.
  const step = chainOrder(isFootwear, only ? {} : risk, { central: central || only === CENTRAL_LOC }).find((s) => (Number(free[s.locationId]) || 0) >= qty);
  if (!step) {
    const pieces = routeLines([{ key, qty, isFootwear }], { [key]: free })[0] || [];
    return { pieces: [], routedQty: pieces.filter((p) => p.locationId).reduce((s, p) => s + p.qty, 0), checked };
  }
  const why = only ? (onlyWhy || "chosen by hand") : step.pass === "central" ? "last stop: no shop or hub left on the chain shows it" : step.pass === "risky" ? `only place left on the chain with it; its count is doubtful (${(risk?.[step.locationId]?.why || []).join(", ")})` : "next place on the chain with it";
  return { pieces: [{ qty, locationId: step.locationId, status: step.status, why }], routedQty: qty, checked };
}

export function describeRepickChecked(checked) {
  return (checked?.free || []).map((c) => `${place(c.loc)}: ${c.excluded ? "skipped" : `${c.free} free`}`).join(", ") || "nowhere to check";
}

/**
 * Apply every pending re-pick on this order. → true when a line moved (the
 * caller re-reads before keeping the order).
 *   helpers  { availabilityFor, cancelLine } — poll.mjs's own
 */
export async function applyAgentRepicks(ctx, id, order, helpers) {
  const reqs = Object.entries(order?.[REPICK_PATH] || {})
    .filter(([, r]) => r && (r.state === REPICK.PENDING || (r.state === REPICK.APPLYING && ctx.now - Number(r.claimedAt) >= STUCK_REPICK_MS)))
    .sort((a, b) => Number(a[1].at) - Number(b[1].at));
  let moved = false;
  for (const [rid, req] of reqs) {
    const path = `${ONLINE_ORDERS_PATH}/${id}/${REPICK_PATH}/${rid}`;
    const claim = await ctx.db.ref(path).transaction((cur) => {
      if (cur == null) return null;
      const stuck = cur.state === REPICK.APPLYING && ctx.now - Number(cur.claimedAt) >= STUCK_REPICK_MS;
      if (cur.state !== REPICK.PENDING && !stuck) return undefined;
      return { ...cur, state: REPICK.APPLYING, claimedAt: ctx.now };
    });
    if (!claim.committed || !claim.snapshot.val()) continue;
    const answer = async (patch) => {
      await ctx.db.ref(path).update(clean({ ...patch, answeredAt: ctx.now }));
      ctx.log(`  ${patch.state === REPICK.ORDERED ? "✓" : "·"} ${orderLabel(order)} line ${Number(req.lineIndex) + 1}: agent re-pick → ${patch.state}${patch.routedTo ? ` at ${place(patch.routedTo)}` : ""}${patch.why ? `: ${patch.why}` : ""}${patch.checked ? ` [${describeRepickChecked(patch.checked)}]` : ""}`);
    };
    try {
      const i = Number(req.lineIndex);
      const fresh = await ctx.get(`${ONLINE_ORDERS_PATH}/${id}`);
      const line = linesOf(fresh)[i];
      // RESUME: the line already moved for THIS request; finish the cancel of the old entry.
      if (line?.repick?.rid === rid) {
        if (!line.repick.cancelledAt && line.repick.old) {
          await helpers.cancelLine({ source: line.repick.old });
          await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${id}/lines/${i}/repick/cancelledAt`).set(ctx.now);
        }
        await clearAttentionIfSettled(ctx, id);
        await answer({ state: REPICK.ORDERED, routedTo: line.source?.locationId || null, resumed: true });
        moved = true; continue;
      }
      const blocked = repickBlocker({ line, req, enabled: ctx.enabled, order: fresh, i });
      if (blocked) { await answer({ state: REPICK.REFUSED, why: blocked }); continue; }
      // For a customer waiting for stock: still waiting, asked just now, and no money going back.
      if (req.evidence?.waiting) {
        const rec = fresh.jimmyStatus?.[i];
        const stop = ctx.now - Number(req.at) > WAIT_ASK_MS ? "asked too long ago; the agent looks again" : await waitMoneyStop(ctx.moneyRecords, fresh, i);
        if (stop) { await answer({ state: REPICK.REFUSED, why: stop }); continue; }
      }
      // A hub already SENT a unit of this line: a fresh pick would bring it twice. Not for a relocate: the sent unit is the
      // one the packer found missing or damaged (its source is kept on line.unavailable.fromSource, not line.source).
      for (const k of isRelocate(req, line) ? [] : Array.isArray(line.source?.orderKeys) ? line.source.orderKeys : []) {
        const rec = await ctx.get(`orders/${k}`);
        if (rec && rec.channel === "online" && String(rec.onlineOrderId) === String(id) && Number(rec.onlineLineIndex) === i && (rec.status === "ready" || rec.status === "collected" || rec.sentSize != null)) {
          await answer({ state: REPICK.REFUSED, why: `${place(rec.hub) || "a hub"} already sent a unit of this line (${k})` });
          throw Object.assign(new Error("sent"), { answered: true });
        }
      }
      const key = `${line.pid}|${line.sizeKey}`;
      const ownOther = {};
      linesOf(fresh).forEach((l, k) => {
        if (k === i || !l?.pid || !l.source?.locationId || `${l.pid}|${l.sizeKey}` !== key) return;
        if (![LINE_STATUS.PICK, LINE_STATUS.DISPLAY, LINE_STATUS.HANDED].includes(l.source.status)) return;
        (ownOther[key] ||= {})[l.source.locationId] = ((ownOther[key] || {})[l.source.locationId] || 0) + (Number(l.qty) || 0);
      });
      const byHand = req.by === ORDER_BY;
      const offCentral = asksNearer(req) && waitsOnCentral(line);
      // A person's choice outranks a shelf hold stamped before it (the "Order it now" rule).
      const available = (await helpers.availabilityFor(ctx, id, [{ pid: line.pid, sizeKey: line.sizeKey }], ownOther, byHand ? { trustBefore: ctx.now } : undefined))[key] || {};
      const exclude = Array.isArray(req.exclude) ? req.exclude.map(String) : [];
      const who = req.byUser?.name ? String(req.byUser.name).slice(0, 60) : "a person";
      const plan = planRepick({ line, available, exclude: byHand ? [] : exclude, risk: ctx.shelfRisk?.[key] || {}, central: ctx.routing?.central !== false && req.by !== NEARER_BY, ...(byHand ? { only: String(req.to), onlyWhy: `chosen by ${who} on the POS` } : {}) });
      if (!plan.pieces.length) {
        await answer({ state: REPICK.NOT_IN_STOCK, checked: plan.checked, ...(plan.routedQty > 0 ? { why: "only part of the line is free in one place; a split needs a person" } : {}) });
        continue;
      }
      const to = plan.pieces[0];
      // CENTRAL'S ENTRY IS TAKEN OFF ITS LIST FIRST, in one transaction on the entry (architect review of PR #1065, 1-2):
      // only an entry still OPEN can be taken. If Central tapped Found a moment ago the entry is closed, this fails and
      // the line stays with Central, so the piece is never picked at two places. A restart finds the entry it took
      // itself (movedRid) and carries on; a move that is then refused opens the entry again.
      const centralEntry = offCentral ? line.source?.entryKey || null : null;
      if (offCentral) {
        const took = centralEntry ? await ctx.db.ref(centralEntry).transaction((cur) => {
          if (cur == null) return null;
          if (cur.status === "completed" && cur.movedRid === rid) return cur;
          if (cur.status !== "open") return undefined;
          return { ...cur, status: "completed", result: "cancelled", completedAt: ctx.now, completedSaDate: ctx.saDate ? ctx.saDate(ctx.now) : null, completedBy: { name: "Website order asked at a nearer place" }, movedRid: rid };
        }) : null;
        if (!took?.committed || !took.snapshot.val()) { await answer({ state: REPICK.REFUSED, why: "Central has already answered this line, or it is not on Central's list" }); continue; }
      }
      const reopenCentral = async () => {
        if (!centralEntry) return;
        await ctx.db.ref(centralEntry).transaction((cur) => {
          if (cur == null) return null;
          if (cur.status !== "completed" || cur.movedRid !== rid) return undefined;
          const { result: _r, completedAt: _a, completedSaDate: _d, completedBy: _b, movedRid: _m, ...rest } = cur;
          return { ...rest, status: "open" };
        });
      };
      const old = clean({ status: line.source?.status ?? null, locationId: line.source?.locationId ?? null, entryKey: line.source?.entryKey ?? null, orderKeys: line.source?.orderKeys ?? null });
      // The old place's entry goes FIRST (a walk-in override leaves one open; a not-found strip entry is already
      // closed): a hub unit sent in the meantime comes back as "sent" and the re-pick stops, so a second unit is
      // never picked while the first is on its way. Cancelling a dead entry of a failed line changes nothing else.
      // A line still waiting on Central is not a failed line: its strip entry is taken just below, by its own transaction.
      if (!offCentral && (old.entryKey || old.orderKeys)) {
        const sent = (await helpers.cancelLine({ source: old })) || [];
        if (sent.length) { await answer({ state: REPICK.REFUSED, why: `${place(sent[0].hub) || "a hub"} already sent a unit of this line (${sent.map((x) => x.key).join(", ")})` }); continue; }
      }
      // ONE transaction on the order: the line, the basket, the till's code confirmations and the pack claim as they
      // are NOW (a packer may have scanned it in, or started packing, since the order was read).
      let landedLine = null;
      const landed = await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${id}`).transaction((curOrder) => {
        if (curOrder == null) return null; // the SDK's cold-cache pass: never abort on it
        const lines = linesOf(curOrder);
        const cur = lines[i];
        if (!cur || repickBlocker({ line: cur, req, enabled: true, order: curOrder, i })) return undefined;
        // routeGen + 1: the new strip entry / hub codes are this generation's own,
        // never a completed entry or a used code of the old one.
        landedLine = clean({
          ...cur,
          routeGen: (Number(cur.routeGen) || 0) + 1,
          repickCount: (Number(cur.repickCount) || 0) + 1,
          // Every place that failed this line, kept across re-picks (the agent skips them unless stock arrives there
          // after their failure). A walk-in sale is not a place failing.
          failedPlaces: { ...(cur.failedPlaces || {}), ...(old.locationId && !offCentral && old.status !== LINE_STATUS.NEEDS_ATTENTION ? { [old.locationId]: Number(req.evidence?.failed?.since) || ctx.now } : {}) },
          source: { status: to.status, locationId: to.locationId, ...(to.why ? { why: to.why } : {}), ...(old.locationId && old.locationId !== to.locationId ? { movedFrom: old.locationId } : {}) },
          // Asked at a nearer place instead of Central: one rejection there sends it back to Central (chainMove.mjs),
          // and the poller does not ask a nearer place by itself a second time.
          ...(offCentral ? { nearerAsk: { gen: (Number(cur.routeGen) || 0) + 1, from: CENTRAL_LOC, to: to.locationId, at: ctx.now, by: req.by, ...(byHand && req.byUser ? { byUser: req.byUser } : {}) } } : {}),
          repick: { rid, at: Number(req.at) || ctx.now, appliedAt: ctx.now, cancelledAt: ctx.now, by: req.by || "order-agent", from: { status: old.status, locationId: old.locationId }, to: to.locationId, old, exclude },
        });
        const nextLines = Array.isArray(curOrder.lines) ? [...curOrder.lines] : { ...curOrder.lines };
        nextLines[i] = landedLine;
        if (isRelocate(req, cur)) {
          // The dead unit's basket tick and code confirmations go with it; the escalation the POS closed is cleared so the
          // new pick is an ordinary line again (the POS's record stays on line.unavailable / unavailableRequests).
          const was = cur.unavailable?.fromSource || {};
          const deadCodes = Array.isArray(was.orderKeys) ? was.orderKeys : [];
          landedLine.escalation = null;
          landedLine.relocatedFrom = clean({ status: LINE_STATUS.UNAVAILABLE, reason: cur.unavailable?.reason ?? null, from: was.locationId ?? null, at: ctx.now });
          if (cur.unavailable?.reason === "not_here" && was.locationId) landedLine.failedPlaces = { ...(landedLine.failedPlaces || {}), [was.locationId]: Number(cur.unavailable?.at) || ctx.now };
          const copy = (v) => (Array.isArray(v) ? v.slice() : v && typeof v === "object" ? { ...v } : v);
          const basket = copy(curOrder.basket);
          if (basket && typeof basket === "object" && basket[i] != null) { if (Array.isArray(basket)) basket[i] = null; else delete basket[i]; }
          const codesIn = copy(curOrder.codesIn);
          if (codesIn && typeof codesIn === "object") for (const c of deadCodes) delete codesIn[c];
          const next = { ...curOrder, lines: nextLines };
          if (basket !== undefined) next.basket = basket;
          if (codesIn !== undefined) next.codesIn = codesIn;
          return next;
        }
        return { ...curOrder, lines: nextLines };
      });
      if (!landed.committed || !landed.snapshot.val() || !landedLine) { await reopenCentral(); await answer({ state: REPICK.REFUSED, why: "the line changed, was scanned in or is being packed; not re-picked", checked: plan.checked }); continue; }
      moved = true;
      // After the commit nothing can undo the move: a failure below leaves the request "applying" and the RESUME
      // branch finishes it once it is stale (never "refused" over a line that did move).
      try {
        await clearAttentionIfSettled(ctx, id);
        await answer({ state: REPICK.ORDERED, routedTo: to.locationId, checked: plan.checked });
      } catch (e) {
        ctx.summary?.errors?.push(`${id} agent re-pick ${rid} (after the move): ${String(e?.message || e)}`);
      }
      continue;
    } catch (e) {
      if (e?.answered) continue;
      ctx.summary?.errors?.push(`${id} agent re-pick ${rid}: ${String(e?.message || e)}`);
      await answer({ state: REPICK.REFUSED, why: `failed: ${String(e?.message || e).slice(0, 200)}` }).catch(() => {});
    }
  }
  return moved;
}

// ── The order agent: one run (Junid's brief, 14 Nov 2026) ──────────────────
// Every open website order (indexed status queries, never a whole node) is judged (judge.mjs) and each red one is
// pushed one step toward "ready to pack":
//   close_refund  → escalationOverride "resolved" on the line (the store app's own Settings path; the poller cancels
//                   the pick and hold). Only on Shopify's refund record for that line item.
//   repick        → /online_orders/{id}/agentRepicks/{rid} (the poller applies it: agentRepick.mjs)
//   chase         → a row in Jamie's jamie_chase_requests (Jamie follows up / sends the link / offers alternatives
//                   through its own paced paths; the row's id makes it once per order line per SAST day)
//   nudge         → a web push to the place's assigned staff (push_hub_audience, mute veto): hubs, and the shops
//                   once Junid switches their staff on (Order Alerts card); "nobody assigned" is retried next day
//   escalate      → one Jamie-app case to Junid (a chase row of kind junid_escalation)
// Every order it checked gets `agent` {at, group, reason, actions, note} (the POS card's "last run" line), every
// action a log row with its evidence under online_order_agent/log/{day}. At the first run from 18:00 the day's summary
// goes to Junid in the Jamie app.
//
// NEVER: a stock or refill request created, changed or cancelled; a policy value read or written; a stock movement.
import { judgeOrder, linesOf, lineIsHere, jamieRecord, choseToWait, PLACE } from "./judge.mjs";
import { isReturnOnlyLine, isReturnOnlyOrder } from "../../../src/utils/onlineOrders.js";
import { dayKey, hhmm, sast, SUMMARY_HOUR } from "./hours.mjs";
import { CELL_HOLDS_PATH, cellHeld, readPickableRules } from "../../shopify/pickableStock.mjs";
import { refundOnRecord } from "../../lib/order-money.mjs";
import { readHoldsCell } from "../../shopify/onlineOrders/holdsCell.mjs";

/** Junid's quiet rule (26 Nov 2026): the day's summary is not sent to Jamie. */
export const DAILY_SUMMARY_TO_JAMIE = false;

export const AGENT_ROOT = "online_order_agent";
export const MAX_NUDGES_PER_RUN = 5;
export const MAX_ESCALATIONS_PER_RUN = 3;
export const STAMP_EVERY_MS = 30 * 60e3;
export const FOLLOW_UP_GAP_MS = 20 * 3600e3;
export const PAYMENT_LINK_MAX_DAYS = 5;

/**
 * Which lines Shopify's refunds fully cover. A Shopify line item split over several app lines (PE ×1, Hub 2 ×1)
 * shares one line-item id: refunded units are allocated to its lines in index order, and only a line whose whole
 * quantity is covered counts (architect review). → { [lineIndex]: { at, cents } }. PURE.
 */
export function refundCoverage(order, refunds) {
  const out = {};
  if (!refunds?.byLine) return out;
  const groups = {};
  for (const [i, l] of linesOf(order)) {
    const tail = String(l?.shopifyLineItemId || "").split("/").pop();
    if (tail) (groups[tail] ||= []).push([i, l]);
  }
  for (const [tail, members] of Object.entries(groups)) {
    const r = refunds.byLine[tail];
    if (!r) continue;
    let left = num(r.qty);
    const unit = num(r.qty) > 0 ? num(r.cents) / num(r.qty) : 0;
    // Lines already off the parcel take their units first (they were the ones refunded before).
    const ordered = [...members].sort((a, b) => (OFF_PARCEL.has(b[1]?.source?.status) ? 1 : 0) - (OFF_PARCEL.has(a[1]?.source?.status) ? 1 : 0) || a[0] - b[0]);
    for (const [i, l] of ordered) {
      const q = Math.max(1, num(l?.qty) || 1);
      if (left >= q) { left -= q; if (!OFF_PARCEL.has(l?.source?.status)) out[i] = { at: r.at, cents: Math.round(unit * q) }; } else break;
    }
  }
  return out;
}
/** The newest re-pick request the agent made for line i (any route generation). PURE. */
export function lastRepickFor(order, i) {
  let best = null;
  for (const r of Object.values(order?.agentRepicks || {})) if (r && Number(r.lineIndex) === i && (!best || num(r.at) > num(best.at))) best = r;
  return best;
}
export const OPEN_STATUSES = Object.freeze(["new", "picking", "ready", "needs_attention"]);
export const ROUTED = Object.freeze(["hub1", "hub2", "hub3", "marathon-pe", "trophy", "concrete", "marathon-pine"]);
const OFF_PARCEL = new Set(["resolved", "moved", "cancelled"]);
const place = (loc) => PLACE[loc] || loc;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const clean = (v) => JSON.parse(JSON.stringify(v ?? null));
const labelOf = (o, id) => o?.shopifyName || (o?.orderNumber ? `#${o.orderNumber}` : String(id));
const safeKey = (s) => String(s).replace(/[.#$/[\]]/g, "_");

async function get(db, path) { const s = await db.ref(path).get(); return s.val(); }

/** Open orders through the status index, one query per status. */
export async function readOpenOrders(db) {
  const out = {};
  for (const st of OPEN_STATUSES) {
    const snap = await db.ref("online_orders").orderByChild("status").equalTo(st).get();
    for (const [k, v] of Object.entries(snap.val() || {})) if (v && typeof v === "object") out[k] = v;
  }
  return out;
}

/** Does the customer wait for the item of some line of this order? PURE. */
export const hasWaitingLine = (order) => linesOf(order).some(([i, l]) => !OFF_PARCEL.has(l?.source?.status) && choseToWait(jamieRecord(order, i, l)));
/**
 * Orders with a waiting line first, oldest first (Junid, 29 Dec 2026): when stock arrives, the customer who has waited
 * longest gets it. Every other order after them, in the order they were read. PURE.
 */
export function waitingFirst(orders) {
  const all = Object.entries(orders);
  const age = ([id, o]) => num(o.createdAt) || num(o.ingestedAt) || num(id);
  const waiting = all.filter(([, o]) => hasWaitingLine(o)).sort((a, b) => age(a) - age(b));
  const first = new Set(waiting.map(([id]) => id));
  return [...waiting, ...all.filter(([id]) => !first.has(id))];
}
/** How often the agent itself already asked for this line in this route generation. PURE. */
export const waitTriesFor = (order, i, line) => Object.values(order?.agentRepicks || {}).filter((r) => r && r.by === "order-agent" && Number(r.lineIndex) === i && num(r.expectRouteGen) === num(line?.routeGen)).length;
/** Money back, or wanted back, for a waiting line: plain words | null | undefined when it could not be read. */
async function moneyBackFor(moneyRecords, order, i, line, refunds) {
  if (!moneyRecords || !refunds || refunds.missing) return undefined;
  if (refunds.cancelledAt) return "the order is cancelled on Shopify";
  if (["REFUNDED", "VOIDED"].includes(String(refunds.financial))) return "the order is refunded on Shopify";
  if (refunds.unnamed) return "Shopify shows a refund that names no item";
  if (refunds.byLine?.[String(line?.shopifyLineItemId || "").split("/").pop()]) return "Shopify shows a refund for this item";
  const records = await moneyRecords(order.orderNumber || String(order.shopifyName || "").replace(/\D/g, ""));
  return records?.readable ? refundOnRecord(records, i, { wish: true }) : undefined;
}

const stockKey = (line) => (line?.sizeKey != null ? String(line.sizeKey) : null);

/** Free units at each routed place for one line (cells minus OTHER website orders' holds minus this order's other lines). */
async function lineFacts(db, id, order, i, line) {
  const facts = { free: {}, stockAt: {}, central: 0, sinceMs: 0 };
  const sk = stockKey(line);
  if (line?.pid && sk != null) {
    // Exact cells, read side by side: the holds row, each routed place, Central.
    // …and the shelf holds for this size (pickableStock.mjs): a place that
    // rejected a website pick and has not moved since is not a place to re-pick
    // at — the same picture the poller's router has, so the agent never asks for
    // a re-pick the poller would answer "not in stock".
    const [holdsRaw, centralCell, shelfHolds, rules, ...cells] = await Promise.all([
      readHoldsCell((p) => get(db, p), line.pid, sk), // website + store customer-order holds (S76)
      get(db, `stock/central/${line.pid}/${sk}`),
      get(db, `${CELL_HOLDS_PATH}/${line.pid}/${sk}`).catch(() => null),
      readPickableRules((p) => get(db, p)),
      ...ROUTED.map((loc) => get(db, `stock/${loc}/${line.pid}/${sk}`)),
    ]);
    const holds = holdsRaw || {};
    for (const [n, loc] of ROUTED.entries()) {
      const cell = cells[n];
      const qty = cellHeld(shelfHolds, loc, cell, rules) ? 0 : num(cell?.qty);
      let held = 0;
      for (const [oid, row] of Object.entries(holds)) if (oid !== String(id) && row && typeof row === "object") held += num(row.locs?.[loc]);
      facts.free[loc] = Math.max(0, qty - held);
      if (cell) facts.stockAt[loc] = { qty, updatedAtMs: Date.parse(cell.updatedAt) || num(cell.updatedAt), lastType: cell.lastType || null };
    }
    // This order's other lines of the same item already take units where they are routed.
    for (const [k, l] of linesOf(order)) {
      if (k === i || l?.pid !== line.pid || String(l?.sizeKey) !== sk || !l.source?.locationId) continue;
      if (!["pick", "display", "handed"].includes(l.source.status)) continue;
      facts.free[l.source.locationId] = Math.max(0, num(facts.free[l.source.locationId]) - num(l.qty || 1));
    }
    // CENTRAL IS THE LAST STOP OF THE CHAIN (Junid, 24 Nov 2026): once Central itself said Not found (its shelf is held)
    // or the poller stamped the chain as run out for this route, "coming from Central" is no longer true of this line.
    const chainOut = !!line.chain && num(line.chain.gen) === num(line.routeGen); // "nowhere" or "blocked": either way Central is not bringing it
    facts.central = chainOut || cellHeld(shelfHolds, "central", centralCell, rules) ? 0 : num(centralCell?.qty);
  }
  const st = line?.source?.status;
  if ((st === "pick" || st === "display") && line.source?.entryKey) {
    if (String(line.source.entryKey).startsWith("displayChecks_active/")) facts.sinceMs = num(await get(db, `${line.source.entryKey}/createdAt`));
    else if (String(line.source.entryKey).startsWith("orders/")) facts.sinceMs = Date.parse(await get(db, `${line.source.entryKey}/createdAt`)) || 0;
  }
  return facts;
}

const REFUNDS_Q = `query($id: ID!) { order(id: $id) { id cancelledAt displayFinancialStatus refunds { createdAt totalRefundedSet { shopMoney { amount } } refundLineItems(first: 100) { nodes { quantity restockType lineItem { id } subtotalSet { shopMoney { amount } } } } } } }`;
/**
 * A line REMOVED IN A SHOPIFY ORDER EDIT is not a refund. Shopify records the removal as a refund of R0 whose line has
 * restockType CANCEL and still carries the line's full subtotal. Read as a refund it closed the replacement line: #2204's
 * T-shirt and #2292's trainer came off the pack list as "refunded R350 / R700" and the rest shipped without them
 * (20 Nov 2026). Only a refund that moved money, or a no-money record that is not a removal (Jamie's PayFast record:
 * NO_RESTOCK), counts. PURE.
 */
export const isEditRemoval = (refund, refundLine) => !(num(refund?.totalRefundedSet?.shopMoney?.amount) > 0) && String(refundLine?.restockType || "").toUpperCase() === "CANCEL";
/** Shopify's refund records per line item: { [lineItemTail]: { at, cents, qty } }, plus cancelledAt. */
export async function shopifyRefunds(graphql, gid) {
  if (!graphql || !gid) return null;
  const data = await graphql(REFUNDS_Q, { id: gid });
  const o = data?.order;
  if (!o) return { missing: true, byLine: {} };
  const byLine = {};
  // Money sent back by amount only, no item named: nobody can tell from it which line it was for.
  const unnamed = (o.refunds || []).some((r) => num(r.totalRefundedSet?.shopMoney?.amount) > 0 && !r.refundLineItems?.nodes?.length);
  for (const r of o.refunds || []) {
    const at = Date.parse(r.createdAt) || 0;
    for (const n of r.refundLineItems?.nodes || []) {
      const k = String(n.lineItem?.id || "").split("/").pop();
      if (!k || isEditRemoval(r, n)) continue;
      const prev = byLine[k] || { at: 0, cents: 0, qty: 0 };
      byLine[k] = { at: Math.max(prev.at, at), cents: prev.cents + Math.round(num(n.subtotalSet?.shopMoney?.amount) * 100), qty: prev.qty + num(n.quantity) };
    }
  }
  return { cancelledAt: o.cancelledAt || null, financial: o.displayFinancialStatus || null, byLine, ...(unnamed ? { unnamed: true } : {}) };
}

/** The note for the card: what the agent did this run, short. */
const actionWords = (a, res) => {
  if (a.type === "repick") return `re-pick at ${place(a.to)} asked`;
  if (a.type === "close_refund") return "refunded line closed";
  if (a.type === "nudge") return res?.sent ? `${place(a.location)} staff nudged` : `${place(a.location)} nudge not delivered (${res?.why || "no audience"})`;
  if (a.type === "escalate") return "Junid told";
  if (a.type === "chase") return { follow_up: "Jamie following up", no_answer_24h: "Jamie applying the 24 h rule", payment_link: "Jamie sending the payment link", alternatives_now: "Jamie offering alternatives" }[a.kind] || `Jamie: ${a.kind}`;
  return a.type;
};

/**
 * One run. deps: { db, graphql?, chase: { insert(row) → bool, todayCounts(day) → {...} }, push?: async ({hub, title, body, tag}) → {sent, why},
 *   moneyRecords?: async (orderNumber) → order-money.mjs records (without it no waiting line is picked),
 *   now: number, commit: boolean, log }
 * → { runId, checked, green, red, incoming, actions: [...], summary? }
 */
export async function runOrderAgent(deps) {
  const { db, graphql = null, chase, push = null, moneyRecords = null, now, commit = false, log = () => {} } = deps;
  const day = dayKey(now);
  const runId = `${day}T${hhmm(now).replace(":", "")}`;
  const orders = await readOpenOrders(db);
  const result = { runId, at: now, checked: 0, green: 0, red: 0, incoming: 0, actions: [], outcomes: [] };
  const logRows = [];
  const dayOrders = (await get(db, `${AGENT_ROOT}/days/${day}/orders`)) || {};
  const budget = { nudge: MAX_NUDGES_PER_RUN, escalate: MAX_ESCALATIONS_PER_RUN };

  // The new "ask again when stock is back" (S179) can be switched off alone; everything else then runs as before.
  const waitRepickOff = (await get(db, "config/onlineOrders/waitStockRepickOff")) === true;
  // Units this run keeps for a waiting line (asked for, or kept until its next try): no other order is sent to them.
  const claimed = {};
  const claimKey = (l, loc) => `${l?.pid}|${l?.sizeKey}|${loc}`;

  for (const [id, order] of waitRepickOff ? Object.entries(orders) : waitingFirst(orders)) {
    result.checked++;
    const label = labelOf(order, id);
    const facts = { lines: {} };
    try {
      let refunds = null;
      // A returning line (store credit / refund, nothing ships) needs no facts: the judge leaves it alone.
      const needy = isReturnOnlyOrder(order) ? [] : linesOf(order).filter(([i, l]) => !OFF_PARCEL.has(l?.source?.status) && !isReturnOnlyLine(l) && !lineIsHere(order, i, l));
      if (needy.length && graphql && order.shopifyGid) {
        try { refunds = await shopifyRefunds(graphql, order.shopifyGid); } catch (e) { log(`  ! ${label}: Shopify read failed — ${String(e?.message || e).slice(0, 120)}`); }
      }
      const read = await Promise.all(needy.map(([i, l]) => lineFacts(db, id, order, i, l)));
      const covered = refundCoverage(order, refunds);
      for (const [n, [i, l]] of needy.entries()) {
        facts.lines[i] = read[n];
        if (covered[i]) facts.lines[i].shopifyRefund = covered[i];
        facts.lines[i].lastRepick = lastRepickFor(order, i);
        facts.lines[i].claimed = Object.fromEntries(ROUTED.filter((loc) => claimed[claimKey(l, loc)]).map((loc) => [loc, claimed[claimKey(l, loc)]]));
        if (choseToWait(jamieRecord(order, i, l))) {
          facts.lines[i].waitRepickOff = waitRepickOff;
          facts.lines[i].waitTries = waitTriesFor(order, i, l);
          facts.lines[i].moneyBack = await moneyBackFor(moneyRecords, order, i, l, refunds);
        }
      }
      const verdict = judgeOrder(order, facts, now);
      result[verdict.group] = (result[verdict.group] || 0) + 1;
      if (refunds?.cancelledAt) verdict.lines.push({ i: -1, why: "Cancelled on Shopify — the poller closes it" });

      const keep = (i, loc) => { const l = linesOf(order).find(([k]) => k === i)?.[1]; if (!waitRepickOff && l && loc) claimed[claimKey(l, loc)] = num(claimed[claimKey(l, loc)]) + Math.max(1, num(l.qty) || 1); };
      for (const j of verdict.lines) if (j.reserve) keep(j.i, j.reserve);
      const marks = (await get(db, `${AGENT_ROOT}/marks/${id}`)) || {};
      const done = [];
      for (const a of bundle(verdict.actions, order)) {
        // Per-run caps: the first run, or the 11:00 / 13:00 crossings, must not flood staff or Junid. The rest go next run.
        if (a.type === "nudge" && budget.nudge <= 0) continue;
        if (a.type === "escalate" && budget.escalate <= 0) continue;
        const line = linesOf(order).find(([k]) => k === a.i)?.[1];
        const rg = num(line?.routeGen);
        const res = await act({ db, chase, push, commit, now, day, id, order, label, line, a, rg, marks, log });
        if (a.type === "repick" && a.evidence?.waiting && res && (!res.skipped || res.open)) keep(a.i, a.to);
        if (!res || res.skipped) continue;
        if (a.type === "nudge") budget.nudge--;
        if (a.type === "escalate") budget.escalate--;
        done.push(actionWords(a, res));
        result.actions.push({ order: label, id, ...a, result: res });
        logRows.push(clean({ at: now, run: runId, order: label, id, line: a.i, type: a.type, kind: a.kind || null, to: a.to || a.location || null, result: res, evidence: a.evidence || null }));
      }
      const note = done.length ? done.join(" · ") : null;
      const stamp = clean({ at: now, run: runId, group: verdict.group, reason: verdict.reason, detail: verdict.detail, actions: done, note, here: verdict.here, total: verdict.total });
      const prev = dayOrders[id] || {};
      const dayRow = clean({
        label, firstSeenAt: prev.firstSeenAt || now, firstGroup: prev.firstGroup || verdict.group, group: verdict.group, reason: verdict.reason,
        greenAt: verdict.group === "green" ? prev.greenAt || (prev.group && prev.group !== "green" ? now : null) : null,
        wasRed: prev.wasRed || verdict.group === "red",
      });
      // The stamp changes the order every POS downloads: written when what it says changes, or every STAMP_EVERY_MS
      // so the card's "last run" line stays current.
      const old = order.agent || {};
      const same = old.group === stamp.group && (old.reason ?? null) === (stamp.reason ?? null) && (old.note ?? null) === (stamp.note ?? null)
        && (old.detail ?? null) === (stamp.detail ?? null) && num(old.here) === num(stamp.here) && num(old.total) === num(stamp.total);
      if (commit && (!same || !(now - num(old.at) < STAMP_EVERY_MS))) {
        // Never recreate an order deleted since it was read: the stamp lands only while the order still has a status.
        await db.ref(`online_orders/${id}`).transaction((cur) => (cur == null ? null : cur.status ? { ...cur, agent: stamp } : undefined));
      }
      if (commit) {
        await db.ref(`${AGENT_ROOT}/days/${day}/orders/${id}`).set(dayRow);
      }
      dayOrders[id] = dayRow;
      result.outcomes.push({ id, label, group: verdict.group, reason: verdict.reason, did: done, lines: verdict.lines.map((j) => ({ i: j.i, why: j.why })) });
      log(`  ${verdict.group === "green" ? "✓" : verdict.group === "incoming" ? "⏱" : "✗"} ${label}: ${verdict.reason || `all ${verdict.total} here`}${note ? ` → ${note}` : ""}`);
    } catch (e) {
      log(`  ! ${label}: ${String(e?.message || e)}`);
      result.outcomes.push({ id, label, group: "error", reason: String(e?.message || e).slice(0, 200), did: [] });
    }
  }

  // Orders seen earlier today that are no longer open: packed (shipped), cancelled or closed.
  for (const [id, row] of Object.entries(dayOrders)) {
    if (orders[id] || row.endedAs) continue;
    const st = await get(db, `online_orders/${id}/status`);
    const endedAs = st === "packed" ? "shipped" : st || "gone";
    row.endedAs = endedAs;
    if (commit) await db.ref(`${AGENT_ROOT}/days/${day}/orders/${id}/endedAs`).set(endedAs);
  }

  if (commit) {
    for (const row of logRows) await db.ref(`${AGENT_ROOT}/log/${day}`).push().set(row);
    await db.ref(`${AGENT_ROOT}/lastRun`).set(clean({ at: now, run: runId, checked: result.checked, green: result.green, red: result.red, incoming: result.incoming, actions: result.actions.length }));
  }

  if (commit && result.actions.length) {
    const tally = {};
    for (const a of result.actions) { const k = a.type === "chase" ? `chase_${a.kind}` : a.type; tally[k] = (tally[k] || 0) + 1; }
    const upd = {};
    for (const [k, n] of Object.entries(tally)) upd[`${AGENT_ROOT}/counts/${day}/${k}`] = { ".sv": { increment: n } };
    await db.ref().update(upd);
  }
  // The day's summary to Junid, once, at the first run from 18:00 (the run window goes to 18:30: two chances).
  if (sast(now).hour >= SUMMARY_HOUR) {
    const sent = await get(db, `${AGENT_ROOT}/days/${day}/summarySentAt`);
    if (!sent) {
      const text = summaryText({ day, dayOrders, orders, outcomes: result.outcomes, counts: chase?.todayCounts ? chase.todayCounts(day) : null, logToday: await get(db, `${AGENT_ROOT}/counts/${day}`) });
      result.summary = text;
      // JUNID'S QUIET RULE (26 Nov 2026): the daily summary is a pure report and
      // no longer goes to Jamie's chase queue (Junid's app/WhatsApp). The text is
      // still built and logged; flip DAILY_SUMMARY_TO_JAMIE to send it again.
      if (commit && DAILY_SUMMARY_TO_JAMIE && chase?.available !== false) {
        const id = `daily_summary:-:-:${day}`;
        const ok = chase.insert({ id, at: now, kind: "daily_summary", order_key: "-", order_number: null, line_index: null, reason: text, evidence: JSON.stringify({ day }) });
        if (ok || chase.exists?.(id)) await db.ref(`${AGENT_ROOT}/days/${day}/summarySentAt`).set(now);
      }
    }
  }
  return result;
}

/** Nudges grouped per place, escalations into one per order; every other action as it is. PURE. */
export function bundle(actions, order) {
  const lineOf = (i) => linesOf(order).find(([k]) => k === i)?.[1];
  const item = (a) => ({ i: a.i, rg: num(lineOf(a.i)?.routeGen), line: lineOf(a.i), level: a.level || "4h", evidence: a.evidence || {} });
  const out = [];
  const nudges = new Map();
  let esc = null;
  for (const a of actions) {
    if (a.type === "nudge") {
      if (!nudges.has(a.location)) { const n = { type: "nudge", location: a.location, i: a.i, items: [] }; nudges.set(a.location, n); out.push(n); }
      nudges.get(a.location).items.push(item(a));
    } else if (a.type === "escalate") {
      if (!esc) { esc = { type: "escalate", i: a.i, items: [] }; out.push(esc); }
      esc.items.push(item(a));
    } else out.push(a);
  }
  for (const n of out) if (n.items) n.evidence = n.items.map((it) => ({ line: it.i, ...it.evidence }));
  return out;
}

/** Perform one action (or, on a dry run, say what would be done). → { ...outcome } | { skipped } */
async function act({ db, chase, push, commit, now, day, id, order, label, line, a, rg, marks, log }) {
  const markKey = (k) => safeKey(`${k}_${a.i}_${rg}`);
  const mark = async (k) => { if (commit) await db.ref(`${AGENT_ROOT}/marks/${id}/${markKey(k)}`).set({ at: now, day }); };
  if (a.type === "repick") {
    const open = Object.values(order.agentRepicks || {}).some((r) => r && Number(r.lineIndex) === a.i && (r.state === "pending" || r.state === "applying"));
    if (open) return { skipped: true, open: true }; // asked already, not answered yet: that unit is spoken for
    // One try an hour per line and route generation: a refused / not-in-stock answer is asked again next hour.
    const rid = safeKey(`${a.i}_${rg}_${Math.floor(now / 3600e3)}`);
    if (order.agentRepicks?.[rid]) return { skipped: true };
    const req = clean({ lineIndex: a.i, expectPid: line?.pid, expectSizeKey: line?.sizeKey, expectStatus: line?.source?.status, expectRouteGen: rg, exclude: a.exclude || [], by: "order-agent", at: now, state: "pending", evidence: a.evidence });
    if (commit) {
      const res = await db.ref(`online_orders/${id}/agentRepicks/${rid}`).transaction((cur) => (cur == null ? req : undefined));
      if (!res.committed) return { skipped: true };
    }
    return { asked: rid, to: a.to };
  }
  if (a.type === "close_refund") {
    if (line?.escalationOverride) return { skipped: true };
    const path = `online_orders/${id}/lines/${a.i}`;
    if (commit) {
      const res = await db.ref(path).transaction((cur) => {
        if (cur == null) return null;
        if (cur.escalationOverride || cur.escalation?.request || cur.escalation?.pending || OFF_PARCEL.has(cur.source?.status) || cur.source?.status === "handed") return undefined;
        // Still the line that was judged: same item, size, route generation and swap (a swap since gets no refund close).
        if (String(cur.pid) !== String(line?.pid) || String(cur.size) !== String(line?.size) || num(cur.routeGen) !== rg || num(cur.swappedFrom?.at) !== num(line?.swappedFrom?.at)) return undefined;
        return { ...cur, escalationOverride: { kind: "resolved", by: "order-agent", at: now, why: `refunded R${Math.round(num(a.evidence?.cents) / 100)} (Shopify refund ${new Date(num(a.evidence?.refundedAt)).toISOString()})` }, resolution: { ...(cur.resolution || {}), outcome: { kind: "refund", amountCents: num(a.evidence?.cents), at: num(a.evidence?.refundedAt) || now, via: "order-agent", source: "shopify" } }, awaitingCustomer: null };
      });
      if (!res.committed) return { skipped: true };
    }
    return { closed: true };
  }
  if (a.type === "chase") {
    if (a.kind === "no_answer_24h" && marks[markKey("no_answer_24h")]) return { skipped: true };
    // Cadence bounds on top of the once-a-day id: a follow-up never within 20 h of the last one; a payment link
    // resent on at most 5 days.
    if (a.kind === "follow_up" && now - num(marks[markKey("follow_up")]?.at) < FOLLOW_UP_GAP_MS) return { skipped: true };
    if (a.kind === "payment_link" && num(marks[markKey("payment_link")]?.days) >= PAYMENT_LINK_MAX_DAYS) return { skipped: true };
    const row = { id: `${a.kind}:${id}:${a.i}:${day}`, at: now, kind: a.kind, order_key: String(id), order_number: String(order.orderNumber ?? label), line_index: a.i, reason: `${label} line ${a.i + 1} (${line?.title || line?.pid || "item"}${line?.size && line.size !== "_" ? ` ${line.size}` : ""})`, evidence: JSON.stringify(a.evidence || {}) };
    if (!commit) return { would: row.id };
    const inserted = chase.insert(row);
    if (!inserted) return { skipped: true };
    if (a.kind === "no_answer_24h") await mark("no_answer_24h");
    if (a.kind === "follow_up") await mark("follow_up");
    if (a.kind === "payment_link") await db.ref(`${AGENT_ROOT}/marks/${id}/${markKey("payment_link")}`).set({ at: now, day, days: num(marks[markKey("payment_link")]?.days) + 1 });
    return { queued: row.id };
  }
  if (a.type === "nudge") {
    // One push per place per order: every line still waiting there, each nudged once per route generation.
    const due = (a.items || []).filter((it) => { const m = marks[safeKey(`nudge_${it.i}_${it.rg}`)]; return !m || (!m.sent && m.day !== day); });
    if (!due.length) return { skipped: true };
    const what = due.map((it) => `${it.line?.title || "an item"}${it.line?.size && it.line.size !== "_" ? ` (${it.line.size})` : ""}`).join(", ");
    const title = `${label}: ${due.length === 1 ? "an item" : `${due.length} items`} still to pick`;
    const ask = a.location === "marathon-pe" ? "Please pick it for the packer." : "Please pick and send to Marathon PE.";
    const body = `${place(a.location)} — website order ${label}: ${what}, waiting ${Math.max(...due.map((it) => num(it.evidence?.tradingHours)))} trading hours. ${ask}`;
    let res = { sent: false, why: "dry run" };
    if (commit) {
      res = push ? await push({ hub: a.location, title, body, tag: `online-${id}-${a.location}` }).catch((e) => ({ sent: false, why: String(e?.message || e).slice(0, 120) })) : { sent: false, why: "no push sender" };
      // Marked only when delivered, or when it never can be (no audience / no phone): a transient failure is retried.
      // Delivered → done. Nobody assigned / no phone yet (shops until Junid switches their staff on) → tried again
      // the next day, never burned for good. A transient failure → tried again next run.
      const noOne = !res.sent && /^no (push audience|phone registered)/.test(String(res.why || ""));
      if (res.sent || noOne) for (const it of due) await db.ref(`${AGENT_ROOT}/marks/${id}/${safeKey(`nudge_${it.i}_${it.rg}`)}`).set({ at: now, day, sent: !!res.sent, why: res.why || null });
    }
    return { ...res, title, lines: due.map((it) => it.i) };
  }
  if (a.type === "escalate") {
    // One Jamie-app case per order per day, naming every line that needs Junid.
    const due = (a.items || []).filter((it) => !marks[safeKey(`escalate_${it.level}_${it.i}_${it.rg}`)]);
    if (!due.length) return { skipped: true };
    const part = (it) => {
      const where = place(it.evidence?.at);
      const item = `${it.line?.title || "an item"}${it.line?.size && it.line.size !== "_" ? ` size ${it.line.size}` : ""}`;
      return it.level === "unlinked" ? `a line is not linked to a product in the app (${it.evidence?.reason || "unknown"}); it cannot be picked until it is linked`
        : it.level === "repicks" || it.level === "refused" ? `${item}: ${where} could not produce it and the re-pick stopped (${it.evidence?.why}); please decide`
        : `${item} has waited ${it.evidence?.tradingHours} trading hours at ${where} (${marks[safeKey(`nudge_${it.i}_${it.rg}`)]?.sent ? "staff nudged at 2 h" : "staff could not be nudged: no phones registered for that place"})`;
    };
    const words = `${label}: ${due.map(part).join("; ")}. Please chase it.`;
    const row = { id: `junid_escalation:${id}:${due.map((it) => it.i).join("+")}:${day}`, at: now, kind: "junid_escalation", order_key: String(id), order_number: String(order.orderNumber ?? label), line_index: null, reason: words, evidence: JSON.stringify(due.map((it) => ({ line: it.i, level: it.level, ...it.evidence }))) };
    if (!commit) return { would: row.id, words };
    const inserted = chase.insert(row);
    // Marked only when Jamie has the row (new, or already there from an earlier run): a missing database never
    // swallows an escalation.
    if (inserted || chase.exists?.(row.id)) for (const it of due) await db.ref(`${AGENT_ROOT}/marks/${id}/${safeKey(`escalate_${it.level}_${it.i}_${it.rg}`)}`).set({ at: now, day });
    return inserted ? { queued: row.id, words, lines: due.map((it) => it.i) } : { skipped: true };
  }
  return { skipped: true };
}

/** The day's summary for Junid: turned green, shipped, chased, still red and why. */
export function summaryText({ day, dayOrders, orders, outcomes, counts, logToday }) {
  const rows = Object.values(dayOrders || {});
  const green = rows.filter((r) => r.greenAt || (r.wasRed && r.group === "green")).map((r) => r.label);
  const shipped = rows.filter((r) => r.endedAs === "shipped").map((r) => r.label);
  const reds = (outcomes || []).filter((o) => o.group === "red");
  const c = logToday || {};
  const n = (k) => num(c[k]);
  const chased = [
    n("chase_follow_up") && `${n("chase_follow_up")} customer follow-ups`,
    n("chase_no_answer_24h") && `${n("chase_no_answer_24h")} 24-hour rule`,
    n("chase_payment_link") && `${n("chase_payment_link")} payment links`,
    n("chase_alternatives_now") && `${n("chase_alternatives_now")} alternatives offered`,
    n("repick") && `${n("repick")} re-picks`,
    n("nudge") && `${n("nudge")} staff nudges`,
    n("escalate") && `${n("escalate")} sent to you`,
    n("close_refund") && `${n("close_refund")} refunded lines closed`,
  ].filter(Boolean);
  const lines = [`Website orders, ${day} (order agent)`];
  lines.push(`Turned green: ${green.length ? green.join(", ") : "none"}`);
  lines.push(`Shipped: ${shipped.length ? shipped.join(", ") : "none"}`);
  lines.push(`Chased: ${chased.length ? chased.join(", ") : "nothing needed"}`);
  if (counts && typeof counts === "object") {
    const parts = Object.entries(counts).filter(([, v]) => num(v) > 0).map(([k, v]) => `${v} ${k}`);
    if (parts.length) lines.push(`Jamie's hand-offs today: ${parts.join(", ")}`);
  }
  lines.push(`Still red (${reds.length}):${reds.length ? "" : " none"}`);
  for (const r of reds.slice(0, 25)) lines.push(`- ${r.label}: ${r.reason}`);
  if (reds.length > 25) lines.push(`- …and ${reds.length - 25} more`);
  return lines.join("\n");
}

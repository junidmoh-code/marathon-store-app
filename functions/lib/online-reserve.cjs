// ─── RESERVED FOR ONLINE: a sent website unit leaves the shelf count at once ──
// Junid, 5 Dec 2026 (S22-RESERVE): "Kids SB Dunk, policy keeps 3 pairs per size
// at the hub. A website order takes 3 pairs ... they sit in the online / packing
// area but still count as on hand at Hub 2, so staff see none, and the refill
// scan raises nothing because it thinks the hub holds 3."
//
// What this module decides, per website-order line (PURE — the I/O is in
// functions/onlineReserve/sync.cjs):
//
//   line handed (the hub's Mark as Sent, a shop's Handed over, Central's Found)
//     → RESERVE: one `online_reserve` movement takes the unit off that cell at
//       once. The unit is "reserved for online" against the order and counted
//       at NO location (the record is /online_reserved/{orderId}/{i}).
//   the packer taps Pack (it ships)
//     → just before the sale, the POS asks onlineReservePackRelease to put the
//       unit back on its shelf (`online_reserve_return`, kind "pack_release",
//       record state "released"); the pack sale's own `sold` then deducts it,
//       exactly as every sale always has — one deduction in total, and every
//       reader of the ledger (Clothing Sold, display rows, returns' proof) sees
//       an ordinary sale. A till that has not reloaded skips the release and its
//       `sold` takes the unit a second time: `online_reserve_net` gives back
//       exactly what that row took.
//   the line or order cancelled, credited, re-routed, swapped, rung by hand
//     → RETURN: one `online_reserve_return` puts the unit back on the cell it
//       came from. Nothing returns for age: there is no 7-day auto-return
//       (Junid: "not the 7 days"); old ones are LISTED for a person instead.
//   the packer marked the handed unit Damaged / Not here (POS
//     onlineLineUnavailable, which writes its own movements off the source)
//     → consumed: `online_reserve_net` gives back what those movements took
//       from the source, so the unit leaves the books once, not twice.
//
// Refill policy, targets and the refill scan are NOT touched: the scan simply
// reads the true shelf count.

const ACTOR = "system:online-reserve";
const HOLDING = new Set(["new", "picking", "ready", "needs_attention"]);
// Released for a pack that has not landed: after this long with no pack, a unit still sent is taken off again.
const PACK_GRACE_MS = 10 * 60e3;
const RETURN_STATUSES = new Set(["cancelled", "fulfilled_elsewhere", "release_requested", "closed"]);
const OVERDUE_MS = 7 * 86400e3;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const linesOf = (order) => {
  const ls = order && order.lines;
  if (Array.isArray(ls)) return ls.map((l, i) => [i, l]).filter(([, l]) => l && typeof l === "object");
  if (ls && typeof ls === "object") return Object.entries(ls).map(([k, l]) => [Number(k), l]).filter(([i, l]) => Number.isInteger(i) && l && typeof l === "object");
  return [];
};
const lineAt = (order, i) => {
  const ls = order && order.lines;
  if (!ls) return null;
  const l = Array.isArray(ls) ? ls[i] : ls[String(i)];
  return l && typeof l === "object" ? l : null;
};
const safe = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, "_");
const cellKey = (size) => {
  const s = size == null ? "" : String(size).trim();
  if (!s || s === "Free Size") return "_";
  return s.replace(/[.#$/[\]\s]/g, "_");
};
const sizeKeyOf = (l) => (typeof l.sizeKey === "string" && l.sizeKey ? l.sizeKey : cellKey(l.size));
const isReturnOnlyOrder = (order) => {
  if (order && order.exchange && typeof order.exchange === "object" && order.exchange.returnOnly) return true;
  const ls = linesOf(order).map(([, l]) => l);
  return ls.length > 0 && ls.every((l) => l.returnOnly === true);
};
const orderRef = (order, id) => (order && order.orderNumber != null && String(order.orderNumber) !== "" ? `#${order.orderNumber}` : (order && (order.shopifyName || order.ref)) || String(id));

/** The hand-over this line is on: a new hand-over (another sent, a re-route) is a new reservation. */
function handKey(l) {
  const s = l.source || {};
  return [s.handedAt || "", num(l.routeGen), l.pid, sizeKeyOf(l), s.locationId || ""].join("|");
}

/** Is this line, as it stands, a unit taken off a shelf for the order? */
function reservable(order, i, l) {
  if (!l || l.reship || l.returnOnly === true) return false;
  if (!l.pid || !(num(l.qty) > 0)) return false;
  const s = l.source || {};
  if (s.status !== "handed" || typeof s.locationId !== "string" || !s.locationId) return false;
  if (isReturnOnlyOrder(order)) return false;
  if (HOLDING.has(order.status)) return true;
  // A packed order keeps the lines it shipped without (Ship available items): such a line, once
  // sent, is a unit off a shelf for this customer too.
  if (order.status === "packed" && order.pack && order.pack.saleId && !(order.packedLines && order.packedLines[i])) return true;
  return false;
}

/** The sale line of a pack sale that carries order line i, or null. */
function saleLineFor(saleLines, i) {
  for (const li of Object.values(saleLines || {})) if (li && Number(li.onlineLineIndex) === i && !li.chargeType) return li;
  return null;
}
const soldRowId = (saleId, loc, pid, sizeKey) => `sold:${saleId}:${loc}:${pid}:${sizeKey}`;

/** Units a ledger row took off `loc` (its own before/after), never negative. */
function takenAt(row, loc) {
  if (!row || typeof row !== "object") return 0;
  const b = row.before && typeof row.before === "object" ? row.before[loc] : undefined;
  const a = row.after && typeof row.after === "object" ? row.after[loc] : undefined;
  if (typeof b === "number" && typeof a === "number") return Math.max(0, b - a);
  if (row.type === "sold" && row.from === loc) return Math.max(0, num(row.qty) - num(row.shortfall));
  return 0;
}

/** The committed packing-check record (POS onlineLineUnavailable) that ended this reservation's unit, or null. */
function unavailableFor(order, i, rec) {
  const reqs = order && order.unavailableRequests && typeof order.unavailableRequests === "object" ? order.unavailableRequests : {};
  for (const r of Object.values(reqs)) {
    if (!r || typeof r !== "object" || Number(r.lineIndex) !== i) continue;
    if (r.state !== "committed" && r.state !== "committing") continue;
    if (r.pid && r.pid !== rec.pid) continue;
    if (r.fromLoc && r.fromLoc !== rec.loc) continue;
    if (num(r.at) && num(rec.at) && num(r.at) < num(rec.at) - 5 * 60e3) continue; // marked before this reservation
    return r;
  }
  return null;
}

/**
 * PURE. What to do for one order.
 *   order     /online_orders/{id} (with `id`)
 *   recs      /online_reserved/{id} — { [lineIndex]: record }
 *   saleLines /pos/sales/{order.pack.saleId}/lineItems, or null
 *   rows      { [movementId]: ledger row | null } — rows already read; a needed row not in it is asked for
 *   on        the switch: false stops NEW reservations only (open ones still finish)
 * → { actions: [...], needRows: [ids], waiting: [lineIndex] }
 */
function planOrder({ order, recs = {}, saleLines = null, rows = {}, on = true, nowMs = Date.now() }) {
  const actions = [];
  const needRows = [];
  const waiting = [];
  const id = order && order.id;
  if (!order || !id) return { actions, needRows, waiting };
  const ref = orderRef(order, id);
  const packedSale = order.pack && order.pack.saleId ? String(order.pack.saleId) : null;
  const claim = order.packClaim && typeof order.packClaim === "object" ? order.packClaim : null;
  const packing = !packedSale && claim && claim.saleId && nowMs - num(claim.at) < PACK_GRACE_MS;
  const ask = (rid) => { if (!(rid in rows)) { needRows.push(rid); return false; } return true; };
  const reAsk = new Set(); // lines whose ended reservation may be taken off again below

  // 1. Every open reservation: still out, finished by the pack, consumed, or back to its shelf.
  const allot = new Map(); // sold row id → units of that row already given back to earlier lines
  const openIdx = Object.keys(recs || {}).map(Number).filter((i) => Number.isInteger(i)).sort((x, y) => x - y);
  for (const i of openIdx) {
    const rec = recs[i];
    if (!rec || typeof rec !== "object") continue;
    const l = lineAt(order, i);
    const inSale = !!(packedSale && order.packedLines && order.packedLines[i]);
    const endHere = (why) => actions.push({ kind: "end", i, rec, state: "returned", why });

    if (rec.state === "released") {
      // Back on its shelf for a pack. The pack sale deducted it → a sale; no pack → it may go out again.
      if (inSale) {
        // A sale only when its stock row is in: until then the unit is still on the shelf's books.
        if (!saleLines) { waiting.push(i); continue; }
        const li = saleLineFor(saleLines, i);
        if (li) {
          const to = typeof li.deductFrom === "string" && li.deductFrom ? li.deductFrom : rec.loc;
          const rid = soldRowId(packedSale, to, li.productId || rec.pid, cellKey(li.size != null ? li.size : rec.size));
          if (!ask(rid)) continue;
          if (!rows[rid]) { waiting.push(i); actions.push({ kind: "await_sold", i, rec, saleId: packedSale }); continue; }
          actions.push({ kind: "finish", i, rec, saleId: packedSale, how: "the pack sale deducted it" });
          continue;
        }
        // Packed, yet not on the sale: nothing deducted it. Back off the shelf (it was sent and is not in a sale).
        actions.push({ kind: "end", i, rec, state: "returned", why: "packed but not on the pack sale" });
        reAsk.add(i);
        continue;
      }
      if (packing) { waiting.push(i); continue; }
      const stillSent = l && reservable(order, i, l) && l.pid === rec.pid && sizeKeyOf(l) === rec.sizeKey && l.source.locationId === rec.loc;
      // Claim still there (a sale queued offline, or in flight): give it the grace. Claim gone (the pack was refused,
      // the POS gave it back): the unit goes off the shelf again at once.
      if (stillSent && claim && nowMs - num(rec.releasedAt) < PACK_GRACE_MS) { waiting.push(i); continue; }
      endHere(stillSent ? "pack did not land" : "not sent any more");
      if (stillSent) reAsk.add(i);
      continue;
    }
    if (rec.state !== "out") continue;

    if (inSale) {
      // A pack without the release: a till that has not reloaded. Its own `sold` took the unit a second time.
      if (!saleLines) { waiting.push(i); continue; }
      const li = saleLineFor(saleLines, i);
      if (!li) { actions.push({ kind: "finish", i, rec, saleId: packedSale, how: "not on the pack sale" }); continue; }
      const samePiece = li.productId === rec.pid && cellKey(li.size != null ? li.size : rec.size) === rec.sizeKey;
      if (!samePiece) {
        actions.push({ kind: "return", i, rec, why: "the pack sold another item", movementId: `online_reserve_return_${safe(id)}_${i}_g${num(rec.gen)}`,
          reason: `website order ${ref}: the pack sold another item on this line, back to ${rec.loc}` });
        continue;
      }
      const to = typeof li.deductFrom === "string" && li.deductFrom ? li.deductFrom : rec.loc;
      const rid = soldRowId(packedSale, to, rec.pid, rec.sizeKey);
      if (!ask(rid)) continue;
      const row = rows[rid];
      if (!row) { waiting.push(i); actions.push({ kind: "await_sold", i, rec, saleId: packedSale }); continue; }
      const used = allot.get(rid) || 0;
      const give = Math.min(num(rec.qty), Math.max(0, takenAt(row, to) - used));
      allot.set(rid, used + give);
      actions.push({ kind: "net", i, rec, to, qty: give, why: "pack", saleId: packedSale,
        movementId: `online_reserve_net_${safe(id)}_${i}_g${num(rec.gen)}`,
        reason: `website order ${ref} shipped from a till that had not reloaded: its sale took the unit again, given back` });
      continue;
    }
    // The packer marked the handed unit Damaged / Not here: its own movements wrote it off the source.
    const un = unavailableFor(order, i, rec);
    if (un) {
      const st = un.steps && un.steps.stock;
      if (un.state !== "committed" || !st || !st.state) { waiting.push(i); continue; }
      // The POS writer stores { id, type, from, to, before, after } per movement (functions/onlineLineUnavailable.js);
      // a bare id is read from the ledger.
      const mvs = (Array.isArray(st.movements) ? st.movements : Object.values(st.movements || {})).filter((m) => m && (typeof m === "string" || typeof m === "object"));
      const inline = mvs.filter((m) => typeof m === "object" && m.before && m.after);
      const ids = mvs.map((m) => (typeof m === "string" ? m : !(m.before && m.after) && typeof m.id === "string" ? m.id : null)).filter(Boolean);
      if (!ids.every(ask)) continue;
      const taken = inline.reduce((n, m) => n + takenAt(m, rec.loc), 0) + ids.reduce((n, m) => n + takenAt(rows[m], rec.loc), 0);
      actions.push({ kind: "net", i, rec, to: rec.loc, qty: Math.min(num(rec.qty), taken), why: "unavailable", rid: un.rid || null,
        movementId: `online_reserve_net_${safe(id)}_${i}_g${num(rec.gen)}`,
        reason: `website order ${ref}: marked ${un.reason === "damaged" ? "damaged" : "not here"} at packing, the write-off took it again, given back` });
      continue;
    }
    let why = null;
    if (order.status === "cancelled") why = "order cancelled";
    else if (order.status === "fulfilled_elsewhere" || order.status === "release_requested") why = "rung by hand at a till";
    else if (!l) why = "line removed";
    else if (l.pid !== rec.pid || sizeKeyOf(l) !== rec.sizeKey) why = "item swapped";
    else if ((l.source || {}).status !== "handed") why = `line ${(l.source || {}).status || "changed"}`;
    else if ((l.source || {}).locationId !== rec.loc) why = "line moved to another place";
    else if (RETURN_STATUSES.has(order.status)) why = `order ${order.status}`;
    else if (order.status === "packed" && !packedSale) why = "order packed without a sale";
    if (!why) continue;
    // The packing room's Put back (POS onlineKeepRoom) may already have booked this piece in where it went.
    const keep = `keeproom_${safe(id)}_l${i}`;
    if (!ask(keep)) continue;
    // Put back found the shelf empty and booked the piece in at its destination (+1): that WAS the return. A put back
    // that moved it from this shelf (transfer_in) took a unit the shelf no longer had, so the return still runs.
    if (rows[keep] && rows[keep].type !== "transfer_in") { endHere(`put back from the packing room (${keep})`); continue; }
    actions.push({ kind: "return", i, rec, why, movementId: `online_reserve_return_${safe(id)}_${i}_g${num(rec.gen)}`,
      reason: `website order ${ref}: ${why}, back to ${rec.loc}` });
  }

  // 2. Lines sent and not reserved yet.
  if (on && !packing) {
    for (const [i, l] of linesOf(order)) {
      if (!reservable(order, i, l)) continue;
      const rec = recs[i];
      const hk = handKey(l);
      if (rec && (rec.state === "out" || rec.state === "released" || rec.state === "reserving") && !reAsk.has(i)) continue;
      if (rec && rec.handKey === hk && !reAsk.has(i)) continue;   // this hand-over was already reserved (and ended) or found short
      const gen = rec ? num(rec.gen) + 1 : 0;
      actions.push({ kind: "reserve", i, gen, handKey: hk, pid: l.pid, size: l.size == null ? "_" : String(l.size), sizeKey: sizeKeyOf(l),
        loc: l.source.locationId, qty: num(l.qty), title: l.title || l.pid, ref, prevRec: rec ? { ...rec, prev: null } : null,
        movementId: `online_reserve_${safe(id)}_${i}_g${gen}`,
        reason: `website order ${ref} sent from ${l.source.locationId}: reserved for online until it ships` });
    }
  }
  return { actions, needRows: [...new Set(needRows)], waiting };
}

/**
 * PURE. The Pack is about to sell this order (claim `saleId`): every unit out goes back on its shelf so the pack
 * sale's own `sold` is the one deduction. → actions of kind "release".
 */
function planPackRelease({ order, recs = {}, saleId }) {
  const id = order && order.id;
  const ref = orderRef(order, id);
  const out = [];
  for (const [k, rec] of Object.entries(recs || {})) {
    const i = Number(k);
    if (!rec || rec.state !== "out" || !Number.isInteger(i)) continue;
    out.push({ kind: "release", i, rec, saleId, movementId: `online_reserve_release_${safe(id)}_${i}_g${num(rec.gen)}`,
      reason: `website order ${ref} packing: back on ${rec.loc}'s books for the pack sale to deduct` });
  }
  return out;
}

/** The movement for an action (applyMovementAdmin's shape), or null when nothing moves. */
function movementFor(orderId, a, nowIso) {
  const base = { actor: ACTOR, actorRole: "admin", link: { orderId: String(orderId) }, ts: nowIso };
  if (a.kind === "reserve") {
    return { ...base, type: "online_reserve", from: a.loc, to: null, productId: a.pid, size: a.size, sizeKey: a.sizeKey, qty: a.qty,
      movementId: a.movementId, reason: a.reason, onlineReserve: { orderId: String(orderId), line: a.i, kind: "reserve", gen: a.gen, ref: a.ref } };
  }
  if (a.kind === "return") {
    return { ...base, type: "online_reserve_return", from: null, to: a.rec.loc, productId: a.rec.pid, size: a.rec.size, sizeKey: a.rec.sizeKey, qty: num(a.rec.qty),
      movementId: a.movementId, reason: a.reason, onlineReserve: { orderId: String(orderId), line: a.i, kind: "return", gen: num(a.rec.gen), why: a.why } };
  }
  if (a.kind === "release") {
    return { ...base, type: "online_reserve_return", from: null, to: a.rec.loc, productId: a.rec.pid, size: a.rec.size, sizeKey: a.rec.sizeKey, qty: num(a.rec.qty),
      movementId: a.movementId, reason: a.reason, link: { ...base.link, saleId: a.saleId },
      onlineReserve: { orderId: String(orderId), line: a.i, kind: "pack_release", gen: num(a.rec.gen) } };
  }
  if (a.kind === "net" && a.qty > 0) {
    return { ...base, type: "online_reserve_net", from: null, to: a.to, productId: a.rec.pid, size: a.rec.size, sizeKey: a.rec.sizeKey, qty: a.qty,
      movementId: a.movementId, reason: a.reason, link: { ...base.link, ...(a.saleId ? { saleId: a.saleId } : {}) },
      onlineReserve: { orderId: String(orderId), line: a.i, kind: "net", gen: num(a.rec.gen), why: a.why } };
  }
  return null;
}

/** Overdue: reservations out for more than 7 days, neither shipped nor cancelled. PURE. */
/** When the unit was handed over: handKey's first field (ms or ISO), else the record's own time. */
function sentAt(rec) {
  const h = String((rec && rec.handKey) || "").split("|")[0];
  const n = /^\d+$/.test(h) ? Number(h) : Date.parse(h);
  return Number.isFinite(n) && n > 0 ? n : num(rec && rec.at);
}

function overdueOf(entries, nowMs) {
  const out = [];
  for (const { orderId, i, rec } of entries) {
    if (!rec || (rec.state !== "out" && rec.state !== "released")) continue;
    // Counted from when the unit was SENT (the hand-over time in handKey), not from when this record was written:
    // a unit sent weeks before reserving went live (the backfill) is just as stuck. No hand-over time → the record's.
    const sent = sentAt(rec);
    const age = nowMs - sent;
    if (sent > 0 && age > OVERDUE_MS) out.push({ orderId: String(orderId), line: i, ref: rec.ref || String(orderId), title: rec.title || rec.pid, size: rec.size, loc: rec.loc, qty: num(rec.qty), at: sent, days: Math.floor(age / 86400e3) });
  }
  return out.sort((a, b) => a.at - b.at);
}

module.exports = { planOrder, planPackRelease, movementFor, PACK_GRACE_MS, overdueOf, takenAt, handKey, reservable, soldRowId, cellKey, ACTOR, OVERDUE_MS, HOLDING };

// ─── applyMovementAdmin — the server-side stock writer ───────────────────────
// The canonical writer is a CLIENT module (src/components/stock/applyMovement.js):
// it imports the client firebase handle and stamps auth.currentUser, so a
// Cloud Function cannot call it. This reproduces its CONTRACT:
//
//   • the movement id is the idempotency key — if the ledger row exists, no-op;
//   • cell writes bump `v` by exactly 1 and change `mv`; a new cell starts at 0;
//   • a negative-going leg may not overdraw the cell unless `allowNegative`;
//   • NEGATIVE BASE: an arrival at a real shelf (received / return / the +leg
//     of a relocation, never an adjustment, never in_transit) credits from
//     max(cell, 0) and records the cleared debt as `negativeCleared` — the same
//     rule the client writer applies since 2026-09-11 (FULFIL-CREDIT-GAP.md);
//   • the size → cell key fold is the CLIENT's (stockSizeKey): null / "" /
//     "Free Size" → "_" (review, PR #602: the engine's encodeSizeKey folds
//     "Free Size" to "Free_Size" and would read the wrong cell forever).
//
// ── WHY EACH CELL IS A TRANSACTION, NOT A MULTI-PATH UPDATE ──────────────────
// The Admin SDK bypasses the rules' v+1 guard, so a read → compute → update()
// has a window in which a device write (a POS `sold` on the same hub cell,
// during trading hours) lands and is silently overwritten (Sonnet + second-brain
// reviews, PR #602). Each cell is therefore mutated with a real RTDB
// transaction — a server-side CAS: the callback sees the committed value and a
// concurrent write re-runs it. The cost is that the two cells of a relocation
// are no longer ONE atomic write. That is made safe by ORDER and by a MARKER:
//   • legs run negative first (the source), positive last (the destination),
//     so an interruption leaves stock conservatively LOW, never fabricated;
//   • every touched cell is stamped `relMv: <movementId>`; a resumed call (or
//     a device retrying the same id — the client writer honours the stamp too)
//     skips a cell already carrying it, so no leg is ever applied twice;
//   • the ledger row is written LAST, create-once, with the before/after the
//     transactions actually saw — the movement id is still the "done" marker
//     every reader relies on.
// A crash between legs is completed by the caller's next attempt with the SAME
// movement id (the stranded-transit sweep re-plans hourly).
//
// Only the movement types the sweep, the repair, the refusal write-off and the
// exchange return need are admitted (transfer_in, adjustment, refusal_writeoff,
// return) — widen deliberately, with a test, not by default.
//
// return (2026-10-30, scripts/shipping/exchangeReturn.mjs): Junid, 29 Oct 2026:
// "when I confirm a return is in good condition, the returned items go back
// into stock at Marathon PE", as a stock movement marked "exchange return #<order>",
// "not a manual adjustment with no reason". The ledger already knows the type
// (`return +to`, the till's own return path writes it); this is the same credit
// of ONE cell (`to`), with the same negative-base clamp as the client writer, so
// the two writers still land a return on the same number (the differential fuzz
// in applyMovementMirror.fuzz.test.js runs returns through both).
//
// refusal_writeoff (2026-09-23, functions/lib/refusal-writeoff.cjs) is a debit
// of ONE cell (`from`) and nothing else. It is written with `expectQty`: the
// transaction refuses unless the cell still holds exactly the count the scan
// planned from, so a sale or an arrival landing in between is never erased on
// a stale plan — the next scan re-plans from the new count.
//
// `db` is injected (firebase-admin Database or the test fake): this module never
// initialises the SDK itself.

"use strict";
const { trustStamp, arrivalTrust, arrivalMayTrust } = require("./stock-trust.cjs");
const networkRegistry = require("./network-registry.cjs");

// web_not_found / web_found (Junid, 24 Nov 2026 — web-writedown.cjs): a place
// rejected a website pick while its shelf showed exactly ONE piece, so that
// shelf is written to zero; and the reverse, when the piece turns up after all.
// Each is ONE cell and one unit, a movement type of its own so the ledger says
// what happened; the cell says "adjustment" (see cellLastType).
//
// transfer_out (Junid, 30 Nov 2026 — scripts/reverse-unsolved-hub2-bags.mjs):
// the reversal of a Central → Hub 2 refill for a new bag nobody Solved to
// Hub 2 sends the units back the way they came — Hub 2 −qty, Central +qty —
// the server twin of the client's undo shape (clothing_cr_undo is a
// transfer_out back to the hub). The client writer's transfer_out moves
// exactly transfer_in's two legs, so this one does too.
// online_reserve / online_reserve_return / online_reserve_net (Junid, 5 Dec 2026 — online-reserve.cjs): a website
// unit SENT for its order leaves the shelf at once (online_reserve, −qty at `from`); a cancelled / credited line puts
// it back on the shelf it came from (online_reserve_return, +qty at `to`); and a pack sale or packing write-off that
// took the same unit again gives back exactly what it took (online_reserve_net, +qty at `to`). One cell each; the
// cell says "adjustment" (cellLastType). The credits are exact arithmetic (no negative-base clamp): they undo a
// debit this module or the pack wrote, like web_found.
// received (Junid, 6 Dec 2026 — jamie-stockin.cjs): new stock Junid sends to Jamie on his own WhatsApp line arrives
// through a proper stock-in record, never an edited count: the client's `received +to`, one cell, with the same
// negative-base clamp as the client writer (an arrival at a real shelf). It must say why (reason required).
const ADMITTED_TYPES = new Set(["received", "transfer_in", "transfer_out", "adjustment", "refusal_writeoff", "return", "web_not_found", "web_found", "online_reserve", "online_reserve_return", "online_reserve_net"]);

const emptyLink = (link) => ({ orderId: null, transferId: null, refillId: null, saleId: null, deviceId: null, ...(link || {}) });
const read = async (db, path) => (await db.ref(path).once("value")).val();

// Mirror of src/utils/sizeKey.js stockSizeKey — the ONE fold every cell key
// goes through on the client. Kept byte-equivalent; the differential fuzz in
// applyMovementMirror.fuzz.test.js runs both writers over "5.5", "Free Size"
// and "" and compares the cells they land on.
function stockCellKey(size) {
  const s = size == null ? "" : String(size).trim();
  if (!s || s === "Free Size") return "_";
  return s.replace(/[.#$/\[\]\s]/g, "_");
}
const cellPath = (loc, pid, size, sizeKey) => `stock/${loc}/${pid}/${sizeKey || stockCellKey(size)}`;

// Same predicate as the client's clampsNegativeBase — kept byte-for-byte in
// meaning so the two writers cannot disagree about which legs clamp.
function clampsNegativeBase(movement, delta, loc) {
  // web_found undoes a write-down: the shelf a sale drove to -1 must land on 0, not on +1.
  return delta > 0 && movement.type !== "adjustment" && movement.type !== "web_found" && movement.type !== "online_reserve_return" && movement.type !== "online_reserve_net" && loc !== "in_transit";
}

// The CELL's lastType must stay inside the live /stock rule's enum
// (received|opening|sold|transfer_in|transfer_out|adjustment|return): device
// writers that leave lastType untouched are validated against the stored value,
// so an unknown one would refuse the next sale on that cell. A refusal
// write-off is a count correction, so the cell says "adjustment"; the LEDGER
// row keeps the precise type "refusal_writeoff".
const CELL_ADJUSTMENT = new Set(["refusal_writeoff", "web_not_found", "web_found", "online_reserve", "online_reserve_return", "online_reserve_net"]);
const cellLastType = (type) => (CELL_ADJUSTMENT.has(type) ? "adjustment" : type);

function cellDeltas(m) {
  const qty = Number(m.qty);
  switch (m.type) {
    // negative leg FIRST — see the header
    case "transfer_out":
    case "transfer_in": return m.from && m.to ? [{ loc: m.from, delta: -qty }, { loc: m.to, delta: +qty }] : null;
    case "adjustment": return m.to ? [{ loc: m.to, delta: +qty }] : (m.from ? [{ loc: m.from, delta: -qty }] : null);
    case "refusal_writeoff": return m.from && !m.to ? [{ loc: m.from, delta: -qty }] : null;
    case "web_not_found": return m.from && !m.to ? [{ loc: m.from, delta: -qty }] : null;
    case "web_found": return m.to && !m.from ? [{ loc: m.to, delta: +qty }] : null;
    case "online_reserve": return m.from && !m.to ? [{ loc: m.from, delta: -qty }] : null;
    case "online_reserve_return":
    case "online_reserve_net": return m.to && !m.from ? [{ loc: m.to, delta: +qty }] : null;
    // A return credits the shelf it lands on and nothing else (the client's `return +to`).
    case "return": return m.to && !m.from ? [{ loc: m.to, delta: +qty }] : null;
    // A stock-in credits the shelf it arrives at and nothing else (the client's `received +to`).
    case "received": return m.to && !m.from ? [{ loc: m.to, delta: +qty }] : null;
    default: return null;
  }
}

/**
 * movement: { type, productId, size, sizeKey?, qty(>0), from?, to?, reason?, link?,
 *             movementId (REQUIRED — deterministic, the idempotency key),
 *             actor (REQUIRED — "system:…"), actorRole?, allowNegative?,
 *             expectQty? — the cell must hold exactly this qty, else refused }
 * → { ok:true, movementId, idempotent?, newQty? } | { ok:false, reason, … }
 */
async function applyMovementAdmin(db, movement, { nowIso, network: trustNetwork = null }) {
  if (!movement || !ADMITTED_TYPES.has(movement.type)) return { ok: false, reason: "invalid_type" };
  if (!movement.productId || movement.size == null || movement.size === "") return { ok: false, reason: "missing_product_or_size" };
  if (!(Number(movement.qty) > 0)) return { ok: false, reason: "qty_must_be_positive" };
  if (!movement.movementId) return { ok: false, reason: "movement_id_required" };
  if (!movement.actor) return { ok: false, reason: "actor_required" };
  if (movement.type === "adjustment" && !(movement.reason && String(movement.reason).trim())) return { ok: false, reason: "adjustment_requires_reason" };
  // A server-written return says why it came back (Junid: never "no reason").
  if (movement.type === "return" && !(movement.reason && String(movement.reason).trim())) return { ok: false, reason: "return_requires_reason" };
  if (movement.type === "received" && !(movement.reason && String(movement.reason).trim())) return { ok: false, reason: "received_requires_reason" };
  if (/[.#$/\[\]\s]/.test(String(movement.movementId))) return { ok: false, reason: "movement_id_unsafe" };
  const deltas = cellDeltas(movement);
  if (!deltas) return { ok: false, reason: "missing_location" };
  const mvId = movement.movementId;
  const qty = Number(movement.qty);

  if (await read(db, `stock_movements/${mvId}`)) return { ok: true, movementId: mvId, idempotent: true };

  const before = {}, after = {}, negativeCleared = {};
  let refusal = null;
  for (const d of deltas) {
    const path = cellPath(d.loc, movement.productId, movement.size, movement.sizeKey);
    // COLD-NULL TRAP (delta review, PR #602; test/helpers/guarded-txn.cjs): a
    // Cloud Function has no local cache, so the transaction's FIRST callback
    // runs on null, and returning undefined there ABORTS without ever seeing
    // the server value — every debit leg would refuse as "insufficient" on a
    // cold start. So the cell is read first, and a null callback value is
    // judged against that read: the proposal goes to the server with the
    // null hash, mismatches, and the callback is re-run with the real value.
    // (A cell that was truly absent commits from null, correctly.)
    const preRead = await read(db, path);
    let seen = null;
    const res = await db.ref(path).transaction((raw) => {
      const cur = raw === null ? preRead : raw;
      seen = cur;
      // Already applied by THIS movement — in flight (relMv, a resumed call)
      // or completed (lastRelMv, a durable marker that survives the unstamp,
      // so a delayed second invocation that passed the ledger check before
      // the row existed can never re-apply a leg — CodeRabbit, PR #602).
      if (cur && (cur.relMv === mvId || cur.lastRelMv === mvId)) return undefined;
      const curQty = cur && typeof cur.qty === "number" ? cur.qty : 0;
      if (movement.expectQty != null && curQty !== Number(movement.expectQty)) return undefined;   // moved since the plan — reported below
      // expectMv: the cell must still carry the movement the caller planned from (a recount that leaves the same
      // quantity still changes `mv`), else refused as cell_changed.
      if (movement.expectMv !== undefined && ((cur && cur.mv) ?? null) !== (movement.expectMv ?? null)) return undefined;
      const clearedDebt = curQty < 0 && clampsNegativeBase(movement, d.delta, d.loc) ? curQty : 0;
      const newQty = (curQty - clearedDebt) + d.delta;
      if (d.delta < 0 && newQty < 0 && !movement.allowNegative) return undefined;   // floor — reported below
      return {
        ...(cur || {}),
        qty: newQty,
        v: cur && typeof cur.v === "number" ? cur.v + 1 : 0,
        mv: mvId,
        relMv: mvId,
        relBefore: curQty,   // so a resumed call can still write an honest before/after
        lastType: cellLastType(movement.type),
        updatedAt: nowIso,
        updatedBy: movement.actor,
        // TRUST (stock-trust.cjs): a refill/order/hold-release leg landing HERE
        // marks the cell trusted, in the same write; the cell it left is not.
        // Only at a "solved products only" location (opts.network), and only
        // onto a cell holding no uncounted stock (arrivalMayTrust).
        ...(d.loc === movement.to && trustNetwork && networkRegistry.trustedCellsOnly(trustNetwork, d.loc) && arrivalTrust(movement) && arrivalMayTrust(cur)
          ? trustStamp(arrivalTrust(movement), nowIso) : {}),
      };
    });
    const cur = seen;
    const curQty = cur && typeof cur.qty === "number" ? cur.qty : 0;
    if (!res.committed) {
      if (cur && (cur.relMv === mvId || cur.lastRelMv === mvId)) {
        // resumed: this leg landed on an earlier attempt — recover its snapshot
        before[d.loc] = typeof cur.relBefore === "number" ? cur.relBefore : curQty - d.delta;
        after[d.loc] = curQty;
        continue;
      }
      refusal = (movement.expectQty != null && curQty !== Number(movement.expectQty)) || (movement.expectMv !== undefined && ((cur && cur.mv) ?? null) !== (movement.expectMv ?? null))
        ? { ok: false, reason: "cell_changed", location: d.loc, available: curQty, expected: Number(movement.expectQty) }
        : { ok: false, reason: "insufficient_stock", location: d.loc, available: curQty, requested: qty };
      break;
    }
    const written = res.snapshot.val();
    before[d.loc] = curQty;
    after[d.loc] = written.qty;
    if (curQty < 0 && clampsNegativeBase(movement, d.delta, d.loc)) negativeCleared[d.loc] = curQty;
  }
  if (refusal) return refusal;

  const mv = {
    type: movement.type, productId: movement.productId, size: String(movement.size), qty,
    from: movement.from ?? null, to: movement.to ?? null, before, after,
    actor: movement.actor, actorRole: movement.actorRole ?? "admin",
    ts: movement.ts || nowIso, appliedAt: nowIso, reason: movement.reason ?? null,
    link: emptyLink(movement.link),
    ...(Object.keys(negativeCleared).length ? { negativeCleared } : {}),
    // A refusal write-off carries its evidence (refusal ids, days) on the row.
    ...(movement.writeoff && typeof movement.writeoff === "object" ? { writeoff: movement.writeoff } : {}),
    // A website write-down / its reversal carries who, which order and why on the row.
    ...(movement.web && typeof movement.web === "object" ? { web: movement.web } : {}),
    // Reserved for online: which order, which line, and what happened (online-reserve.cjs).
    ...(movement.onlineReserve && typeof movement.onlineReserve === "object" ? { onlineReserve: movement.onlineReserve } : {}),
  };
  // create-once: a device that wrote the same id first wins the row
  await db.ref(`stock_movements/${mvId}`).transaction((cur) => (cur == null ? mv : undefined));
  // The ledger row is now the idempotency marker; the in-flight stamps come
  // off so a stamped cell means exactly "a leg landed, the row did not yet",
  // and a durable lastRelMv stays so the same id can never re-apply here.
  // Best effort — a stale stamp costs the sweep one extra lookup, never a unit.
  const unstamp = {};
  for (const d of deltas) {
    const path = cellPath(d.loc, movement.productId, movement.size, movement.sizeKey);
    unstamp[`${path}/relMv`] = null; unstamp[`${path}/relBefore`] = null;
    unstamp[`${path}/lastRelMv`] = mvId;   // durable: "this id has been applied here
  }
  try { await db.ref().update(unstamp); } catch { /* see above */ }
  return { ok: true, movementId: mvId, newQty: after[movement.to || movement.from] };
}

module.exports = { applyMovementAdmin, clampsNegativeBase, cellPath, stockCellKey, cellLastType };

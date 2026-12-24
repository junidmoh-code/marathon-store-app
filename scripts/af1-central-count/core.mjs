// ─── AF1 WHITE / YELLOW LOGO — CORRECTION FROM JUNID'S 29 NOV COUNT ───────────
// Junid, 29 Nov 2026: physical count at Central — Nike Air Force 1 White
// (315122-111) 121 pairs, Nike Air Force 1 White Yellow Logo (DD1525-100) 0.
// Since 18 Oct, AF1 White deliveries were received onto Yellow Logo
// (#1028, scripts/lib/af1Misreceive.mjs). This module is the PURE planner; it
// never writes. apply.mjs carries the plan out through the server-side stock
// writer (functions/lib/admin-movement.cjs applyMovementAdmin), unchanged.
//
// WHAT IT PLANS
//   1. Every location: Yellow Logo's cells move onto White, same size — a
//      fenced pair of adjustments (Yellow Logo −q first, White +q second), so
//      an interruption leaves stock low, never doubled. Only Yellow Logo's
//      GENUINE pairs stay (GENUINE below), and Central keeps none.
//   2. Central vs Junid's 121, after the move:
//        (a) equal → nothing more;
//        (b) exactly 12 over AND Jafer's 12 at Concrete were booked as
//            RECEIVES → those 12 were really Central stock: −12 at Central in
//            Jafer's sizes, Concrete unchanged;
//        (c) anything else (including 12 over when Jafer's entry was already a
//            transfer) → no size is guessed: White at Central goes to the
//            warehouse's count card and the gap is reported.
//   3. Junid's 16-pair 2POS recount add of 28 Nov (Hub 3, Hub 1) is reversed.
//
// GENUINE — Yellow Logo's only real delivery: 3 pairs received at Marathon PE
// on 2 Jul 2026 (4×1, 5×2), moved to Hub 1 on 7 Jul. Every later receive onto
// it was AF1 White (first: Central, 18 Oct). Junid: Yellow Logo sales after the
// wrong receives count as White sales, so they do not reduce the genuine pairs;
// the only earlier sale (PE size 6, 4 Jul) was of a size never received (the
// cell went to −1 and was healed), so it does not either. Genuine: Hub 1 4×1,
// 5×2. The ledger rows behind this are in INVESTIGATION.md.

export const YL = "p1777979453080";       // Nike Air Force 1 White Yellow Logo, DD1525-100
export const WHITE = "p1777979694047";    // Nike Air Force 1 White, 315122-111
export const COUNTED_CENTRAL_WHITE = 121;
export const COUNTED_CENTRAL_YL = 0;
export const GENUINE_YL = Object.freeze({ hub1: Object.freeze({ 4: 1, 5: 2 }) });
export const JAFER_RECEIVE_IDS = Object.freeze(["-P7WqsGS_e9giJj7VqX9", "-P7WrBuap2NYFgkcISHW"]);   // concrete 5×6, 9×6, 28 Nov
export const POS2_ADD_IDS = Object.freeze(["-P7WuZRuPwt2VzEdtAsy", "-P7WudpP9TQm-Cd7YcyH", "-P7WujDQEvSkH_th6tTG", "-P7WulrdaScJBJmxRo8_", "-P7Wxk0nCvnILivNGL5C"]);
export const RUN_TAG = "af1fix20261129";
export const REASON_MOVE = "Correction (Junid, 29 Nov 2026): AF1 White received on Yellow Logo (DD1525-100 → 315122-111), same size";
export const REASON_POS2 = "Correction (Junid, 29 Nov 2026): 2POS recount add of 28 Nov reversed";
export const REASON_JAFER = "Correction (Junid, 29 Nov 2026): Jafer's 12 at Concrete (28 Nov) were Central stock, not a delivery";

const qtyOf = (c) => (c && typeof c.qty === "number" ? c.qty : 0);
const decode = (k) => String(k).replace(/_/g, ".");
const safeKey = (k) => String(k).replace(/[.#$/\[\]\s]/g, "_");

/** Size cells of a raw stock node ("_meta" and non-objects are bookkeeping). */
export function cells(node) {
  const out = {};
  for (const [k, v] of Object.entries(node || {})) if (k !== "_meta" && v && typeof v === "object") out[k] = v;
  return out;
}
export const total = (node) => Object.values(cells(node)).reduce((a, c) => a + qtyOf(c), 0);

export const pos2ReversalId = (id) => `${RUN_TAG}_pos2_${String(id).replace(/^-/, "")}`;
export const jaferRebookIds = () => JAFER_RECEIVE_IDS.map((_, i) => `${RUN_TAG}_jafer_${i}`);

/** Deterministic, RTDB-safe movement ids: the idempotency keys of this run. */
export const moveIds = (loc, sizeKey) => ({
  debit: `${RUN_TAG}_yl_${loc}_${safeKey(sizeKey)}`,
  credit: `${RUN_TAG}_white_${loc}_${safeKey(sizeKey)}`,
});

/**
 * stock: { loc: { yl: rawNode|null, white: rawNode|null } } for every location.
 * jaferRows / pos2Rows: the ledger rows by id (null when missing).
 * → { moves, centralBranch, centralAfterMove, gap, jafer, pos2, problems, totals }
 */
export function planCorrection({ stock, jaferRows = {}, pos2Rows = {}, doneIds = [] }) {
  const done = new Set(doneIds);
  const problems = [];
  const moves = [];
  const genuineKept = [];
  for (const [loc, { yl, white }] of Object.entries(stock)) {
    for (const [sizeKey, c] of Object.entries(cells(yl))) {
      const have = qtyOf(c);
      const keep = loc === "central" ? 0 : Number(GENUINE_YL[loc]?.[decode(sizeKey)] || 0);
      if (have < 0) { problems.push(`Yellow Logo ${loc} ${decode(sizeKey)} is negative (${have}); not moved.`); continue; }
      if (keep > have) problems.push(`Yellow Logo ${loc} ${decode(sizeKey)} holds ${have}, below its ${keep} genuine pair(s).`);
      if (keep) genuineKept.push({ loc, size: decode(sizeKey), qty: Math.min(keep, have) });
      const q = have - keep;
      if (q <= 0) continue;
      const whiteBefore = qtyOf(cells(white)[sizeKey]);
      moves.push({ loc, sizeKey, size: decode(sizeKey), qty: q, ylBefore: have, ylAfter: keep, whiteBefore, whiteAfter: whiteBefore + q, ...moveIds(loc, sizeKey) });
    }
  }

  // Central against the count, after the move.
  const c = stock.central || {};
  const centralWhiteBefore = total(c.white);
  const centralYlBefore = total(c.yl);
  const centralAfterMove = centralWhiteBefore + moves.filter((m) => m.loc === "central").reduce((a, m) => a + m.qty, 0);
  const gap = centralAfterMove - COUNTED_CENTRAL_WHITE;
  const jaferList = JAFER_RECEIVE_IDS.map((id) => jaferRows[id] || null);
  const jaferUnits = jaferList.reduce((a, r) => a + (r ? Number(r.qty) || 0 : 0), 0);
  const jaferAllReceives = jaferList.every((r) => r && r.type === "received" && r.to === "concrete" && r.productId === WHITE);
  let centralBranch;
  if (gap === 0) centralBranch = "a";
  else if (gap === 12 && jaferUnits === 12 && jaferAllReceives) centralBranch = "b";
  else centralBranch = "c";
  const jaferRebook = centralBranch === "b"
    ? jaferList.map((r, i) => ({ loc: "central", size: String(r.size), sizeKey: safeKey(r.size), qty: Number(r.qty), id: `${RUN_TAG}_jafer_${i}`, sourceId: JAFER_RECEIVE_IDS[i] })).filter((d) => !done.has(d.id))
    : [];

  // The 2POS reversal: each add as recorded, debited from the same White cell.
  const pos2 = [];
  for (const id of POS2_ADD_IDS) {
    const r = pos2Rows[id];
    if (!r || r.type !== "adjustment" || !r.to || r.from || r.productId !== WHITE || !(Number(r.qty) > 0)) { problems.push(`2POS add ${id} is not the recorded increase on White; not reversed.`); continue; }
    const rid = pos2ReversalId(id);
    if (done.has(rid)) continue;   // already reversed on an earlier run
    pos2.push({ loc: r.to, size: String(r.size), sizeKey: safeKey(r.size), qty: Number(r.qty), id: rid, sourceId: id });
  }

  // Each White cell's floor after every leg: moves land before debits.
  const whiteAfter = {};
  for (const [loc, { white }] of Object.entries(stock)) for (const [k, cell] of Object.entries(cells(white))) whiteAfter[`${loc}/${k}`] = qtyOf(cell);
  for (const m of moves) whiteAfter[`${m.loc}/${m.sizeKey}`] = (whiteAfter[`${m.loc}/${m.sizeKey}`] || 0) + m.qty;
  for (const d of [...pos2, ...jaferRebook]) {
    const k = `${d.loc}/${d.sizeKey}`;
    whiteAfter[k] = (whiteAfter[k] || 0) - d.qty;
    if (whiteAfter[k] < 0) problems.push(`White ${d.loc} ${d.size} would go to ${whiteAfter[k]} (debit ${d.qty}); not safe.`);
  }

  const sumBoth = () => Object.values(stock).reduce((a, { yl, white }) => a + total(yl) + total(white), 0);
  const before = sumBoth();
  const debits = pos2.reduce((a, d) => a + d.qty, 0) + jaferRebook.reduce((a, d) => a + d.qty, 0);
  return {
    moves, genuineKept, pos2, jaferRebook, problems,
    central: { whiteBefore: centralWhiteBefore, ylBefore: centralYlBefore, whiteAfterMove: centralAfterMove, counted: COUNTED_CENTRAL_WHITE, gap, branch: centralBranch, whiteFinal: centralAfterMove - jaferRebook.reduce((a, d) => a + d.qty, 0) },
    jafer: { units: jaferUnits, bookedAsReceives: jaferAllReceives, rows: jaferList.map((r, i) => r && { id: JAFER_RECEIVE_IDS[i], type: r.type, to: r.to, size: r.size, qty: r.qty }) },
    totals: { before, after: before - debits, change: -debits },
    whiteAfter,
  };
}

#!/usr/bin/env node
// ─── AF1 CORRECTION — DRY RUN / APPLY (Junid, 29 Nov 2026) ───────────────────
// Reads only: /locations, /stock/{loc}/{YL|WHITE} for each location, the seven
// ledger rows it names by id, and the Central count session's records for the
// two products by key prefix. Plans with core.mjs, prints, and — with --apply —
// writes ONLY through functions/lib/admin-movement.cjs applyMovementAdmin:
//
//   • each move is a pair: Yellow Logo −q (fenced: the cell must still hold the
//     planned count) then White +q, deterministic ids, so a rerun completes a
//     half-done pair from its own ledger row and never applies a leg twice;
//   • then the 2POS reversal debits (and, in branch (b) only, Jafer's 12);
//   • timestamps from the server clock (.info/serverTimeOffset).
// Afterwards only the touched cells and the two products' nodes are re-read.
//
//   node scripts/af1-central-count/apply.mjs            # dry run
//   node scripts/af1-central-count/apply.mjs --apply
import { createRequire } from "module";
import { adminRequire } from "../adminRequire.mjs";
import {
  YL, WHITE, JAFER_RECEIVE_IDS, POS2_ADD_IDS, REASON_MOVE, REASON_POS2, REASON_JAFER,
  planCorrection, cells, total, moveIds, pos2ReversalId, jaferRebookIds,
} from "./core.mjs";

const require = createRequire(import.meta.url);
const { applyMovementAdmin } = require("../../functions/lib/admin-movement.cjs");
export const ACTOR = "system:af1-correction-20261129";
const COUNT_ROOT = "settings/hubSneakerCount";
const KEY_END = "";

const val = async (db, p) => (await db.ref(p).once("value")).val();

export async function readState(db) {
  const locs = Object.keys((await val(db, "locations")) || {});
  const stock = {};
  for (const loc of locs) stock[loc] = { yl: await val(db, `stock/${loc}/${YL}`), white: await val(db, `stock/${loc}/${WHITE}`) };
  const jaferRows = {}, pos2Rows = {};
  for (const id of JAFER_RECEIVE_IDS) jaferRows[id] = await val(db, `stock_movements/${id}`);
  for (const id of POS2_ADD_IDS) pos2Rows[id] = await val(db, `stock_movements/${id}`);
  // Reversal rows already written by an earlier run of this script.
  const doneIds = [];
  for (const id of [...POS2_ADD_IDS.map(pos2ReversalId), ...jaferRebookIds()]) if (await val(db, `stock_movements/${id}`)) doneIds.push(id);
  return { locs, stock, jaferRows, pos2Rows, doneIds };
}

/** The Central count card: the open session and the two products' records. */
export async function countCard(db) {
  const session = await val(db, `${COUNT_ROOT}/sessions/central`);
  if (!session?.sessionId) return { session: null, records: {} };
  const records = {};
  for (const pid of [WHITE, YL]) {
    const hits = (await db.ref(`${COUNT_ROOT}/counted/central/${session.sessionId}`).orderByKey().startAt(`${pid}::`).endAt(`${pid}::${KEY_END}`).once("value")).val() || {};
    for (const [k, r] of Object.entries(hits)) if (k.startsWith(`${pid}::`)) records[k] = r;
  }
  return { session, records };
}

export function printPlan(plan, card, log = console.log) {
  const c = plan.central;
  log(`Central: White ${c.whiteBefore}, Yellow Logo ${c.ylBefore} → White ${c.whiteAfterMove} after the move; counted ${c.counted}; gap ${c.gap > 0 ? "+" : ""}${c.gap} → branch (${c.branch})`);
  log(`Jafer's 12 at Concrete: ${plan.jafer.units} unit(s), booked as receives: ${plan.jafer.bookedAsReceives}`);
  log("Moves Yellow Logo → White (same location, same size):");
  for (const m of plan.moves) log(`  ${m.loc.padEnd(13)} ${m.size.padEnd(4)} ${String(m.qty).padStart(3)}   YL ${m.ylBefore}→${m.ylAfter}   White ${m.whiteBefore}→${m.whiteAfter}`);
  log(`Genuine Yellow Logo kept: ${plan.genuineKept.map((g) => `${g.loc} ${g.size}×${g.qty}`).join(", ") || "none"}`);
  log(`2POS reversal: ${plan.pos2.map((d) => `${d.loc} ${d.size} −${d.qty}`).join(", ")}`);
  if (plan.jaferRebook.length) log(`Jafer rebook (b): ${plan.jaferRebook.map((d) => `central ${d.size} −${d.qty}`).join(", ")}`);
  log(`Both products, network total: ${plan.totals.before} → ${plan.totals.after} (${plan.totals.change})`);
  if (card) log(`Central count card: ${card.session ? `session ${card.session.sessionId} open since ${card.session.openedAt}` : "NO open session"}; current records for the two products: ${Object.values(card.records).filter((r) => r && !r.staleAt).length}`);
  log(plan.problems.length ? `PROBLEMS — will not apply:\n${plan.problems.map((p) => `  • ${p}`).join("\n")}` : "No problems.");
}

/** A pair whose Yellow Logo leg landed on an earlier run but whose White leg did not. */
async function finishHalfDonePairs(db, state, { nowIso, log }) {
  const done = [];
  for (const [loc, { yl }] of Object.entries(state.stock)) {
    for (const sizeKey of Object.keys(cells(yl))) {
      const ids = moveIds(loc, sizeKey);
      const debit = await val(db, `stock_movements/${ids.debit}`);
      if (!debit || (await val(db, `stock_movements/${ids.credit}`))) continue;
      const r = await applyMovementAdmin(db, { type: "adjustment", to: loc, productId: WHITE, size: debit.size, qty: debit.qty, movementId: ids.credit, actor: ACTOR, reason: REASON_MOVE, link: { pairedWith: ids.debit } }, { nowIso });
      if (!r.ok) throw new Error(`could not finish the White leg ${ids.credit}: ${r.reason}`);
      done.push(ids.credit);
      log(`finished half-done pair ${loc} ${debit.size} +${debit.qty}`);
    }
  }
  return done;
}

export async function run(db, { apply, nowIso, log = console.log }) {
  let state = await readState(db);
  if (apply) {
    const finished = await finishHalfDonePairs(db, state, { nowIso, log });
    if (finished.length) state = await readState(db);
  }
  const plan = planCorrection(state);
  const card = await countCard(db);
  printPlan(plan, card, log);
  if (plan.problems.length) return { applied: false, refused: plan.problems, plan };
  if (!apply) return { applied: false, dryRun: true, plan, card };

  const written = [];
  const stop = (why) => ({ applied: "partial", stoppedAt: why, written, plan });
  for (const m of plan.moves) {
    const d = await applyMovementAdmin(db, { type: "adjustment", from: m.loc, productId: YL, size: m.size, qty: m.qty, movementId: m.debit, actor: ACTOR, reason: REASON_MOVE, expectQty: m.ylBefore, link: { pairedWith: m.credit } }, { nowIso });
    if (!d.ok) return stop(`Yellow Logo ${m.loc} ${m.size}: ${d.reason}${d.available != null ? ` (holds ${d.available})` : ""}. Nothing more written; rerun to re-plan.`);
    written.push(m.debit);
    const cr = await applyMovementAdmin(db, { type: "adjustment", to: m.loc, productId: WHITE, size: m.size, qty: m.qty, movementId: m.credit, actor: ACTOR, reason: REASON_MOVE, link: { pairedWith: m.debit } }, { nowIso });
    if (!cr.ok) return stop(`White ${m.loc} ${m.size}: ${cr.reason}. Its Yellow Logo leg landed; rerun finishes it.`);
    written.push(m.credit);
  }
  for (const x of [...plan.pos2.map((p) => ({ ...p, reason: REASON_POS2 })), ...plan.jaferRebook.map((p) => ({ ...p, reason: REASON_JAFER }))]) {
    const r = await applyMovementAdmin(db, { type: "adjustment", from: x.loc, productId: WHITE, size: x.size, qty: x.qty, movementId: x.id, actor: ACTOR, reason: x.reason, link: { reverses: x.sourceId } }, { nowIso });
    if (!r.ok) return stop(`White ${x.loc} ${x.size} −${x.qty}: ${r.reason}${r.available != null ? ` (holds ${r.available})` : ""}.`);
    written.push(x.id);
  }
  // Branch (c): White at Central goes to the warehouse's count card. The
  // card lists every Central cell with no CURRENT record, so a cell counted
  // earlier is staled the way the app stales a cell a release changed
  // (stockHoldStore: staleAt / staleDelta / staleMovementId).
  let staled = [];
  if (plan.central.branch === "c" && card.session) {
    const fresh = await countCard(db);
    const upd = {};
    for (const [k, rec] of Object.entries(fresh.records)) {
      if (!rec || rec.staleAt) continue;
      const m = plan.moves.find((x) => x.loc === "central" && k.endsWith(`::${x.sizeKey}`));
      const base = `${COUNT_ROOT}/counted/central/${fresh.session.sessionId}/${k}`;
      upd[`${base}/staleAt`] = nowIso;
      upd[`${base}/staleDelta`] = m ? (k.startsWith(`${WHITE}::`) ? m.qty : -m.qty) : 0;
      upd[`${base}/staleMovementId`] = m ? (k.startsWith(`${WHITE}::`) ? m.credit : m.debit) : null;
      staled.push(k);
    }
    if (staled.length) await db.ref().update(upd);
  }
  const check = await verify(db, { plan, before: state });
  return { applied: true, written, staled, verify: check, plan, card: await countCard(db) };
}

/** Re-read only the touched cells, then the two products' nodes for the totals. */
export async function verify(db, { plan, before }) {
  const problems = [], notes = [];
  const cellQty = async (loc, pid, k) => { const c = await val(db, `stock/${loc}/${pid}/${k}`); return c && typeof c.qty === "number" ? c.qty : 0; };
  for (const m of plan.moves) {
    const y = await cellQty(m.loc, YL, m.sizeKey);
    if (y !== m.ylAfter) notes.push(`Yellow Logo ${m.loc} ${m.size} holds ${y}, plan ${m.ylAfter}`);
    for (const id of [m.debit, m.credit]) if (!(await val(db, `stock_movements/${id}`))) problems.push(`ledger row ${id} missing`);
  }
  for (const [k, want] of Object.entries(plan.whiteAfter)) {
    const [loc, sizeKey] = k.split("/");
    const touched = plan.moves.some((m) => m.loc === loc && m.sizeKey === sizeKey) || [...plan.pos2, ...plan.jaferRebook].some((d) => d.loc === loc && d.sizeKey === sizeKey);
    if (!touched) continue;
    const got = await cellQty(loc, WHITE, sizeKey);
    if (got !== want) notes.push(`White ${loc} ${sizeKey.replace(/_/g, ".")} holds ${got}, plan ${want} (a sale or move since the plan?)`);
  }
  for (const d of [...plan.pos2, ...plan.jaferRebook]) if (!(await val(db, `stock_movements/${d.id}`))) problems.push(`ledger row ${d.id} missing`);
  const yCentral = total(await val(db, `stock/central/${YL}`));
  if (yCentral !== 0) problems.push(`Yellow Logo at Central holds ${yCentral}, not 0`);
  let after = 0;
  for (const loc of Object.keys(before.stock)) after += total(await val(db, `stock/${loc}/${YL}`)) + total(await val(db, `stock/${loc}/${WHITE}`));
  const change = after - plan.totals.before;
  if (change !== plan.totals.change) notes.push(`network total changed by ${change}, planned ${plan.totals.change}: the difference is sales/moves by staff during the run`);
  return { ok: problems.length === 0, problems, notes, networkBefore: plan.totals.before, networkAfter: after, change, centralWhite: total(await val(db, `stock/central/${WHITE}`)), centralYl: yCentral };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const areq = adminRequire(import.meta.url);
  const admin = areq("firebase-admin");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  const db = admin.database();
  const offset = (await val(db, ".info/serverTimeOffset")) || 0;
  const nowIso = new Date(Date.now() + offset).toISOString();
  const r = await run(db, { apply: process.argv.includes("--apply"), nowIso });
  console.log(JSON.stringify({ applied: r.applied, refused: r.refused, stoppedAt: r.stoppedAt, written: r.written?.length, verify: r.verify }, null, 2));
  process.exit(r.refused || r.stoppedAt || (r.verify && !r.verify.ok) ? 1 : 0);
}

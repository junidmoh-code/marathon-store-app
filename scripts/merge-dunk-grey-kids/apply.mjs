#!/usr/bin/env node
// ─── STEP 3 — APPLY (writes; refuses while anything blocks) ──────────────────
// Re-runs the investigation and the plan, and REFUSES unless the plan has no
// blockers (open refill requests, display slots, count records, unmapped
// sizes, a changed total, …). Then runs the app's own merge —
// functions/lib/product-merge.cjs performMerge, unchanged — through narrowDb
// (core.mjs) so no whole node is read and every merge movement carries the
// note. performMerge itself: transfers each duplicate cell into the original's
// cell at the SAME location with paired ledger movements in ONE atomic update,
// repoints the duplicate's barcodes, stamps the duplicate `mergedInto` (the
// app's normal way a merged product disappears — its record stays because its
// id is on past movements), and records the reversal recipe under
// /product_merges. Afterwards only the affected cells are re-read and checked.
//
//   node scripts/merge-dunk-grey-kids/apply.mjs            # dry run: plan + refusal reasons
//   node scripts/merge-dunk-grey-kids/apply.mjs --apply    # merge, if nothing blocks
//   node scripts/merge-dunk-grey-kids/apply.mjs --apply --repoint-requests
//        # also move the open refill requests on the duplicate to the original,
//        # in the same atomic update (Junid asked for this, 28 Nov 2026)
import { createRequire } from "module";
import { adminRequire } from "../adminRequire.mjs";
import { investigate } from "./investigate.mjs";
import { planFrom, printPlan } from "./plan.mjs";
import { KEEP_ID, REMOVE_ID, KEEP_STYLE_NORMALISED, MERGE_NOTE, narrowDb, requestRepointPaths, sizeCells } from "./core.mjs";

const { performMerge } = createRequire(import.meta.url)("../../functions/lib/product-merge.cjs");
export const ACTOR = { uid: "system:merge-duplicate-845013-100", email: null };

/** Re-read only what the merge touched and compare with the plan. */
export async function verify(db, { plan, locs, barcodeCodes, barcodeScan = null, repointed = [], expectedTotal = plan.totals.combinedBefore }) {
  const val = async (p) => (await db.ref(p).once("value")).val();
  const problems = [];
  const notes = [];
  const after = {};
  for (const r of plan.rows.filter((x) => x.action === "transfer")) {
    const q = (await val(`stock/${r.loc}/${KEEP_ID}/${r.size}`))?.qty ?? 0;
    (after[r.loc] ||= {})[r.size] = q;
    // The original keeps selling: a cell that differs from the plan is a note
    // to look at (a sale since the commit), not a failed merge (CodeRabbit).
    if (q !== r.originalAfter) notes.push(`${r.loc} ${r.size}: original holds ${q}, plan said ${r.originalAfter}`);
  }
  for (const loc of locs) if (await val(`stock/${loc}/${REMOVE_ID}`)) problems.push(`duplicate still has stock at ${loc}`);
  if ((await val(`products/${REMOVE_ID}/mergedInto`)) !== KEEP_ID) problems.push("duplicate is not marked mergedInto the original");
  if ((await val(`products/${KEEP_ID}/styleCodeNormalised`)) !== KEEP_STYLE_NORMALISED) problems.push("the original's style code changed");
  for (const code of barcodeCodes) {
    const row = await val(`barcodes/${code}`);
    if (row && row.productId !== KEEP_ID) problems.push(`barcode ${code} still points at ${row.productId}`);
  }
  if (barcodeScan) {
    const hits = (await db.ref("barcodes").orderByKey().startAt(barcodeScan.from).endAt(barcodeScan.to).once("value")).val() || {};
    for (const [code, row] of Object.entries(hits)) if (row && row.productId === REMOVE_ID) problems.push(`barcode ${code} still names the duplicate`);
  }
  for (const id of repointed) {
    const rq = await val(`refill_requests/${id}`);
    if (!rq || rq.productId !== KEEP_ID) problems.push(`request ${id} is not on the original`);
    else if (rq.status !== "open") notes.push(`request ${id} was ${rq.status || "changed"} during the run; it now names the original`);
  }
  const stillOpen = await openRequestsOn(db, REMOVE_ID);
  if (stillOpen.length) problems.push(`${stillOpen.length} open request(s) still name the duplicate`);
  // The original's whole count, location by location (its own node only).
  const originalByLoc = {};
  let originalTotal = 0;
  for (const loc of locs) {
    const n = sizeCells(await val(`stock/${loc}/${KEEP_ID}`));
    const t = Object.values(n).reduce((a, c) => a + (typeof c.qty === "number" ? c.qty : 0), 0);
    if (Object.keys(n).length) originalByLoc[loc] = t;
    originalTotal += t;
  }
  // The original keeps selling while this runs, so its total is compared with
  // its own count read just before the merge plus the units moved in, and a
  // difference is reported as something to look at (a sale or transfer during
  // the run), not as a failed merge (Sonnet review, a87dae26).
  const totalNote = originalTotal === expectedTotal ? null : `the original holds ${originalTotal} in all, expected ${expectedTotal}: check its movements during the run`;
  return { ok: problems.length === 0, problems, notes, totalNote, after, originalByLoc, originalTotal, expectedTotal };
}

async function openRequestsOn(db, pid) {
  const all = (await db.ref("refill_requests").orderByChild("productId").equalTo(pid).once("value")).val() || {};
  return Object.keys(all).filter((k) => all[k] && all[k].status === "open");
}

/**
 * `repointRequests` (Junid, 28 Nov 2026: "re-point references"): the open
 * refill requests on the duplicate move to the original in the SAME atomic
 * update as the stock, so the Refill Queue sends the very pairs they asked for,
 * now from the original's Central cell. Nothing about the requests changes but
 * the product id. Without it, any open request still blocks.
 */
export async function run(db, { apply, nowMs, repointRequests = false, log = console.log }) {
  const inv = await investigate(db, { sales: false });
  const out = planFrom(inv, { repointRequests });
  printPlan(out, log);
  if (!out.safeToApply) return { applied: false, refused: out.blockers, plan: out.plan };
  if (!apply) return { applied: false, dryRun: true, plan: out.plan };
  const planned = repointRequests ? inv.refs.openRequests : [];
  const plannedIds = planned.map((q) => q.id).sort();
  // Last look, immediately before the merge: the open requests on the
  // duplicate must be exactly the ones planned (none when not re-pointing).
  const lateOpen = (await openRequestsOn(db, REMOVE_ID)).sort();
  if (JSON.stringify(lateOpen) !== JSON.stringify(plannedIds)) {
    return { applied: false, refused: [`The open refill requests on the duplicate changed during preparation (${lateOpen.length} open, ${plannedIds.length} planned).`], plan: out.plan };
  }
  // The request fence: each planned request re-read by key BEFORE the merge
  // starts, never between the merge's stock fences and its commit (CodeRabbit,
  // #1029): the stock fences must be the last reads before the write. A send
  // against one of these requests after this point is a transfer out of the
  // duplicate's Central cell, which the merge's own loser-stock fence catches
  // and aborts on. A request closed in that instant is reported by verify.
  const requestFence = async () => {
    for (const q of planned) {
      const live = (await db.ref(`refill_requests/${q.id}`).once("value")).val();
      if (!live || live.status !== "open" || live.productId !== REMOVE_ID || (Number(live.sentQty) || 0) !== (Number(q.sentQty) || 0)) {
        return `Refill request ${q.id} changed while the merge was being prepared. Nothing was changed — try again.`;
      }
    }
    return null;
  };
  const extraUpdates = (updates) => {
    const mergeKey = Object.keys(updates).find((k) => k.startsWith("product_merges/"));
    const mergeId = mergeKey ? mergeKey.split("/")[1] : null;
    return requestRepointPaths(planned, { atMs: nowMs, by: ACTOR.uid, mergeId });
  };
  const barcodeCodes = Object.keys(inv.refs.barcodeRows || {});
  const locs = Object.keys((await db.ref("locations").once("value")).val() || {});
  const originalTotalNow = async () => {
    let t = 0;
    for (const loc of locs) for (const c of Object.values(sizeCells((await db.ref(`stock/${loc}/${KEEP_ID}`).once("value")).val()))) t += typeof c.qty === "number" ? c.qty : 0;
    return t;
  };
  const originalBeforeMerge = await originalTotalNow();
  const fenceProblem = await requestFence();
  if (fenceProblem) return { applied: false, refused: [fenceProblem], plan: out.plan };
  let res;
  try {
    res = await performMerge(narrowDb(db, { loserId: REMOVE_ID, barcodeCodes, note: MERGE_NOTE, extraUpdates }), {
      loserId: REMOVE_ID, survivorId: KEEP_ID, actor: ACTOR, nowMs,
    });
  } catch (err) {
    return { applied: false, refused: [String(err && err.message || err)], plan: out.plan };
  }
  // A request the scan wrote in the instant between the fence and the commit
  // (the scan skips merged products from now on): re-point it the same way.
  let lateRepointed = [];
  const lateLeft = [];
  if (repointRequests) {
    // Only a late request that is still open, on the duplicate, unsent and in
    // a size the original carries is moved; any other is left and listed.
    let late = [];
    try {
      const mapped = new Set((inv.sizeMap.pairs || []).map((p) => p.from));
      for (const id of await openRequestsOn(db, REMOVE_ID)) {
        const q = (await db.ref(`refill_requests/${id}`).once("value")).val();
        if (q && q.status === "open" && q.productId === REMOVE_ID && !(Number(q.sentQty) > 0) && mapped.has(String(q.size))) late.push(id);
        else lateLeft.push(id);
      }
      if (late.length) {
        await db.ref().update(requestRepointPaths(late.map((id) => ({ id })), { atMs: nowMs, by: ACTOR.uid, mergeId: res.mergeId }));
        lateRepointed = late;
      }
    } catch (err) {
      // The merge has committed; say which requests still need moving.
      lateRepointed = [];
      res.sweepError = `Late-request sweep failed (${String(err && err.message || err)}); still on the duplicate: ${late.join(", ") || "unknown"}`;
    }
  }
  const moved = (res.moved || []).reduce((a, m) => a + (Number(m.qty) || 0), 0);
  const check = await verify(db, { plan: out.plan, locs, barcodeCodes, barcodeScan: inv.refs.barcodeScan, repointed: [...plannedIds, ...lateRepointed], expectedTotal: originalBeforeMerge + moved });
  return { applied: true, result: res, repointed: plannedIds, lateRepointed, lateLeft, verify: check, plan: out.plan };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const require = adminRequire(import.meta.url);
  const admin = require("firebase-admin");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  const db = admin.database();
  const offset = (await db.ref(".info/serverTimeOffset").once("value")).val() || 0;
  const serverNowMs = () => Date.now() + offset;
  const r = await run(db, { apply: process.argv.includes("--apply"), repointRequests: process.argv.includes("--repoint-requests"), nowMs: serverNowMs() });
  console.log(JSON.stringify({ applied: r.applied, refused: r.refused, result: r.result, repointed: r.repointed, lateRepointed: r.lateRepointed, lateLeft: r.lateLeft, verify: r.verify }, null, 2));
  process.exit(r.refused || (r.verify && !r.verify.ok) ? 1 : 0); // totalNote is printed in verify, not an exit failure
}

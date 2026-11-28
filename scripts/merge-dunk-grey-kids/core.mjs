// ─── MERGE ONE DUPLICATE KIDS' DUNK INTO ITS ORIGINAL (Junid, 28 Nov 2026) ───
// A new box of "Nike SB dunk low grey small" (845013-100) was added as a new
// product, "Nike dunk low  grey and white" (double space, no style code). This
// module is the PURE half of the three scripts beside it (investigate → plan →
// apply). It holds no merge logic of its own: the merge itself is the app's
// existing server-side merge, functions/lib/product-merge.cjs (performMerge),
// used UNCHANGED. What lives here:
//
//   • the size map (same labels → 1:1; anything else is left unmapped, never
//     guessed);
//   • the dry-run plan, built with the merge's own disposition rule
//     (merge-disposition.cjs planMerge), so the plan cannot disagree with what
//     the merge will do — and the check that the combined total is unchanged;
//   • the blockers: every open reference that must be dealt with before the
//     duplicate can be merged away;
//   • narrowDb: a wrapper that keeps performMerge off whole-node reads. It
//     reads /barcodes and /style_code_index WHOLE to find the loser's rows; the
//     wrapper answers those two reads with only the loser's rows, read by key
//     (/barcodes/{code} for each code on the loser) and by the indexed
//     productId query. Every other read and the one atomic update pass
//     straight through, except that each merge movement gains a `note` naming
//     this merge. The movement's `reason` stays "product_merge" — other code
//     matches that exact string (scripts/repair-fulfil-credit-gap.mjs).
//
// KNOWN LIMITS of narrowDb (Sonnet review and CodeRabbit, #1029):
//   • /barcodes has no productId index. The rows handed to performMerge are
//     every code the duplicate names (size map, `barcode`, `printedBarcode`)
//     plus every row naming it in a narrow key range around those codes
//     (barcodeScanRange): codes are issued in sequence, so a printed label's
//     row sits next to the others. A row naming the duplicate far outside that
//     range would still be missed; verify re-reads the same range afterwards.
//   • style_code_index sibling entries naming the duplicate are not found by
//     the productId query. The duplicate has no style code (sameProductProblems
//     refuses one), and siblings are only added between products that share a
//     code, so there is none to miss.

import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { planMerge } = require("../../functions/lib/merge-disposition.cjs");

export const KEEP_ID = "p1795103464793";       // "Nike SB dunk low grey small", 845013-100
export const REMOVE_ID = "p1795600675612";     // "Nike dunk low  grey and white", no code
export const KEEP_STYLE_NORMALISED = "845013100";
export const KEEP_NAME = "Nike SB dunk low grey small";
export const REMOVE_NAME = "Nike dunk low  grey and white";
export const MERGE_NOTE = "Merge duplicate: 'Nike dunk low grey and white' into 845013-100";

const asQty = (c) => (c && typeof c.qty === "number" ? c.qty : 0);

/** A stock node's size cells ("_meta" and non-objects are bookkeeping). */
export function sizeCells(node) {
  const out = {};
  if (!node || typeof node !== "object") return out;
  for (const [k, v] of Object.entries(node)) if (k !== "_meta" && v && typeof v === "object") out[k] = v;
  return out;
}

/**
 * Size map. Identical labels map 1:1. A label on the duplicate that the
 * original does not carry is UNMAPPED — no C/EU/TD/PS conversion is attempted,
 * because none is certain from labels alone. RTDB drops an empty array, so a
 * missing `sizes` reads as [].
 */
export function mapSizes(removeSizes, keepSizes) {
  const keep = new Set((Array.isArray(keepSizes) ? keepSizes : []).map(String));
  const pairs = [];
  const unmapped = [];
  for (const s of (Array.isArray(removeSizes) ? removeSizes : []).map(String)) {
    if (keep.has(s)) pairs.push({ from: s, to: s }); else unmapped.push(s);
  }
  return { pairs, unmapped };
}

/** Is this the same shoe, by the facts on the two records? Reasons it is not. */
export function sameProductProblems(keep, remove) {
  const out = [];
  if (!keep) out.push("The original no longer exists.");
  if (!remove) out.push("The duplicate no longer exists.");
  if (!keep || !remove) return out;
  if (keep.mergedInto) out.push("The original was itself merged away.");
  if (remove.mergedInto) out.push("The duplicate was already merged away.");
  if (keep.styleCodeNormalised !== KEEP_STYLE_NORMALISED) out.push(`The original's style code is ${keep.styleCodeNormalised || "missing"}, not ${KEEP_STYLE_NORMALISED}.`);
  if (remove.styleCodeNormalised) out.push(`The duplicate carries a style code (${remove.styleCodeNormalised}) — it may be a different shoe.`);
  if (keep.categoryKey !== remove.categoryKey) out.push(`Different categories: ${keep.categoryKey} vs ${remove.categoryKey}.`);
  if (keep.brand !== remove.brand) out.push(`Different brands: ${keep.brand} vs ${remove.brand}.`);
  return out;
}

/**
 * The dry run, per location and size, using the merge's own rule.
 * `keepStock` / `removeStock`: { loc: rawNode }. `countedByLoc`: { loc: Set }.
 */
export function buildPlan({ keepStock, removeStock, countedByLoc, sizeMap }) {
  const mapped = new Set(sizeMap.pairs.map((p) => p.from));
  const removeCells = {};
  for (const [loc, node] of Object.entries(removeStock || {})) removeCells[loc] = sizeCells(node);
  const disposition = planMerge({ loserId: REMOVE_ID, survivorId: KEEP_ID, loserCells: removeCells, countedByLoc: countedByLoc || {} });
  const removedKeys = new Set();
  for (const row of disposition) for (const c of row.remove) removedKeys.add(`${row.loc}/${c.sizeKey}`);

  const rows = [];
  const unmappedHeld = [];
  for (const [loc, cells] of Object.entries(removeCells)) {
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const q = asQty(cell);
      const keepCell = sizeCells(keepStock?.[loc])[sizeKey] || null;
      const keepBefore = asQty(keepCell);
      if (!mapped.has(sizeKey) && q !== 0) unmappedHeld.push({ loc, size: sizeKey, qty: q });
      let action;
      if (q === 0) action = "empty-cell-dropped";
      else if (removedKeys.has(`${loc}/${sizeKey}`)) action = "counted-removal";
      else action = "transfer";
      rows.push({
        loc, size: sizeKey, duplicateQty: q, originalBefore: keepBefore,
        originalAfter: action === "transfer" ? keepBefore + q : keepBefore, action,
      });
    }
  }
  const sum = (stock) => Object.values(stock || {}).reduce((t, n) => t + Object.values(sizeCells(n)).reduce((a, c) => a + asQty(c), 0), 0);
  const keepTotal = sum(keepStock);
  const removeTotal = sum(removeStock);
  const keepAfter = keepTotal + rows.filter((r) => r.action === "transfer").reduce((a, r) => a + r.duplicateQty, 0);
  const negatives = rows.filter((r) => r.duplicateQty < 0);
  return {
    rows, unmappedHeld, negatives,
    countedRemovals: rows.filter((r) => r.action === "counted-removal"),
    totals: { keepBefore: keepTotal, removeBefore: removeTotal, combinedBefore: keepTotal + removeTotal, keepAfter, removeAfter: 0, combinedAfter: keepAfter },
    totalsUnchanged: keepTotal + removeTotal === keepAfter,
  };
}

/**
 * What stops the merge. Open references the merge does not carry over
 * itself (it carries barcodes, style-code claims and the duplicate-pair row)
 * must be resolved first, or the merge would leave live work pointing at a
 * hidden record. Each blocker is a sentence for the report.
 */
export function blockers({ problems, plan, refs, repointRequests = false }) {
  const out = [...(problems || [])];
  if (plan.unmappedHeld.length) out.push(`Sizes on the duplicate with no certain match on the original: ${plan.unmappedHeld.map((u) => `${u.loc} ${u.size}×${u.qty}`).join(", ")}.`);
  if (plan.countedRemovals.length) out.push(`The merge would write off ${plan.countedRemovals.length} cell(s) as already counted under the original, so the combined total would drop.`);
  if (plan.negatives.length) out.push(`The duplicate has negative cells: ${plan.negatives.map((n) => `${n.loc} ${n.size}=${n.duplicateQty}`).join(", ")}.`);
  if (!plan.totalsUnchanged) out.push("The combined total of the two products would change.");
  const r = refs || {};
  if (r.openRequests?.length && !repointRequests) out.push(`${r.openRequests.length} open refill request(s) name the duplicate. The Refill Queue sends with the request's own product id, so after the merge each would try to send from the duplicate's Central cell, which the merge deletes. Re-pointing or cancelling them is a refill-request change: Junid decides (CLAUDE.md).`);
  if (r.openRequests?.length && repointRequests) {
    // Re-pointing (Junid asked, 28 Nov 2026) changes only the product id: it is
    // safe only for a request nothing has been sent against yet, in a size the
    // original carries under the same label.
    const mapped = new Set((refs.sizeMapPairs || []).map((p) => p.from));
    const partly = r.openRequests.filter((q) => Number(q.sentQty) > 0);
    const odd = r.openRequests.filter((q) => !mapped.has(String(q.size)));
    if (partly.length) out.push(`${partly.length} open request(s) on the duplicate are partly sent: not re-pointed automatically.`);
    if (odd.length) out.push(`${odd.length} open request(s) on the duplicate are in a size the original does not carry: ${odd.map((q) => q.size).join(", ")}.`);
  }
  if (r.displayRegister?.length) out.push(`${r.displayRegister.length} display-register slot(s) name the duplicate.`);
  if (r.countedRecords?.length) out.push(`${r.countedRecords.length} hub-count record(s) name the duplicate.`);
  if (r.shopifyPublish) out.push("The duplicate has a Shopify publish record.");
  if (r.attention?.length) out.push(`The duplicate is on Attention list(s): ${r.attention.join(", ")}.`);
  if (r.cellHolds) out.push("The duplicate has online shelf holds.");
  if (r.targets?.length) out.push(`The duplicate has stock targets at: ${r.targets.join(", ")} (policy rows — Junid decides).`);
  if (r.openDuplicatePairsOther?.length) out.push(`Other open duplicate pairs name the duplicate: ${r.openDuplicatePairsOther.join(", ")}.`);
  return out;
}

/**
 * Keep performMerge off whole-node reads, and put the note on its movements.
 * `barcodeCodes`: the codes on the duplicate's own `barcodes` map — the rows
 * performMerge would find by scanning /barcodes. A row in /barcodes for the
 * duplicate that is NOT on its map would be missed, so the caller reads each
 * mapped row first and the investigation states the gap.
 */
export function narrowDb(db, { loserId, barcodeCodes, note, extraUpdates = null }) {
  const snap = (v) => ({ val: () => (v === undefined ? null : v), exists: () => v != null });
  const once = async (q) => (typeof q.get === "function" ? q.get() : q.once("value"));
  return {
    ref(path = "") {
      const p = String(path || "").replace(/^\/+|\/+$/g, "");
      if (p === "barcodes") {
        return { async get() {
          const out = {};
          for (const code of barcodeCodes) {
            const row = (await once(db.ref(`barcodes/${code}`))).val();
            if (row) out[code] = row;
          }
          return snap(Object.keys(out).length ? out : null);
        } };
      }
      if (p === "style_code_index") {
        return { async get() {
          return snap((await db.ref("style_code_index").orderByChild("productId").equalTo(loserId).once("value")).val());
        } };
      }
      // The Admin SDK refuses db.ref("") ("path argument was an invalid path"):
      // the root is db.ref() with no argument.
      if (p !== "") return db.ref(p);
      const real = db.ref();
      // Only update() is offered on the root: performMerge calls nothing else
      // there, and an Admin SDK Reference keeps its methods on the prototype,
      // so spreading it would copy none (Sonnet review, #1031).
      return {
        async update(updates) {
          const withNote = { ...updates };
          for (const [k, v] of Object.entries(updates)) {
            if (k.startsWith("stock_movements/merge_") && v && typeof v === "object") withNote[k] = { ...v, note };
          }
          // The request re-point rides in the merge's own single update, so the
          // stock move and the re-point land together or not at all. No read
          // happens here: the merge's stock fences stay the last reads before
          // the write (the request fence runs before the merge starts).
          if (extraUpdates) Object.assign(withNote, typeof extraUpdates === "function" ? extraUpdates(updates) : extraUpdates);
          return real.update(withNote);
        },
      };
    },
  };
}

/**
 * Root-update paths that re-point open refill requests from the duplicate to
 * the original. Only the product id changes; qty, size, requesting location,
 * source and status stay as they are. Each request keeps a record of the move
 * (`repointedFrom`) and gains a stamp in the app's own stamp shape
 * (src/device/deviceStamp.js), so the Refill Queue history shows it.
 */
export function requestRepointPaths(requests, { atMs, by, mergeId = null }) {
  const out = {};
  const stamp = { deviceId: "system-merge", personName: "System (duplicate merge)", atMs, action: "merge-repoint" };
  for (const q of requests) {
    out[`refill_requests/${q.id}/productId`] = KEEP_ID;
    out[`refill_requests/${q.id}/repointedFrom`] = { productId: REMOVE_ID, atMs, by, mergeId, note: MERGE_NOTE };
    out[`refill_requests/${q.id}/stamps/${atMs}_system-m`] = stamp;
  }
  return out;
}

/**
 * The /barcodes keys to look through for rows naming the duplicate. /barcodes
 * has no productId index and may not be read whole, so: every code the product
 * names (its size map, `barcode`, `printedBarcode`), plus a narrow key range
 * around them, because codes are issued in sequence and a printed label can
 * own a row that is missing from the product's own map (CodeRabbit, #1029).
 */
export function barcodeScanRange(product, pad = 60) {
  const named = new Set();
  for (const c of Object.values(product?.barcodes || {})) if (c) named.add(String(c));
  for (const f of ["barcode", "printedBarcode"]) if (product?.[f]) named.add(String(product[f]));
  const numeric = [...named].filter((c) => /^\d+$/.test(c));
  if (!numeric.length) return { named: [...named], range: null };
  const width = Math.max(...numeric.map((c) => c.length));
  const nums = numeric.map(Number);
  const lo = Math.max(0, Math.min(...nums) - pad);
  const hi = Math.max(...nums) + pad;
  return { named: [...named], range: { from: String(lo).padStart(width, "0"), to: String(hi).padStart(width, "0") } };
}

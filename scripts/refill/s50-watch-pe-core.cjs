// ─── S50-WATCH-PE — the pure half (Junid, 14 Dec 2026) ───────────────────────
//
// Junid: the Gucci and Calvin Klein watches (and any other watch in the same
// state) are TROPHY stock. The engine raised AUTO refill requests for them at
// Marathon PE. They do not belong at Marathon PE. He asked for the requests to
// go and for the cause to be fixed for WATCHES AT MARATHON PE ONLY.
//
// THE CAUSE, as the engine reads it. Since 30 Nov 2026 every policy leg is
// carried-only (policy-resolve.cjs carriedOnlyOf): a location keeps a product
// only where it already holds a stock CELL for it. So a watch is asked for at
// Marathon PE only when (a) a /stock/marathon-pe/{pid} cell exists — a qty-0
// seed or a zero left by a movement is enough — and (b) some watch policy
// speaks for Marathon PE (the watches category policy, the Watches
// subcategory run or the clothing size run). The live script prints which
// branch armed each watch (resolveTarget's `source`) and the PE cell's last
// movement, so the exact origin of each cell is on the record.
//
// THE FIX, at the source and for these watches at Marathon PE only: an
// explicit /stock_targets/marathon-pe/{pid}/{size} row of target 0 — the
// engine's own "deliberately excluded" stop, in exactly the shape the app's
// "Exclude here" button writes (src/components/stock/NoTargetQueue.jsx
// excludeHere). An explicit row is read BEFORE every category, subcategory,
// follow or clothing rule (refill-engine.cjs resolveTarget), so:
//   • the next scan raises nothing for that watch at Marathon PE, ever;
//   • the next scan withdraws each open engine request for it through the
//     engine's own close path — cancelled with cancelReason
//     "no_longer_needed", lock dropped, R### shop-refill order deleted. That is
//     an engine self-withdrawal: NO cooldown, NO rejection learning, NO
//     refusal write-off at the source (an Out of Stock tap would be all three);
//   • Trophy, every other store, every other category and every policy number
//     are untouched — no config is written.
// Nothing here changes request-creation logic or any policy value.
//
// Pure: no firebase, no I/O. The live wrapper is s50-watch-pe.mjs; the tests
// are functions/test/s50-watch-pe.test.cjs.
"use strict";

const PE = "marathon-pe";
const TROPHY = "trophy";
const BATCH_ID = "S50-WATCH-PE";

// The engine's own size-key fold (refill-engine.cjs encodeSizeKey): blank and
// one-size both read the "_" cell.
function sizeKey(size) {
  const s = String(size == null ? "" : size).trim();
  if (!s) return "_";
  return s.replace(/[.#$/\[\]\s]/g, "_");
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Is this catalogue record a watch? The category system's key first, then the
// subcategory the admin category screen writes, then the name keyword the
// catalogue's own classifier uses (src/utils/productCategory.js "Watches").
// A footwear record is never a watch, whatever its name says.
function isWatch(product) {
  if (!product || typeof product !== "object") return false;
  if (product.category === "Footwear") return false;
  const key = String(product.categoryKey || "").trim().toLowerCase();
  if (key === "watches" || key === "watch") return true;
  const sub = String(product.subcategory || "").trim().toLowerCase();
  if (sub === "watches" || sub === "watch") return true;
  return /\bwatch(es)?\b/i.test(String(product.name || ""));
}

// Units actually on the shelf in one location's cell map (negatives clamp to 0).
function unitsIn(cellMap) {
  let n = 0;
  for (const c of Object.values(cellMap || {})) n += Math.max(num(c && c.qty), 0);
  return n;
}

// Every open request AT MARATHON PE, keyed by product.
function openPeRequestsByPid(refillRequests) {
  const out = {};
  for (const [id, r] of Object.entries(refillRequests || {})) {
    if (!r || r.status !== "open" || r.requestingLocation !== PE || !r.productId) continue;
    (out[r.productId] = out[r.productId] || []).push({ id, ...r });
  }
  return out;
}

// The candidates: every WATCH with an open request or an open engine lock at
// Marathon PE. Products are looked up one by one by the caller (no whole-node
// read), so this takes the products it was handed and the pids it should ask
// about are returned first by candidatePids().
function candidatePids({ refillRequests, peOpenIndex }) {
  const pids = new Set(Object.keys(openPeRequestsByPid(refillRequests)));
  for (const pid of Object.keys(peOpenIndex || {})) pids.add(pid);
  return [...pids].sort();
}

// Did any unit of this request already leave for (or reach) Marathon PE?
// sentQty / fulfilledBy are written by the Refill Queue's send; a claim
// (`picking`) means a picker may be moving it now; `movementSeen` is the
// caller's read of the tranche movement id the send writes first.
function requestProgress(r, movementSeen) {
  const sent = Math.max(num(r && r.sentQty), num(r && r.fulfilledBy && (r.fulfilledBy.totalQty || r.fulfilledBy.qty)));
  return {
    sent,
    picking: !!(r && r.picking),
    movementSeen: !!movementSeen,
    touched: sent > 0 || !!(r && r.picking) || !!movementSeen,
  };
}

// The size keys a watch's stop row must cover at Marathon PE: every PE cell,
// every PE lock, every open PE request, and every catalogue size (so a future
// PE cell for another size is stopped too). Never empty — a watch with nothing
// else gets the one-size "_".
function stopSizeKeys({ product, peCells, peLocks, peRequests }) {
  const keys = new Set();
  for (const k of Object.keys(peCells || {})) keys.add(sizeKey(k));
  for (const k of Object.keys(peLocks || {})) keys.add(sizeKey(k));
  for (const r of peRequests || []) keys.add(sizeKey(r.size));
  for (const s of (product && Array.isArray(product.sizes) ? product.sizes : [])) keys.add(sizeKey(s));
  if (!keys.size) keys.add("_");
  return [...keys].sort();
}

// The stop row — byte-for-byte the shape of the app's "Exclude here" button
// (NoTargetQueue.jsx excludeHere), with this session named as the batch.
function stopRow(approvedAt) {
  return { target: 0, minQty: 0, source: "excluded", batchId: BATCH_ID, approvedBy: "Junid (S50-WATCH-PE)", approvedAt };
}

// One watch, judged. The verdicts:
//   "stop"            → write the PE stop rows; the next scan withdraws its
//                        open PE requests (no_longer_needed).
//   "stop_and_return" → the same, AND units already left for Marathon PE: the
//                        request is in flight (the engine leaves it to finish);
//                        what reached PE goes back to Trophy by transfer.
//   "homed_at_pe"     → Marathon PE holds units of it that no S50 request sent.
//                        Junid's STOP-AND-REPORT case: nothing is written.
//   "already_stopped" → every needed PE row already reads target 0.
//   "not_a_watch"     → out of scope; never touched.
function judgeWatch({ pid, product, peCells, trophyCells, peLocks, peRequests, peTargets, movementsSeen = {} }) {
  const name = (product && product.name) || pid;
  if (!isWatch(product)) return { pid, name, verdict: "not_a_watch" };
  const progress = (peRequests || []).map((r) => ({ id: r.id, size: r.size, ...requestProgress(r, movementsSeen[r.id]) }));
  const sentToPe = progress.reduce((t, p) => t + p.sent, 0);
  const peUnits = unitsIn(peCells);
  const trophyUnits = unitsIn(trophyCells);
  const keys = stopSizeKeys({ product, peCells, peLocks, peRequests });
  const peCellQty = Object.fromEntries(Object.entries(peCells || {}).map(([k, c]) => [sizeKey(k), num(c && c.qty)]));
  const base = { pid, name, sizes: keys, peCellQty, peUnits, trophyUnits, trophyCarries: !!trophyCells && Object.keys(trophyCells).length > 0, requests: progress };
  // Units at PE that our own requests did not send there: PE really holds it.
  if (peUnits > sentToPe) return { ...base, verdict: "homed_at_pe" };
  const missing = keys.filter((k) => !(peTargets && peTargets[k] && typeof peTargets[k].target === "number" && peTargets[k].target === 0));
  const touched = progress.some((p) => p.touched);
  if (!missing.length && !touched) return { ...base, verdict: "already_stopped", rowKeys: [] };
  return { ...base, verdict: touched ? "stop_and_return" : "stop", rowKeys: missing, returnUnits: Math.min(peUnits, sentToPe) };
}

// The one multi-path update the apply writes: stop rows only, PE only.
function stopUpdate(judged, approvedAt) {
  const upd = {};
  for (const j of judged) {
    if (j.verdict !== "stop" && j.verdict !== "stop_and_return") continue;
    for (const k of j.rowKeys || []) upd[`stock_targets/${PE}/${j.pid}/${k}`] = stopRow(approvedAt);
  }
  // Belt and braces: refuse anything that is not exactly a PE stop row —
  // stock_targets/marathon-pe/{pid}/{sizeKey}, each segment a plain RTDB key.
  const SEG = /^[^/.#$\[\]\s]+$/;
  for (const p of Object.keys(upd)) {
    const parts = p.split("/");
    if (parts.length !== 4 || parts[0] !== "stock_targets" || parts[1] !== PE || !SEG.test(parts[2]) || !SEG.test(parts[3])) {
      throw new Error(`S50 refuses a write outside Marathon PE stop rows: ${p}`);
    }
  }
  return upd;
}

// The return movement for units that reached PE — the server-side transfer
// writer's contract (functions/lib/admin-movement.cjs applyMovementAdmin):
// a transfer_out from Marathon PE to Trophy, idempotent by movement id.
function returnMovements(judged, actor) {
  const out = [];
  for (const j of judged) {
    if (j.verdict !== "stop_and_return" || !(j.returnUnits > 0)) continue;
    // One movement per PE cell that holds units, never more than reached it.
    let left = j.returnUnits;
    for (const k of j.sizes) {
      if (left <= 0) break;
      const have = Math.max(num(j.peCellQty && j.peCellQty[k]), 0);
      const qty = Math.min(have, left);
      if (qty <= 0) continue;
      out.push({ type: "transfer_out", productId: j.pid, size: k === "_" ? "_" : k, qty, from: PE, to: TROPHY,
        reason: "s50_watch_pe_return", movementId: `s50wpe_${j.pid}_${k}`, actor, link: { batchId: BATCH_ID } });
      left -= qty;
    }
  }
  return out;
}

// After the scan: is any WATCH still asked for at Marathon PE?
function verifyPe({ refillRequests, products }) {
  const stillOpen = [];
  for (const [pid, rows] of Object.entries(openPeRequestsByPid(refillRequests))) {
    if (isWatch(products && products[pid])) for (const r of rows) stillOpen.push({ id: r.id, pid, size: r.size, name: products[pid].name });
  }
  return stillOpen;
}

module.exports = {
  PE, TROPHY, BATCH_ID, sizeKey, isWatch, unitsIn, openPeRequestsByPid, candidatePids,
  requestProgress, stopSizeKeys, stopRow, judgeWatch, stopUpdate, returnMovements, verifyPe,
};

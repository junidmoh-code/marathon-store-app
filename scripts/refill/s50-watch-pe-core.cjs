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
//   • an open PE watch request with NO engine lock is never looked at by the
//     scan, so the script cancels it itself — by transaction, untouched only,
//     cancelReason "no_longer_needed", before-state saved (the
//     scan-only-cancel.mjs pattern). Customer-hold rows and anything someone
//     already started are left alone and reported;
//   • every OTHER watch with a Marathon PE stock cell and no units there gets
//     the same stop row, so the same branch cannot raise it next week;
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

// The engine's own size-key fold (refill-engine.cjs encodeSizeKey): a blank
// size reads the "_" cell. ("One Size" folds to "One_Size"; the one-size
// category policy always walks "_", so stopSizeKeys always adds it.)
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
// The engine arms by categoryKey (refill-engine.cjs policyCategoryKey), so a
// record that HAS one is a watch only if that key says so — the name never
// overrides it ("Watch Out tee", categoryKey tshirts, is not a watch).
function isWatch(product) {
  if (!product || typeof product !== "object") return false;
  if (product.category === "Footwear") return false;
  const key = String(product.categoryKey || "").trim().toLowerCase();
  if (key) return key === "watches" || key === "watch";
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

// Has anyone started on this request? Two places hold progress:
//   • the request row — sentQty / fulfilledBy (the Refill Queue's send), a
//     `picking` claim, and the tranche movement the send writes first;
//   • for a hub → store leg, its R### Shop Refill card on /orders — once a
//     plan is generated (clothingPlanGen), answered (clothingRefillStatus) or
//     moved past "incoming", the scan's close aborts on it
//     (refill-scan.cjs order transaction) and the request stays open.
// `order` is the caller's single read of orders/{lock.orderId} (or null).
function orderStarted(order) {
  return !!order && (order.clothingPlanGen != null || order.clothingRefillStatus != null || (order.status != null && order.status !== "incoming"));
}
function requestProgress(r, movementSeen, order) {
  const sent = Math.max(num(r && r.sentQty), num(r && r.fulfilledBy && (r.fulfilledBy.totalQty || r.fulfilledBy.qty)));
  const started = orderStarted(order);
  return {
    sent,
    picking: !!(r && r.picking),
    movementSeen: !!movementSeen,
    orderStarted: started,
    touched: sent > 0 || !!(r && r.picking) || !!movementSeen || started,
  };
}

// How each open PE request for a watch will be cleared:
//   "scan"      engine-locked and untouched → the next scan withdraws it
//               itself (no_longer_needed, R### card deleted, lock dropped);
//   "sweep"     a scan shadow row → the scan's own sweep drops it once the
//               stop row means it is no longer wanted;
//   "cancel"    open with NO engine lock and untouched → the scan never looks
//               at it (refill-engine.cjs lock-less pass), so this script
//               cancels it itself, by transaction, the scan-only-cancel way;
//   "customer"  raised from a customer hold / website order → NOT an AUTO
//               refill; left alone and reported;
//   "in_progress" someone has started on it → left to finish, reported; what
//               reaches PE comes back with --return.
function clearPath(r, locked, progress) {
  if (progress.touched) return "in_progress";
  if (r && r.shadow) return "sweep";
  if (r && r.createdFrom && r.createdFrom.via) return "customer";
  return locked ? "scan" : "cancel";
}
const untouchedRow = (r) => !!r && r.status === "open" && !(num(r.sentQty) > 0) && !r.picking && !r.fulfilledBy;

// The size keys a watch's stop row must cover at Marathon PE: every PE cell,
// every PE lock, every open PE request, every catalogue size (so a future PE
// cell for another size is stopped too), and always the one-size "_".
function stopSizeKeys({ product, peCells, peLocks, peRequests }) {
  const keys = new Set();
  for (const k of Object.keys(peCells || {})) keys.add(sizeKey(k));
  for (const k of Object.keys(peLocks || {})) keys.add(sizeKey(k));
  for (const r of peRequests || []) keys.add(sizeKey(r.size));
  for (const s of (product && Array.isArray(product.sizes) ? product.sizes : [])) keys.add(sizeKey(s));
  keys.add("_");   // one-size category policy always walks "_" (refill-engine.cjs)
  return [...keys].sort();
}

// The stop row — byte-for-byte the shape of the app's "Exclude here" button
// (NoTargetQueue.jsx excludeHere), with this session named as the batch.
// runId names the one --apply that wrote the row, so a rollback file can only
// ever undo its own rows (never a later apply's).
function stopRow(approvedAt, runId) {
  return { target: 0, minQty: 0, source: "excluded", batchId: BATCH_ID, runId: runId || null, approvedBy: "Junid (S50-WATCH-PE)", approvedAt };
}

// One watch, judged. The verdicts:
//   "stop"            → write the PE stop rows; each open PE request clears by
//                        its clearPath (scan / sweep / cancel), and any that
//                        someone already started is reported and left.
//   "homed_at_pe"     → Marathon PE holds units of it that no PE request sent
//                        there. For a watch WITH a PE request that is Junid's
//                        STOP-AND-REPORT case (the whole apply refuses); for a
//                        watch found only by its PE cell it is simply kept.
//   "already_stopped" → every needed PE row already reads target 0 and nothing
//                        is left for this script to cancel.
//   "not_a_watch"     → out of scope; never touched.
// `requested` says whether the watch has an open PE request or lock (Junid's
// list) or was found only because it has a PE stock cell (same state, not yet
// re-raised). peOrders: { requestId: orders/{orderId} } for the locked ones.
function judgeWatch({ pid, product, peCells, trophyCells, peLocks, peRequests, peTargets, movementsSeen = {}, peOrders = {} }) {
  const name = (product && product.name) || pid;
  if (!isWatch(product)) return { pid, name, verdict: "not_a_watch" };
  const lockedIds = new Set(Object.values(peLocks || {}).map((e) => e && e.refillId).filter(Boolean));
  const requests = (peRequests || []).map((r) => {
    const progress = requestProgress(r, movementsSeen[r.id], peOrders[r.id]);
    const locked = lockedIds.has(r.id);
    return { id: r.id, size: r.size, qty: num(r.qty), locked, shadow: !!r.shadow, via: (r.createdFrom && r.createdFrom.via) || null,
      ...progress, path: clearPath(r, locked, progress) };
  });
  const requested = requests.length > 0 || lockedIds.size > 0;
  // Units that can have come from our own PE requests: what was sent, and for
  // a started hub → store card, the whole card (it may already be delivered).
  const fromRequests = requests.reduce((t, r) => t + Math.max(r.sent, r.orderStarted ? r.qty : 0), 0);
  const peUnits = unitsIn(peCells);
  const trophyUnits = unitsIn(trophyCells);
  const keys = stopSizeKeys({ product, peCells, peLocks, peRequests });
  const peCellQty = Object.fromEntries(Object.entries(peCells || {}).map(([k, c]) => [sizeKey(k), num(c && c.qty)]));
  const base = { pid, name, requested, sizes: keys, peCellQty, peUnits, trophyUnits,
    trophyCarries: !!trophyCells && Object.keys(trophyCells).length > 0, requests,
    requestedQty: requests.reduce((t, r) => t + r.qty, 0) };
  if (peUnits > fromRequests) return { ...base, verdict: "homed_at_pe" };
  const rowKeys = keys.filter((k) => !(peTargets && peTargets[k] && typeof peTargets[k].target === "number" && peTargets[k].target === 0));
  const toCancel = requests.filter((r) => r.path === "cancel").length;
  if (!rowKeys.length && !toCancel) return { ...base, verdict: "already_stopped", rowKeys: [] };
  return { ...base, verdict: "stop", rowKeys };
}

// The open PE watch requests this script cancels itself (no engine lock,
// untouched, not a customer row): the scan never withdraws those.
function directCancels(judged) {
  const out = [];
  for (const j of judged) {
    if (j.verdict !== "stop" && j.verdict !== "already_stopped") continue;
    for (const r of j.requests || []) if (r.path === "cancel") out.push({ id: r.id, pid: j.pid, name: j.name, size: r.size });
  }
  return out;
}

// The cancel itself, as a transaction body (the scan-only-cancel.mjs pattern):
// a cold null writes nothing, a row someone touched since is left alone.
function cancelRequestTxn(cur, { nowIso, runId }) {
  if (cur == null) return null;
  if (!untouchedRow(cur) || cur.requestingLocation !== PE) return undefined;
  return { ...cur, status: "cancelled", cancelReason: "no_longer_needed", resolvedAt: nowIso,
    s50WatchPe: { at: nowIso, run: runId, batchId: BATCH_ID } };
}

// Rollback of one stop row: put back exactly what was there before, only while
// the row is still ours. A cold null (fresh process) must not abort for good.
function rollbackRowTxn(cur, before, runId) {
  if (cur == null) return null;
  if (cur.batchId !== BATCH_ID || !runId || cur.runId !== runId) return undefined;
  return before == null ? null : before;
}
function rollbackRequestTxn(cur, before, runId) {
  if (cur == null) return null;
  if (!cur.s50WatchPe || cur.s50WatchPe.run !== runId) return undefined;
  return before;
}

// The one multi-path update the apply writes: stop rows only, PE only.
function stopUpdate(judged, approvedAt, runId) {
  const upd = {};
  for (const j of judged) {
    if (j.verdict !== "stop") continue;
    for (const k of j.rowKeys || []) upd[`stock_targets/${PE}/${j.pid}/${k}`] = stopRow(approvedAt, runId);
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

// The return of units that reached Marathon PE on these requests — the
// server-side transfer writer's contract (functions/lib/admin-movement.cjs
// applyMovementAdmin): a transfer_out from Marathon PE to Trophy, idempotent
// by movement id. Worked from the APPLY FILE, not from open requests (they are
// gone once the scan clears them), so it can run any time after:
//   saved       the watch as judged at --apply (requestedQty, requested)
//   peCellsNow  stock/marathon-pe/{pid} now
//   returned    { sizeKey: [qty, qty, …] } — the S50 returns already written,
//               read back by id s50wpe_{pid}_{k}_{1..n}
// Never more than the S50 requests asked for, minus what already went back.
function returnMovements(saved, peCellsNow, returned, actor) {
  if (!saved || !saved.requested || saved.verdict !== "stop") return [];
  const already = Object.values(returned || {}).reduce((t, list) => t + list.reduce((a, q) => a + num(q), 0), 0);
  let left = Math.max(num(saved.requestedQty) - already, 0);
  const out = [];
  for (const [rawK, c] of Object.entries(peCellsNow || {}).sort()) {
    if (left <= 0) break;
    const k = sizeKey(rawK);
    const qty = Math.min(Math.max(num(c && c.qty), 0), left);
    if (qty <= 0) continue;
    const n = ((returned && returned[k]) || []).length + 1;
    out.push({ type: "transfer_out", productId: saved.pid, size: k, qty, from: PE, to: TROPHY,
      reason: "s50_watch_pe_return", movementId: `s50wpe_${saved.pid}_${k}_${n}`, actor, link: { batchId: BATCH_ID } });
    left -= qty;
  }
  return out;
}

// Every --apply writes its own file, and a later apply records a watch it
// finds already stopped as "already_stopped". So --return and --verify read
// ALL apply files and merge them per watch: a watch counts as requested if
// any apply saw a PE request for it, and its S50 requests are the union by id.
function mergeApplies(files) {
  const byPid = {};
  for (const f of files || []) {
    for (const j of (f && f.judged) || []) {
      if (!j || !j.pid) continue;
      const m = byPid[j.pid] || (byPid[j.pid] = { pid: j.pid, name: j.name, requested: false, verdict: "already_stopped", sizes: [], rowKeys: [], requests: [], trophyOpen: j.trophyOpen || [] });
      if (j.verdict === "stop") m.verdict = "stop";
      if (j.requested) m.requested = true;
      m.sizes = [...new Set([...m.sizes, ...(j.sizes || [])])].sort();
      m.rowKeys = [...new Set([...m.rowKeys, ...(j.rowKeys || [])])].sort();
      for (const r of j.requests || []) if (!m.requests.some((x) => x.id === r.id)) m.requests.push(r);
    }
  }
  for (const m of Object.values(byPid)) m.requestedQty = m.requests.reduce((t, r) => t + num(r.qty), 0);
  return Object.values(byPid).sort((a, b) => (a.pid < b.pid ? -1 : 1));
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
  orderStarted, requestProgress, clearPath, stopSizeKeys, stopRow, judgeWatch, directCancels,
  cancelRequestTxn, rollbackRowTxn, rollbackRequestTxn, stopUpdate, returnMovements, mergeApplies, verifyPe,
};

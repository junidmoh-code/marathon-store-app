// ─── "Item found": the stock put-back, ONCE (S90-PACKFIX, 17 Dec 2026) ──────────────────────────────────────
// The claim (functions/lib/online-item-found.cjs foundOrder) records ONE directive on the line (lines/{i}/itemFound/stock):
//   { state: "pending", kind: "writedown", loc, expectMvId }            a website not-found wrote this shelf down → restoreFound
//   { state: "pending", kind: "unavailable", loc, movementId, undoes }  the packer's "Not here" mark wrote it down → put exactly that back
//   { state: "none" }                                                     nothing provable was written down: no count changes
// resumeStock runs that directive and records the outcome. It is called by the callable right after the claim AND by the Mac mini's
// sweep (a callable that died after the claim would otherwise leave the piece out of the count and deduct it twice at the pack).
// Every writer skips a movement id it has seen, so any number of callers, in any order, put the piece back at most once.
"use strict";
const { restoreFound } = require("./web-writedown.cjs");
const { applyMovementAdmin } = require("./admin-movement.cjs");

const val = async (db, path) => (await db.ref(path).get()).val();
const cellQty = (c) => (c && typeof c.qty === "number" ? c.qty : 0);

/** Run the directive. → "restored" | "settled" (the count had moved on since: nothing added). Idempotent. */
async function runDirective(db, { orderKey, line, directive, by, nowIso }) {
  const sizeKey = String(line.sizeKey ?? "_");
  if (directive.kind === "writedown") {
    const r = await restoreFound(db, { pid: line.pid, sizeKey, loc: directive.loc, why: "item_found", by, ...(directive.expectMvId ? { expectMvId: directive.expectMvId } : {}) }, { nowIso });
    if (!r.ok) throw new Error(`put-back refused: ${r.reason}`);
    if (r.retry) throw new Error("the shelf moved while putting it back — retried on the next pass"); // stays pending, never recorded as settled
    return r.restored ? "restored" : "settled";
  }
  // The packer's Not here mark: put that one piece back — only while the shelf is still exactly as that write-down left it (or below
  // zero: a sale took a piece the count said was not there). A recount or a delivery since has already settled the count.
  const cellP = `stock/${directive.loc}/${line.pid}/${sizeKey}`;
  const cell = await val(db, cellP);
  const seen = await val(db, `stock_movements/${directive.movementId}`); // our own put-back, made by an earlier run
  const mine = cell && (cell.relMv === directive.movementId || cell.lastRelMv === directive.movementId); // an earlier run wrote the cell but died before the ledger row
  if (!seen && !mine && !(cell && (cell.mv === directive.undoes || cellQty(cell) < 0))) return "settled";
  const label = `#${(await val(db, `online_orders/${orderKey}/orderNumber`)) ?? orderKey}`;
  const res = await applyMovementAdmin(db, {
    type: "adjustment", productId: line.pid, size: line.size == null || line.size === "" ? "_" : String(line.size), sizeKey, qty: 1, to: directive.loc,
    ...(seen || mine ? {} : { expectQty: cellQty(cell), expectMv: cell?.mv ?? null }),
    movementId: directive.movementId, actor: by, actorRole: "admin", reason: `item found: online pick ${label} was in the packer's hands (undoes ${directive.undoes})`,
    link: { orderId: String(orderKey) },
  }, { nowIso });
  if (!res.ok) { if (res.reason === "cell_changed") return "settled"; throw new Error(`put-back refused: ${res.reason}`); }
  return "restored";
}

/**
 * Finish the put-back the claim on line `lineIndex` recorded, if it is still pending. → "restored" | "settled" | "none" | null (no claim)
 * `by` is who it is written as ("item_found:<uid>"; the sweep writes "item_found:sweep").
 */
async function resumeStock(db, { orderKey, lineIndex, by, now = Date.now() }) {
  const base = `online_orders/${orderKey}/lines/${lineIndex}`;
  const [line, rec] = await Promise.all([val(db, base), val(db, `${base}/itemFound/stock`)]);
  if (!line || !rec) return null;
  if (rec.state !== "pending") return rec.state;
  const outcome = await runDirective(db, { orderKey, line, directive: rec, by, nowIso: new Date(now).toISOString() });
  await db.ref(`${base}/itemFound/stock`).update({ state: outcome, doneAt: now });
  return outcome;
}

module.exports = { runDirective, resumeStock };

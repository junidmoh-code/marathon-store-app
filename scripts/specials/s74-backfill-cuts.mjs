// ─── S74 (Junid, 13 Dec 2026): start /special_cuts from the price history, and
// put back every price-cut special that new stock has ALREADY reached ────────
// Usage: node scripts/specials/s74-backfill-cuts.mjs            (dry run: prints the plan)
//        node scripts/specials/s74-backfill-cuts.mjs --apply    (writes; backup first)
// Reads by key only: price_history_index from SINCE, each batch by key,
// products/<pid>/<field> leaves, stock_movements by the ts index.
// 1. Replays every batch since SINCE through cutTracker.nextCuts → the cut
//    specials still live today (field's live price === its special price).
// 2. A tracked product with a supplier receipt AFTER its cut is put back to the
//    original price now (one bulk_change batch, undoable on Price History).
// 3. The rest are written to /special_cuts, so the receipt trigger ends them.
import { db } from "./_db.mjs";
import { createRequire } from "module";
import { writeFileSync, mkdirSync } from "fs";
const require = createRequire(import.meta.url);
const { nextCuts, planCutRevert, PRICE_FIELDS } = require("../../functions/specialRevert/cutTracker.cjs");
const { isSupplierReceipt } = require("../../functions/specialRevert/supplierReceipt.cjs");
const { normalizeNetwork, locationOf } = require("../../functions/lib/network-registry.cjs");
const { buildPriceBatch } = require("../../functions/specialRevert/priceBatch.generated.cjs");
const { batchIdFor } = require("../../functions/specialRevert/revertCore.cjs");

const SINCE = process.env.SINCE || "2026-11-15T00:00:00Z"; // S32's window start (pre-BF specials)
const APPLY = process.argv.includes("--apply");
const runId = `s74_${Date.now()}`;

const registry = normalizeNetwork((await db.ref("network").get()).val());
const idx = (await db.ref("price_history_index").orderByKey().startAt("pb_" + Date.parse(SINCE)).get()).val() || {};
const ids = Object.keys(idx).sort();
const cuts = {};
for (let i = 0; i < ids.length; i += 40) {
  const recs = await Promise.all(ids.slice(i, i + 40).map((id) => db.ref(`price_history/${id}`).get().then((s) => [id, s.val()])));
  for (const [id, rec] of recs) {
    if (!rec || !rec.lines) continue;
    const atMs = Number(rec.atMs) || Date.parse(rec.at);
    for (const [pid, line] of Object.entries(rec.lines)) {
      const r = nextCuts({ pid, cur: cuts[pid] || null, line, action: rec.restoredAt ? "restored" : rec.action, atMs, batchId: id });
      if (r.changed) { if (r.value) cuts[pid] = r.value; else delete cuts[pid]; }
    }
  }
}
// keep only fields still at the special price today
const live = {};
for (const pid of Object.keys(cuts)) {
  const [stockPrice, retailPrice, name] = await Promise.all(["stockPrice", "retailPrice", "name"].map((f) => db.ref(`products/${pid}/${f}`).get().then((x) => x.val())));
  live[pid] = { stockPrice, retailPrice, name };
  for (const f of PRICE_FIELDS) if (cuts[pid][f] && cuts[pid][f].special !== live[pid][f]) delete cuts[pid][f];
  if (!Object.keys(cuts[pid]).length) delete cuts[pid];
}
const firstCut = Math.min(...Object.values(cuts).flatMap((c) => Object.values(c).map((x) => x.setAtMs)));
const mv = Number.isFinite(firstCut) ? (await db.ref("stock_movements").orderByChild("ts").startAt(new Date(firstCut).toISOString()).get()).val() || {} : {};
const receipts = {};
for (const [id, m] of Object.entries(mv)) if (m && cuts[m.productId] && isSupplierReceipt(m, (l) => locationOf(registry, l))) (receipts[m.productId] ||= []).push({ id, ...m });

// Per field (CodeRabbit #1195): the first receipt after a field's own cut puts THAT field back; a field
// with no receipt after its cut stays tracked for the next delivery.
const revert = [], track = {};
for (const [pid, c] of Object.entries(cuts)) {
  const rs = (receipts[pid] || []).sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const from = {}, to = {}, fields = [], keep = {};
  let receipt = null;
  for (const f of PRICE_FIELDS) {
    if (!c[f]) continue;
    const r = rs.find((x) => !planCutRevert({ cuts: { [f]: c[f] }, live: live[pid], receiptMs: Date.parse(x.ts) }).skip);
    if (r) { from[f] = c[f].special; to[f] = c[f].original; fields.push(f); receipt ||= { id: r.id, ts: r.ts, to: r.to, size: r.size, qty: r.qty }; }
    else keep[f] = c[f];
  }
  if (fields.length) revert.push({ pid, name: live[pid].name, plan: { from, to, fields }, receipt, keep });
  if (Object.keys(keep).length) track[pid] = keep;
}
console.log(`cut specials live now: ${Object.keys(cuts).length}; already restocked → put back now: ${revert.length}; tracked for the next receipt: ${Object.keys(track).length}`);
for (const x of revert) console.log(`  REVERT ${x.pid} ${x.name}: ${JSON.stringify(x.plan.from)} → ${JSON.stringify(x.plan.to)} (received ${x.receipt.ts} into ${x.receipt.to})`);
for (const [pid, c] of Object.entries(track)) console.log(`  track  ${pid} ${live[pid].name}: ${Object.entries(c).map(([f, v]) => `${f} ${v.original}→${v.special}`).join(", ")}`);

mkdirSync(new URL("./backups/", import.meta.url), { recursive: true });
const backup = new URL(`./backups/${runId}.json`, import.meta.url);
writeFileSync(backup, JSON.stringify({ runId, since: SINCE, apply: APPLY, live: Object.fromEntries([...revert.map((x) => x.pid), ...Object.keys(track)].map((p) => [p, live[p]])), revert, track,
  specialCutsBefore: Object.fromEntries(await Promise.all(Object.keys(cuts).map(async (p) => [p, (await db.ref(`special_cuts/${p}`).get()).val()]))) }, null, 1));
console.log(`backup: ${backup.pathname}`);
if (!APPLY) process.exit(0);
// ONE-TIME (CodeRabbit #1196): applied once on 13 Dec 2026 (run s74_1797145035962, backup in backups/). Since then
// specialCutOnPriceBatch keeps /special_cuts current, and a second --apply would write from a stale read (its
// price write is not conditional on the tracking it planned from). Dry runs stay allowed for checking.
if (!process.env.S74_BACKFILL_AGAIN) { console.log("refused: this backfill was applied on 13 Dec 2026; set S74_BACKFILL_AGAIN=1 only after reading the note above"); process.exit(1); }

const nowMs = Date.now();
// Conditional writes (CodeRabbit #1195): each product is written only if its /special_cuts node and live
// prices are still what this run read; anything that moved since is skipped and reported, never overwritten.
let applied = 0, tracked = 0; const skipped = [];
for (const x of revert) {
  const nowLive = Object.fromEntries(await Promise.all(x.plan.fields.map(async (f) => [f, (await db.ref(`products/${x.pid}/${f}`).get()).val()])));
  if (x.plan.fields.some((f) => nowLive[f] !== x.plan.from[f])) { skipped.push(`${x.pid} price moved`); continue; }
  const built = buildPriceBatch({ batchId: batchIdFor(nowMs, `${runId}${x.pid}`), action: "bulk_change", at: new Date(nowMs).toISOString(), atMs: nowMs, by: null, byEmail: null,
    label: `[S74] Back to full price — new stock received since the special (${runId})`, lines: { [x.pid]: { name: x.name || "", from: x.plan.from, to: x.plan.to } } });
  await db.ref().update({ ...built.updates, [`price_reverts/s74_${x.pid}`]: { kind: "backfill", source: "price_cut", pid: x.pid, name: x.name || "", from: x.plan.from, to: x.plan.to, receipt: x.receipt, runId, atMs: nowMs } });
  applied++;
}
const readAtStart = JSON.parse((await import("fs")).readFileSync(backup, "utf8")).specialCutsBefore || {};
for (const pid of new Set([...revert.map((x) => x.pid), ...Object.keys(track)])) {
  const want = track[pid] || null;
  const tx = await db.ref(`special_cuts/${pid}`).transaction((cur) => {
    const was = readAtStart[pid] ?? null;
    if (cur !== null && JSON.stringify(cur) !== JSON.stringify(was)) return; // changed since read: leave it
    return want;
  }, undefined, false);
  if (!tx.committed) skipped.push(`${pid} special_cuts changed since read`); else if (want) tracked++;
}
console.log(`applied: ${applied} put back, ${tracked} tracked, ${skipped.length} skipped${skipped.length ? `: ${skipped.join("; ")}` : ""}`);
process.exit(0);

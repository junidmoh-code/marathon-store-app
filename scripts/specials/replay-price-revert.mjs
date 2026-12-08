// ─── Undo a /price_reverts run: replay its before-state ──────────────────────
//   node scripts/specials/replay-price-revert.mjs {runId}           # dry run
//   node scripts/specials/replay-price-revert.mjs {runId} --apply
// Writes the recorded before retailPrice back through the app's priceBatch
// restore (buildRestoreBatch: an audited "restore" batch that stamps the
// original as restored, so it cannot be double-reversed), and puts back any
// /specials entry the run removed.
import { db } from "./_db.mjs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { buildRestoreBatch, computeRestoreDrift } = require("../../functions/specialRevert/priceBatch.generated.cjs");
const { batchIdFor } = require("../../functions/specialRevert/revertCore.cjs");

const runId = process.argv[2]; const apply = process.argv.includes("--apply");
const run = runId && (await db.ref(`price_reverts/${runId}`).get()).val();
if (!run || !run.batchId) { console.error(`no applied run ${runId}`); process.exit(1); }
if (run.kind === "auto") { console.error("an automatic revert is a special_end batch: put the product back on special on the Specials card instead"); process.exit(1); }
const record = (await db.ref(`price_history/${run.batchId}`).get()).val();
const currentById = {};
for (const pid of Object.keys(record.lines || {})) currentById[pid] = (await db.ref(`products/${pid}`).get()).val() || {};
// Never force an old price over a product repriced (or put on special) since.
const drift = computeRestoreDrift(record, currentById);
const drifted = Array.isArray(drift) ? drift : Object.keys(drift || {});
if (drifted.length) { console.error("refused — changed since the revert:", JSON.stringify(drift)); process.exit(1); }
for (const pid of Object.keys(record.lines || {})) {
  if ((await db.ref(`specials/${pid}`).get()).val()) { console.error(`refused — ${pid} is on special now`); process.exit(1); }
}
const atMs = Date.now();
const built = buildRestoreBatch({ record, batchId: run.batchId, restoreBatchId: batchIdFor(atMs, "undo"), at: new Date(atMs).toISOString(), atMs, byEmail: `replay of ${runId}`, currentById });
const extra = {};
for (const [pid, b] of Object.entries(run.before || {})) if (b.specials) extra[`specials/${pid}`] = b.specials;
for (const [k, v] of Object.entries(built.updates)) if (k.startsWith("products/")) console.log(`${k} → ${v}`);
if (!apply) { console.log("dry run"); process.exit(0); }
await db.ref().update({ ...built.updates, ...extra, [`price_reverts/${runId}/status`]: "replayed", [`price_reverts/${runId}/replayedAtMs`]: atMs });
console.log("replayed");
process.exit(0);

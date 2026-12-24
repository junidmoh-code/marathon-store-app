// ─── S32 one-time: put group A back to full price ────────────────────────────
// Group A = on a pre-BF special, supplier stock received since, original price
// proven by the audited price_history line (find-restocked-specials.mjs).
//   node scripts/specials/find-restocked-specials.mjs --json /tmp/groups.json
//   node scripts/specials/revert-group-a.mjs /tmp/groups.json            # dry run
//   node scripts/specials/revert-group-a.mjs /tmp/groups.json --apply
// 1. writes the full before-state to /price_reverts/{runId} FIRST;
// 2. one bulk_change price batch through the app's priceBatch core (same atomic
//    price + price_history + index write as the Bulk Price card) — retailPrice
//    writes fire shopifyPriceDirty, so the website follows;
// 3. undo: node scripts/specials/replay-price-revert.mjs {runId} --apply
// A product whose live price moved since the scan is skipped, never forced.
import { db } from "./_db.mjs";
import { createRequire } from "module";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
const require = createRequire(import.meta.url);
const { buildManualRevertBatch } = require("../../functions/specialRevert/revertCore.cjs");

const file = process.argv[2];
const apply = process.argv.includes("--apply");
if (!file) { console.error("usage: revert-group-a.mjs groups.json [--apply]"); process.exit(1); }
const groupA = JSON.parse(readFileSync(file, "utf8")).filter((r) => r.group === "A");

const atMs = Date.now();
const runId = `s32_${atMs}`;
const before = {}; const rows = []; const skipped = [];
for (const r of groupA) {
  const p = (await db.ref(`products/${r.pid}`).get()).val();
  const special = (await db.ref(`specials/${r.pid}`).get()).val();
  if (!p || p.retailPrice !== r.current) { skipped.push({ pid: r.pid, name: r.name, why: `live price R${p?.retailPrice} ≠ scanned R${r.current}` }); continue; }
  if (special) { skipped.push({ pid: r.pid, name: r.name, why: "has a /specials entry — end it on the Specials card" }); continue; }
  before[r.pid] = { name: p.name || r.name, retailPrice: p.retailPrice ?? null, stockPrice: p.stockPrice ?? null, specials: special ?? null };
  rows.push(r);
}
for (const r of rows) console.log(`${r.pid} | ${r.name} | R${r.current} → R${r.original} | ${r.evidence}`);
for (const s of skipped) console.log(`SKIP ${s.pid} ${s.name}: ${s.why}`);
if (!rows.length) { console.log("nothing to revert"); process.exit(0); }
const built = buildManualRevertBatch({ rows, runId, atMs, byEmail: "S32 one-time revert" });
if (!apply) { console.log(`\ndry run — ${rows.length} product(s); batch ${Object.keys(built.updates).find((k) => k.startsWith("price_history/"))}`); process.exit(0); }

mkdirSync(new URL("./backups/", import.meta.url), { recursive: true });
writeFileSync(new URL(`./backups/${runId}.json`, import.meta.url), JSON.stringify({ runId, before, rows }, null, 2));
await db.ref(`price_reverts/${runId}`).set({ kind: "one_time", at: new Date(atMs).toISOString(), atMs, status: "before_written", before,
  rows: rows.map((r) => ({ pid: r.pid, name: r.name, from: r.current, to: r.original, evidence: r.evidence, firstReceipt: r.receipts[0] || null })) });
const batchId = Object.keys(built.updates).find((k) => k.startsWith("price_history/")).split("/")[1];
await db.ref().update({ ...built.updates, [`price_reverts/${runId}/status`]: "applied", [`price_reverts/${runId}/batchId`]: batchId });
for (const pid of Object.keys(before)) console.log(`${pid} now R${(await db.ref(`products/${pid}/retailPrice`).get()).val()}`);
console.log(`\napplied: run ${runId}, batch ${batchId}. Undo: node scripts/specials/replay-price-revert.mjs ${runId} --apply`);
process.exit(0);

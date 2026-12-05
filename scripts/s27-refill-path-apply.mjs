// ─── S27-HUBMOVE PART 2: new refill path for Marathon PE and Trophy (Junid, 5 Dec 2026) ──
// 1. Writes the rollback file FIRST: the switch's prior value and every open, untouched Central→shop first-batch row
//    as it stands (they are withdrawn by step 3).
// 2. Sets /config/refillEngine/firstBatchOffStores = { "marathon-pe": true, trophy: true }.
// 3. For each open Central→marathon-pe/trophy row read by scripts/s27-open-central-shop.mjs: runs the SERVER's own
//    trigger core (functions/lib/first-batch.cjs processFirstBatchRequest) — with the switch set it takes the PATH OFF
//    withdrawal: hub seeded, row withdrawn (first_batch_path_off, a reason → no rejection learned), shop lock released.
//    A row Central has started on (sentQty > 0) or a picker has claimed is left as it is (CAS in the core).
//   node scripts/s27-refill-path-apply.mjs --rows open.json --rollback rb.json            # dry run: prints what it would do
//   node scripts/s27-refill-path-apply.mjs --rows open.json --rollback rb.json --execute
//   Rollback: delete /config/refillEngine/firstBatchOffStores (the withdrawn rows are not re-opened: the scan raises
//   hub2←central and shop←hub2 from policy, as Junid asked).
import { readFileSync, writeFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1]; };
const EXECUTE = argv.includes("--execute");
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
const { processFirstBatchRequest, FIRST_BATCH_OFF_KEY } = req(join(ROOT, "functions", "lib", "first-batch.cjs"));
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const SHOPS = ["marathon-pe", "trophy"];
const rows = JSON.parse(readFileSync(opt("--rows"), "utf8"));
const rbFile = opt("--rollback");
const live = [];
for (const r of rows) { const cur = (await db.ref(`refill_requests/${r.id}`).once("value")).val(); if (cur) live.push({ id: r.id, row: cur }); }
const untouched = live.filter(({ row }) => row.status === "open" && SHOPS.includes(row.requestingLocation) && row.createdFrom?.firstBatch === true && !(Number(row.sentQty) > 0) && (row.sentQty == null || typeof row.sentQty === "number"));
const started = live.filter((x) => !untouched.includes(x) && x.row.status === "open");
console.log(JSON.stringify({ read: live.length, untouched: untouched.length, startedLeftAlone: started.length }));
if (!EXECUTE) process.exit(0);
if (existsSync(rbFile)) throw new Error("rollback exists: " + rbFile);
const prior = (await db.ref(`config/refillEngine/${FIRST_BATCH_OFF_KEY}`).once("value")).val();
const rb = { at: new Date().toISOString(), why: "Junid 5 Dec: Marathon PE and Trophy pull only from Hub 2; no first batch straight to the shop",
  switch: { path: `config/refillEngine/${FIRST_BATCH_OFF_KEY}`, before: prior, after: { "marathon-pe": true, trophy: true } },
  undoSwitch: `delete config/refillEngine/${FIRST_BATCH_OFF_KEY} (or set it back to 'before')`,
  rowsBefore: untouched.map(({ id, row }) => ({ id, row })), startedLeftAlone: started.map(({ id, row }) => ({ id, productId: row.productId, size: row.size, qty: row.qty, sentQty: row.sentQty, requestingLocation: row.requestingLocation })), results: [] };
writeFileSync(rbFile, JSON.stringify(rb, null, 1));
await db.ref(`config/refillEngine/${FIRST_BATCH_OFF_KEY}`).set({ "marathon-pe": true, trophy: true });
for (const { id } of untouched) {
  const res = await processFirstBatchRequest({ db, requestId: id, nowIso: new Date().toISOString() });
  rb.results.push({ id, ...res });
  writeFileSync(rbFile, JSON.stringify(rb, null, 1));
}
console.log(JSON.stringify({ withdrawn: rb.results.filter((r) => r.withdrawn).length, other: rb.results.filter((r) => !r.withdrawn).map((r) => [r.id, r.skipped || r.none || "?"]) }));
process.exit(0);

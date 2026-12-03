#!/usr/bin/env node
// [PRICEFIX] 3 Dec 2026: new shirts priced by mistake → stock 300, retail 350.
//   node scripts/pricefix/apply-tee-prices.mjs pid,pid,… [--apply]      (dry run without --apply)
// Same write as Admin → Pricing: buildPriceBatch (src/utils/priceBatch.js) makes ONE atomic update carrying the
// prices, /price_history/{batchId} and its index row, so Pricing → History → Restore undoes it. Reads and writes
// through the firebase CLI (the operator's login). The rollback file is written before anything is applied.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { buildPriceBatch, asStoredPrice } from "../../src/utils/priceBatch.js";

const APPLY = process.argv.includes("--apply");
const TO = { stockPrice: 300, retailPrice: 350 };
const PIDS = [...new Set(String(process.argv[2] || "").split(",").filter((p) => /^p\d{6,}$/.test(p)))];
if (!PIDS.length || PIDS.length > 300) { console.error("1–300 product ids, comma-separated"); process.exit(2); }
const cli = (args) => execFileSync("firebase", [...args, "--project", "marathon-club"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
const read = (path) => JSON.parse(cli(["database:get", path]) || "null");

const before = {}, lines = {};
for (const pid of PIDS) {
  const p = read(`/products/${pid}`);
  if (!p) throw new Error(`${pid}: no such product, nothing written`);
  if (p.category !== "Clothing") throw new Error(`${pid}: ${p.category}, not clothing, nothing written`);
  if (read(`/specials/${pid}`)) throw new Error(`${pid}: on special, nothing written`);
  const from = {}, to = {};
  for (const f of Object.keys(TO)) { const cur = asStoredPrice(p[f]); if (cur !== TO[f]) { from[f] = cur; to[f] = TO[f]; } }
  if (!Object.keys(to).length) { console.log(`${pid}: already right, skipped`); continue; }
  before[pid] = { name: p.name || "", stockPrice: p.stockPrice ?? null, retailPrice: p.retailPrice ?? null };
  lines[pid] = { name: p.name || "", from, to };
  console.log(pid, p.name, JSON.stringify(from), "→", JSON.stringify(to));
}
if (!Object.keys(lines).length || !APPLY) process.exit(0);

const ms = Date.now();
const batchId = `pb_${ms}_prcfix`;
const { updates } = buildPriceBatch({ batchId, action: "bulk_change", lines, label: "[PRICEFIX] Shirts priced wrongly on arrival", at: new Date(ms).toISOString(), atMs: ms });
const dir = join(homedir(), "marathon-rollbacks");
mkdirSync(dir, { recursive: true });
const rollback = join(dir, `pricefix-${ms}.json`);
writeFileSync(rollback, JSON.stringify({ batchId, before }, null, 2));
if (JSON.parse(readFileSync(rollback, "utf8")).batchId !== batchId) throw new Error("rollback file not readable, nothing written");
console.log("rollback:", rollback);
const f = join(tmpdir(), `${batchId}.json`);
writeFileSync(f, JSON.stringify(updates));
cli(["database:update", "/", f, "--force"]);
let bad = 0;
for (const pid of Object.keys(lines)) {
  const p = read(`/products/${pid}`);
  const ok = Object.entries(TO).every(([k, v]) => p[k] === v);
  if (!ok) bad += 1;
  console.log(ok ? "OK " : "BAD", pid, p.stockPrice, p.retailPrice);
}
console.log("batch", batchId, bad ? `${bad} NOT VERIFIED` : "all verified");
process.exit(bad ? 1 : 0);

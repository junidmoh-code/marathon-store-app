// ─── ADD "Kids" TO THE DISPLAY NAME OF KIDS' SNEAKER PRODUCTS (Junid, 5 Dec 2026 13:43) ───
// Display name only. NEVER touches styleCode / styleCodeNormalised, sizes, stock, barcodes.
// Same write the app's rename makes (functions/lib/product-rename.cjs: renameUpdate), by key over
// REST: no whole-node read, no rules change.
//   node scripts/kids-name-prefix.mjs <products-min.json> <out-dir>            DRY RUN (default): writes the plan + rollback file, changes nothing
//   node scripts/kids-name-prefix.mjs <products-min.json> <out-dir> --apply    applies the plan (rollback file is written FIRST)
//   node scripts/kids-name-prefix.mjs <rollback.json> --rollback               puts every old name back
// products-min.json: [{pid,name,categoryKey,category,productType,sizes,mergedInto}] read by key.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { planRename, renameUpdate, sameName, NAME_LOG_ROOT } = require("../functions/lib/product-rename.cjs");

const BASE = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const WHO = { personName: "S17-KIDSIZE (Junid, 5 Dec 2026 13:43: Kids in every kids product name)", deviceId: null, deviceVerified: false };
const token = () => execSync("gcloud auth application-default print-access-token").toString().trim();

// Kids' sneakers: the kids-shoes category, or footwear whose sizes are ALL in the kids EU run 24-35 AND
// that a person confirmed (EXTRA_PIDS). Anything else is listed as unsure, never renamed.
const EXTRA_PIDS = new Set(["p1784033288610"]);        // "Soccerboot kit", sizes 26-35 only
export function kidsRenamePlan(products) {
  const have = /\bkids?\b/i;
  const rename = [], already = [], twins = [];
  for (const p of products) {
    if (!p || p.mergedInto) continue;
    const kids = p.categoryKey === "kids-shoes" || EXTRA_PIDS.has(p.pid);
    if (!kids) continue;
    if (p.productType === "clothing" || p.category === "Clothing") continue;
    const old = String(p.name ?? "");
    if (have.test(old)) { already.push(p.pid); continue; }
    const to = ("Kids " + old.trim()).replace(/\s+/g, " ");
    const clash = products.find((o) => o.pid !== p.pid && !o.mergedInto && sameName(o.name, to));
    if (clash) { twins.push({ pid: p.pid, to, clash: clash.pid }); continue; }
    rename.push({ pid: p.pid, from: old, to });
  }
  return { rename, already, twins };
}

async function main() {
  const [a, b, ...flags] = process.argv.slice(2);
  if (flags.includes("--rollback") || b === "--rollback") {
    const R = JSON.parse(readFileSync(a, "utf8"));
    for (const r of R.rename) await casName(r.pid, r.to, r.from, "rollback");
    return;
  }
  const products = JSON.parse(readFileSync(a, "utf8"));
  const { rename, already, twins } = kidsRenamePlan(products);
  mkdirSync(b, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = `${b}/S17-kids-rename-rollback-${stamp}.json`;
  writeFileSync(file, JSON.stringify({ madeAt: stamp, rename, already, twins }, null, 1));
  console.log(`plan: rename ${rename.length}, already kids ${already.length}, twin clash ${twins.length}\nrollback file: ${file}`);
  for (const r of rename) console.log(`  ${r.pid}: "${r.from}" -> "${r.to}"`);
  if (!flags.includes("--apply")) { console.log("DRY RUN: nothing written"); return; }
  for (const r of rename) await casName(r.pid, r.from, r.to, "apply");
}

async function casName(pid, expectFrom, to, mode) {
  const H = { Authorization: `Bearer ${token()}` };
  // compare-and-set on the name (ETag), then the same multi-path update the app's rename writes.
  const g = await fetch(`${BASE}/products/${pid}.json`, { headers: { ...H, "X-Firebase-ETag": "true" } });
  const prod = await g.json();
  if (!prod || prod.mergedInto) { console.log(`  skip ${pid}: gone or merged`); return; }
  if (prod.name !== expectFrom) { console.log(`  SKIP ${pid}: name is now "${prod.name}", not "${expectFrom}"`); return; }
  const plan = planRename(prod, to, { from: expectFrom, isManager: true });
  if (!plan.ok || plan.noop) { console.log(`  skip ${pid}: ${plan.message || "no change"}`); return; }
  const nameUrl = `${BASE}/products/${pid}/name.json`;
  const ng = await fetch(nameUrl, { headers: { ...H, "X-Firebase-ETag": "true" } });
  const etag = ng.headers.get("etag");
  if ((await ng.json()) !== expectFrom) { console.log(`  SKIP ${pid}: name changed between reads`); return; }
  const put = await fetch(nameUrl, { method: "PUT", headers: { ...H, "if-match": etag, "Content-Type": "application/json" }, body: JSON.stringify(plan.to) });
  if (!put.ok) { console.log(`  FAIL ${pid}: name write refused (${put.status})`); return; }
  const now = Date.now();
  const prop = await (await fetch(`${BASE}/aiAssistant/nameProposals/${pid}.json`, { headers: H })).json();
  const u = renameUpdate({ pid, plan, now, key: `${now}_s17kids`, by: WHO, uid: "s17-kidsize-script", manager: true, proposal: prop, openRequests: 0 });
  const up = await fetch(`${BASE}/.json`, { method: "PATCH", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify(u) });
  if (!up.ok) {   // as setProductName does: never leave a name standing without its log entry
    const ng2 = await fetch(nameUrl, { headers: { ...H, "X-Firebase-ETag": "true" } });
    const etag2 = ng2.headers.get("etag");
    if ((await ng2.json()) !== plan.to) { console.log(`  FAIL ${pid}: log write refused (${up.status}); name changed since, NOT put back`); return; }
    const back = await fetch(nameUrl, { method: "PUT", headers: { ...H, "if-match": etag2, "Content-Type": "application/json" }, body: JSON.stringify(plan.from) });
    console.log(`  FAIL ${pid}: log write refused (${up.status}); ${back.ok ? "name put back" : `PUT-BACK FAILED (${back.status}), name is "${plan.to}" with no log entry`}`); return;
  }
  console.log(`  ${mode} ${pid}: "${plan.from}" -> "${plan.to}" ok`);
}
if (process.argv[1] && process.argv[1].endsWith("kids-name-prefix.mjs")) await main();

#!/usr/bin/env node
// ─── AF1 SET COUNT (Junid, 30 Nov 2026) ──────────────────────────────────────
// Junid's physical count at 09:25 SAST, 30 Nov 2026, for Nike Air Force 1 White
// (315122-111) and Yellow Logo (DD1525-100) at Central and Hub 1 (Hub 1 Yellow
// Logo untouched). final = counted − sales at that location and size after
// 09:25 on EITHER product. Writes ONLY through functions/lib/admin-movement.cjs
// applyMovementAdmin as fenced adjustments (expectQty = the cell read just
// before), reason "Physical count by Junid 30 Nov", server-clock timestamps.
//
// Sizes: Junid counted EU 36–45; cells are bare UK numbers and the app holds no
// conversion table (src/utils/shoeSize.js). Nike's men's chart rounded to the
// nearest cell folds EU 39 and 40 onto UK 6 and leaves 5.5 and 11 empty, so the
// ten EU sizes map one-to-one onto the product's ten cells, in order (printed).
//
// Reads: two cell nodes per location, and the ledger by the `ts` index from the
// count time only. Never the whole node.
//
//   node scripts/af1-set-count.mjs            # dry run
//   node scripts/af1-set-count.mjs --apply
import { createRequire } from "module";
import { adminRequire } from "./adminRequire.mjs";

const require = createRequire(import.meta.url);
const { applyMovementAdmin } = require("../functions/lib/admin-movement.cjs");

const WHITE = "p1777979694047", YL = "p1777979453080";
const COUNT_ISO = "2026-11-30T07:25:00.000Z";   // 09:25 SAST
const REASON = "Physical count by Junid 30 Nov";
const ACTOR = "system:af1-set-count-20261130";
const EU_TO_CELL = { 36: "3", 37: "4", 38: "5", 39: "5.5", 40: "6", 41: "7", 42: "8", 43: "9", 44: "10", 45: "11" };
const COUNT = {
  central: { [WHITE]: { 36: 21, 37: 15, 38: 24, 39: 9, 40: 9, 41: 8, 42: 8, 43: 0, 44: 2, 45: 4 }, [YL]: "zero" },
  hub1: { [WHITE]: { 36: 1, 37: 0, 38: 4, 39: 1, 40: 0, 41: 0, 42: 4, 43: 1, 44: 3, 45: 2 } },
};
const key = (s) => String(s).trim().replace(/[.#$/\[\]\s]/g, "_");
const label = (k) => k.replace(/_/g, ".");
const cellsOf = (raw) => {
  const out = {};
  const ents = Array.isArray(raw) ? raw.map((v, i) => [String(i), v]) : Object.entries(raw || {});
  for (const [k, v] of ents) if (v) out[k] = typeof v.qty === "number" ? v.qty : 0;
  return out;
};

const areq = adminRequire(import.meta.url);
const admin = areq("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const offset = (await val(".info/serverTimeOffset")) || 0;
const serverNowMs = () => Date.now() + offset;
const apply = process.argv.includes("--apply");

console.log("Size mapping EU → cell (UK):", Object.entries(EU_TO_CELL).map(([e, u]) => `${e}→${u}`).join(" "));

// Sales and other rows since the count, on the two products, at the two places.
const since = (await db.ref("stock_movements").orderByChild("ts").startAt(COUNT_ISO).once("value")).val() || {};
const sold = {}; const other = [];
for (const [id, m] of Object.entries(since)) {
  if (!m || (m.productId !== WHITE && m.productId !== YL) || id.startsWith("af1count20261130_")) continue;
  const loc = m.from || m.to;
  if (!["central", "hub1"].includes(m.from) && !["central", "hub1"].includes(m.to)) continue;
  if (m.type === "sold") { const k = `${m.from}/${key(m.size)}`; sold[k] = (sold[k] || 0) + Number(m.qty || 0); }
  else other.push(`${m.ts} ${m.type} ${m.productId === WHITE ? "White" : "YL"} ${m.from || ""}→${m.to || ""} size ${m.size} qty ${m.qty} ${m.reason || ""}`);
  void loc;
}
console.log("Sales since 09:25 (both products):", JSON.stringify(sold));
if (other.length) console.log("Other movements since 09:25 (NOT deducted):\n  " + other.join("\n  "));

const plan = [];
for (const [loc, byPid] of Object.entries(COUNT)) {
  for (const [pid, counted] of Object.entries(byPid)) {
    const cur = cellsOf(await val(`stock/${loc}/${pid}`));
    const targets = {};
    if (counted === "zero") for (const k of Object.keys(cur)) targets[k] = 0;
    else for (const [eu, n] of Object.entries(counted)) { const k = key(EU_TO_CELL[eu]); targets[k] = Math.max(0, n - (sold[`${loc}/${k}`] || 0)); }
    for (const [k, final] of Object.entries(targets)) {
      const before = cur[k] ?? 0;
      plan.push({ loc, pid, k, before, final, delta: final - before, sold: counted === "zero" ? 0 : sold[`${loc}/${k}`] || 0 });
    }
  }
}
const name = (pid) => (pid === WHITE ? "White" : "Yellow Logo");
for (const p of plan) console.log(`  ${p.loc.padEnd(8)} ${name(p.pid).padEnd(12)} ${label(p.k).padEnd(4)} ${p.before} → ${p.final}  (${p.delta >= 0 ? "+" : ""}${p.delta}${p.sold ? `, ${p.sold} sold after 09:25` : ""})`);
if (!apply) { console.log("DRY RUN — pass --apply to write."); process.exit(0); }

const stamp = serverNowMs();
const nowIso = new Date(stamp).toISOString();
const failed = [];
for (const p of plan.filter((x) => x.delta !== 0)) {
  const r = await applyMovementAdmin(db, {
    type: "adjustment", productId: p.pid, size: label(p.k), sizeKey: p.k, qty: Math.abs(p.delta),
    ...(p.delta > 0 ? { to: p.loc } : { from: p.loc }), expectQty: p.before,
    movementId: `af1count20261130_${p.loc}_${p.pid}_${p.k}`, actor: ACTOR, reason: REASON,
    link: { countedAt: COUNT_ISO, countedFinal: p.final },
  }, { nowIso });
  if (!r.ok) failed.push(`${p.loc} ${name(p.pid)} ${label(p.k)}: ${r.reason}${r.available != null ? ` (holds ${r.available})` : ""}`);
}
console.log("\nAFTER (re-read):");
let bad = 0;
for (const p of plan) {
  const c = await val(`stock/${p.loc}/${p.pid}/${p.k}`);
  const got = c && typeof c.qty === "number" ? c.qty : 0;
  if (got !== p.final) bad += 1;
  console.log(`  ${p.loc.padEnd(8)} ${name(p.pid).padEnd(12)} ${label(p.k).padEnd(4)} before ${p.before}  after ${got}${got !== p.final ? `  ≠ plan ${p.final}` : ""}`);
}
if (failed.length) console.log("REFUSED:\n  " + failed.join("\n  "));
process.exit(failed.length || bad ? 1 : 0);

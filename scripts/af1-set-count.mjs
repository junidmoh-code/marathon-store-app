#!/usr/bin/env node
// ─── AF1 SET COUNT (Junid, 30 Nov 2026) ──────────────────────────────────────
// Junid's physical counts (30 Nov 09:25 SAST; Central corrected to 29 Nov 11:09) for Nike Air Force 1 White
// (315122-111) and Yellow Logo (DD1525-100) at Central and Hub 1 (Hub 1 Yellow
// Logo untouched). final = counted − sales at that location and size after
// the count on EITHER product. Writes ONLY through functions/lib/admin-movement.cjs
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
// CORRECTION (Junid, 30 Nov 2026): the Central count was taken 29 Nov 11:09
// SAST, EU 44 = 23 (total 121). The run is now parameterised by count time and
// location, and per size
//   final = counted − sold since − sent OUT since (transfers / refill sends)
//           + arrived IN since (transfers in, receives), on either product.
// Rows written by this script (af1count…) and by the 29 Nov correction
// (af1fix20261129_…) are bookkeeping, not movement, and are left out; any other
// adjustment is listed, not counted.
//
//   node scripts/af1-set-count.mjs [--count 29nov|30nov] [--only central]   # dry run
//   node scripts/af1-set-count.mjs --count 29nov --only central --apply
import { createRequire } from "module";
import { adminRequire } from "./adminRequire.mjs";

const require = createRequire(import.meta.url);
const { applyMovementAdmin } = require("../functions/lib/admin-movement.cjs");

const WHITE = "p1777979694047", YL = "p1777979453080";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const RUNS = {
  "30nov": { iso: "2026-11-30T07:25:00.000Z", tag: "20261130", reason: "Physical count by Junid 30 Nov" },   // 09:25 SAST (superseded for Central)
  "29nov": { iso: "2026-11-29T09:09:00.000Z", tag: "20261129", reason: "Physical count by Junid 29 Nov 11:09 (correction)" },   // 11:09 SAST
  // Hub 3, 30 Nov 10:15 SAST, counted in UK sizes; sizes not listed are 0.
  "30nov-hub3": { iso: "2026-11-30T08:15:00.000Z", tag: "20261130h3", reason: "Physical count by Junid 30 Nov 10:15" },
};
const RUN = RUNS[arg("--count", "30nov")];
if (!RUN) throw new Error(`--count must be one of ${Object.keys(RUNS).join(", ")}`);
const COUNT_ISO = RUN.iso;
const REASON = RUN.reason;
const ACTOR = `system:af1-set-count-${RUN.tag}`;
const ONLY = arg("--only", null);
const EU_TO_CELL = { 36: "3", 37: "4", 38: "5", 39: "5.5", 40: "6", 41: "7", 42: "8", 43: "9", 44: "10", 45: "11" };
const COUNTS = {
  "30nov": {
    central: { [WHITE]: { 36: 21, 37: 15, 38: 24, 39: 9, 40: 9, 41: 8, 42: 8, 43: 0, 44: 2, 45: 4 }, [YL]: "zero" },
    hub1: { [WHITE]: { 36: 1, 37: 0, 38: 4, 39: 1, 40: 0, 41: 0, 42: 4, 43: 1, 44: 3, 45: 2 } },
  },
  "29nov": {
    central: { [WHITE]: { 36: 21, 37: 15, 38: 24, 39: 9, 40: 9, 41: 8, 42: 8, 43: 0, 44: 23, 45: 4 }, [YL]: "zero" },   // 121
  },
  // Junid's 4.5 × 1: White has no 4.5 cell at Hub 3 (nor in its size list), so
  // that pair is on 5, as he said. Total 35.
  "30nov-hub3": {
    hub3: { [WHITE]: { uk: { 3: 6, 4: 8, 5: 1, "5.5": 4, 7: 2, 8: 1, 10: 8, 11: 5 } }, [YL]: "zero" },
  },
};
const COUNT = Object.fromEntries(Object.entries(COUNTS[arg("--count", "30nov")]).filter(([loc]) => !ONLY || loc === ONLY));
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

// Movements since the count on either product, at the counted places. One
// SAST-free ts range, read in 6-hour slices (never the whole ledger).
const LOCS = Object.keys(COUNT);
const sold = {}, out = {}, inn = {}; const listed = [];
const bump = (o, k, q) => { o[k] = (o[k] || 0) + q; };
for (let t = Date.parse(COUNT_ISO), end = serverNowMs() + 60000; t < end; t += 6 * 3600e3) {
  const page = (await db.ref("stock_movements").orderByChild("ts").startAt(new Date(t).toISOString()).endAt(new Date(Math.min(t + 6 * 3600e3, end) - 1).toISOString()).once("value")).val() || {};
  for (const [id, m] of Object.entries(page)) {
    if (!m || (m.productId !== WHITE && m.productId !== YL)) continue;
    if (!LOCS.includes(m.from) && !LOCS.includes(m.to)) continue;
    const q = Number(m.qty || 0), k = key(m.size);
    const line = `${m.ts} ${m.type} ${m.productId === WHITE ? "White" : "YL"} ${m.from || ""}→${m.to || ""} size ${m.size} qty ${q} ${m.reason || ""}`;
    if (id.startsWith("af1count") || id.startsWith("af1fix20261129_")) continue;   // bookkeeping, not movement
    if (m.type === "adjustment") { listed.push(`NOT counted (adjustment): ${line}`); continue; }
    if (m.type === "sold") { if (LOCS.includes(m.from)) bump(sold, `${m.from}/${k}`, q); }
    else {
      if (LOCS.includes(m.from)) bump(out, `${m.from}/${k}`, q);   // transfer / refill send out, write-off
      if (LOCS.includes(m.to)) bump(inn, `${m.to}/${k}`, q);       // transfer in, receive, return
    }
    listed.push(line);
  }
}
console.log(`Count time ${COUNT_ISO}; places ${LOCS.join(", ")}`);
console.log(`Movements since the count (${listed.length}):` + (listed.length ? "\n  " + listed.join("\n  ") : " none"));

const plan = [];
for (const [loc, byPid] of Object.entries(COUNT)) {
  for (const [pid, counted] of Object.entries(byPid)) {
    const cur = cellsOf(await val(`stock/${loc}/${pid}`));
    const targets = {};
    if (counted === "zero") for (const k of Object.keys(cur)) targets[k] = 0;
    else if (counted.uk) {
      // UK sizes as counted; every other existing cell was counted at 0.
      for (const k of Object.keys(cur)) targets[k] = 0;
      for (const [uk, n] of Object.entries(counted.uk)) targets[key(uk)] = n;
      for (const k of Object.keys(targets)) { const c = `${loc}/${k}`; targets[k] = { counted: targets[k], out: (sold[c] || 0) + (out[c] || 0), in: inn[c] || 0 }; }
    }
    else for (const [eu, n] of Object.entries(counted)) { const k = key(EU_TO_CELL[eu]); const c = `${loc}/${k}`; targets[k] = { counted: n, out: (sold[c] || 0) + (out[c] || 0), in: inn[c] || 0 }; }
    for (const [k, t] of Object.entries(targets)) {
      const before = cur[k] ?? 0;
      const tt = typeof t === "number" ? { counted: t, out: 0, in: 0 } : t;
      const final = Math.max(0, tt.counted - tt.out + tt.in);
      plan.push({ loc, pid, k, before, final, delta: final - before, ...tt });
    }
  }
}
const name = (pid) => (pid === WHITE ? "White" : "Yellow Logo");
const row = (p, after) => `  ${p.loc.padEnd(8)} ${name(p.pid).padEnd(12)} ${label(p.k).padEnd(4)} counted ${String(p.counted).padStart(3)}  out since ${String(p.out).padStart(2)}  in since ${String(p.in).padStart(2)}  before ${String(p.before).padStart(3)}  after ${String(after).padStart(3)}`;
for (const p of plan) console.log(row(p, p.final) + (p.delta ? `  (${p.delta > 0 ? "+" : ""}${p.delta})` : ""));
if (!apply) { console.log("DRY RUN — pass --apply to write."); process.exit(0); }

const stamp = serverNowMs();
const nowIso = new Date(stamp).toISOString();
const failed = [];
for (const p of plan.filter((x) => x.delta !== 0)) {
  const r = await applyMovementAdmin(db, {
    type: "adjustment", productId: p.pid, size: label(p.k), sizeKey: p.k, qty: Math.abs(p.delta),
    ...(p.delta > 0 ? { to: p.loc } : { from: p.loc }), expectQty: p.before,
    movementId: `af1count${RUN.tag}_${p.loc}_${p.pid}_${p.k}`, actor: ACTOR, reason: REASON,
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
  console.log(row(p, got) + (got !== p.final ? `  ≠ plan ${p.final}` : ""));
}
if (failed.length) console.log("REFUSED:\n  " + failed.join("\n  "));
process.exit(failed.length || bad ? 1 : 0);

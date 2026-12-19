// ─── S126-DISPLAYRESET: remove EVERY Marathon display registration (Junid, 19 Dec 2026) ───
// Marathon division = Marathon PE + Trophy (network section 2), hubs Hub 1 + Hub 2. Staff re-register
// from zero in the Display Registration card. Nothing is deleted except the displaySent markers
// (backed up); every other record is closed / tombstoned / retired and keeps its history.
//
// WHAT A REGISTRATION IS (everything below is cleared; the list is also in the report):
//   1. settings/displayRows/{store}/{pid}/{rowId}   status "open"  → CLOSED, reason "reset" (row + events kept)
//      — the Display Registration card, the Marathon missing list, the POS and the till rules read this.
//   2. settings/displaySlots/{store}/{pid}          live slot      → TOMBSTONED (size/sizeKey null, prevSize kept)
//      — the assistant-view display sign, last-pair / two-week pop-ups, the count's off-shelf evidence read this.
//   3. settings/displaySent/division_2/{pid}        sent marker    → removed (backed up) — the sign also draws
//      from a send nobody registered for 14 days; clearDivisionSend removes the same node on an undo.
//   4. settings/hubSneakerCount/register/{hub1,hub2}/{pid__size}  qty>0 → retired: qty 0 + retiredAt, ROW KEPT
//      (exactly what the app's own removeDisplayFact writes). Keeping the row keeps HubCleanup's create-once
//      guard AND its deterministic movement id, so re-registering can never book a unit.
// NOT touched: /stock, /stock_movements, orders / display requests / display_requests_open, displayRows history
//   (closed rows, events), displayRows_meta, displaySellDaily, anything of Concrete / Pine / Hub 3, rules.
//
//   node scripts/display/s126-marathon-reset.mjs                       # dry run → counts + plan file (no writes)
//   node scripts/display/s126-marathon-reset.mjs --apply               # backup (new file) → write → undo log
//   node scripts/display/s126-marathon-reset.mjs --restore <backup.json> [--apply]   # restore script
//   node scripts/display/s126-marathon-reset.mjs --verify              # read-only: counts what is still registered
// Reads per key (shallow key list + one read per product/key); never a whole node.
import fs from "fs";
import { createRequire } from "module";
import { db, admin } from "../specials/_db.mjs";
import { shallowKeys } from "../lib/rtdbPaged.mjs";
import { planMarathonReset, DIV2_STORES, DIV2_HUBS, DIV_KEY, BY, VIA, REASON, WRITE_PREFIXES } from "./s126-reset-core.mjs";
const require = createRequire(import.meta.url);
const { loadNetwork } = require("../../functions/lib/network-load.cjs");
const { listLocations } = require("../../functions/lib/network-registry.cjs");

const RB = process.env.HOME + "/marathon-rollbacks/2026-12-19-S126-DISPLAYRESET";
fs.mkdirSync(RB, { recursive: true });
const argv = process.argv;
const APPLY = argv.includes("--apply");
const arg = (n) => { const i = argv.indexOf(n); return i > 0 ? argv[i + 1] : null; };
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const val = async (p) => (await db.ref(p).once("value")).val();
const sameJson = (a, b) => stable(a) === stable(b);
// RTDB never stores null fields, so compare with nulls (and empty objects) dropped, keys sorted.
function strip(v) {
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v).sort()) { const x = strip(v[k]); if (x !== null && x !== undefined) o[k] = x; } return Object.keys(o).length ? o : null; }
  return v === undefined ? null : v;
}
function stable(v) { return JSON.stringify(strip(v)); }
const guard = (p) => { if (!WRITE_PREFIXES.some((pre) => p.startsWith(pre))) throw new Error(`refusing to write outside the display records: ${p}`); };

/** Run fn over items, at most n at a time. */
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (;;) { const k = i++; if (k >= items.length) return; out[k] = await fn(items[k], k); } }));
  return out;
}
const coldSafe = (fn) => (cur) => (cur === null ? null : fn(cur));

// ── RESTORE ────────────────────────────────────────────────────────────────
if (arg("--restore")) {
  const backup = JSON.parse(fs.readFileSync(arg("--restore"), "utf8"));
  const only = arg("--only");                      // a product id: restore just that product (test / partial undo)
  const log = backup.writes.filter((w) => !only || w.pid === only);   // [{ path, before, after }]
  let ok = 0, skipped = 0, already = 0;
  await pool(log, 8, async (w) => {
    guard(w.path);
    const cur = await val(w.path);
    if (sameJson(cur, w.before)) { already++; return; }
    if (!sameJson(cur, w.after)) { skipped++; console.log(`skip ${w.path}: changed since the reset (a newer registration)`); return; }
    if (!APPLY) { ok++; return; }
    const t = await db.ref(w.path).transaction((c) => (c === null ? (w.after === null ? w.before : null) : (sameJson(c, w.after) ? w.before : undefined)));
    if (t.committed) ok++; else { skipped++; console.log(`skip ${w.path}: changed during restore`); }
  });
  console.log(`${APPLY ? "RESTORE" : "RESTORE DRY RUN"}: ${ok} path(s) ${APPLY ? "restored" : "restorable"}, ${already} already as before, ${skipped} skipped, of ${log.length}`);
  process.exit(0);
}

// ── READ THE STATE (shallow keys, then one read per key) ───────────────────
const reg = await loadNetwork(db, { fresh: true });
const sec2 = listLocations(reg, { type: "store", section: 2 }).map((l) => l.id).sort();
if (stable(sec2) !== stable([...DIV2_STORES].sort())) throw new Error(`network section 2 stores are ${sec2}, expected ${DIV2_STORES}; stopping`);
const app = admin.app();
const state = { slots: {}, rows: {}, sent: {}, register: {} };
const t0 = Date.now();
for (const store of DIV2_STORES) {
  const sk = await shallowKeys(app, `settings/displaySlots/${store}`);
  state.slots[store] = Object.fromEntries(await pool(sk, 20, async (pid) => [pid, await val(`settings/displaySlots/${store}/${pid}`)]));
  const rk = await shallowKeys(app, `settings/displayRows/${store}`);
  state.rows[store] = Object.fromEntries(await pool(rk, 20, async (pid) => [pid, await val(`settings/displayRows/${store}/${pid}`)]));
}
{
  const sk = await shallowKeys(app, `settings/displaySent/${DIV_KEY}`);
  state.sent = Object.fromEntries(await pool(sk, 20, async (pid) => [pid, await val(`settings/displaySent/${DIV_KEY}/${pid}`)]));
}
for (const hub of DIV2_HUBS) {
  const kk = await shallowKeys(app, `settings/hubSneakerCount/register/${hub}`);
  state.register[hub] = Object.fromEntries(await pool(kk, 20, async (k) => [k, await val(`settings/hubSneakerCount/register/${hub}/${k}`)]));
}
console.log(`read in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

const nowIso = new Date().toISOString();
const plan = planMarathonReset(state, nowIso);

if (argv.includes("--verify")) {
  const s = plan.counts;
  console.log(JSON.stringify({ stillRegistered: s }, null, 1));
  process.exit(s.total === 0 ? 0 : 3);
}

// ── DRY RUN OUTPUT ─────────────────────────────────────────────────────────
console.log("PLAN (per store of record):");
console.log(JSON.stringify(plan.counts, null, 1));
const planFile = `${RB}/plan-${stamp}.json`;
if (!APPLY) {
  fs.writeFileSync(planFile, JSON.stringify({ at: nowIso, counts: plan.counts, writes: plan.writes.map((w) => ({ path: w.path, kind: w.kind, pid: w.pid })) }, null, 1), { flag: "wx" });
  console.log(`dry run only; plan file ${planFile}; nothing written`);
  process.exit(0);
}

// ── APPLY: backup first (new file, never overwritten), then write, then undo log ──
const backupFile = `${RB}/before-state-${stamp}.json`;
fs.writeFileSync(backupFile, JSON.stringify({
  note: "S126-DISPLAYRESET before-state. writes[].before is the full raw record at each path (null = path did not exist); restore with --restore <this file> --apply. history = full row ledgers of every touched product.",
  at: nowIso, counts: plan.counts, writes: plan.writes.map((w) => ({ path: w.path, kind: w.kind, store: w.store, pid: w.pid, before: w.before, after: w.after })),
  products: plan.backupRows,
}), { flag: "wx" });
console.log(`before-state saved: ${backupFile} (${(fs.statSync(backupFile).size / 1e6).toFixed(1)} MB)`);

const done = [];
let skippedChanged = 0;
await pool(plan.writes, 10, async (w) => {
  guard(w.path);
  const t = await db.ref(w.path).transaction((cur) => (cur === null ? null : (sameJson(cur, w.before) ? w.after : undefined)));
  if (t.committed && sameJson(t.snapshot.val(), w.after)) done.push(w.path); else skippedChanged++;
});
console.log(`written ${done.length} of ${plan.writes.length}; ${skippedChanged} changed since read (picked up by the next pass)`);
fs.writeFileSync(`${RB}/applied-${stamp}.json`, JSON.stringify({ at: nowIso, written: done, skippedChanged }), { flag: "wx" });
process.exit(0);

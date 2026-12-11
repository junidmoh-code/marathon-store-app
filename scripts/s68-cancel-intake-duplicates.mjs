// ─── S68: CANCEL THE NEW-STOCK SOURCE REQUESTS THE S66 INTAKE RAISED (Junid, 11 Dec 2026) ──
// Junid 10:47: "any 'New stock → shop' card in Source for a product that was
// just added is wrong by design … cancel the existing ones (never fulfil them)."
//
// TARGET — every /refill_requests row raised since --since (default 2026-12-10
// 00:00 SAST) that is
//   • OPEN and carries createdFrom.intake === true (only the S66/S67 intake
//     auto-solve ever wrote that flag);
//   • untouched: nothing sent and no pick in progress (shop-source-rule.cjs).
//     A touched row is LISTED and left alone.
// For each target:
//   1. the whole record is BACKED UP to the --backup file before anything changes;
//   2. it is closed with refill-scan.cjs closeRequestTxn (imported, not copied):
//      status "cancelled", cancelReason "intake_moved_on_the_spot". A cancel
//      reason marks it as a withdrawal, not a person's refusal, so no reject
//      streak or refusal write-off follows. requireUntouched: a pick that lands
//      in between wins;
//   3. its engine lock is released, only while it still names this request.
// Then the qty-0 SEED cells that the same intake record wrote (settings/autosolve/
// intake/{pid}/seeds) are removed, only while each is still the untouched seed
// (mv "seed", qty 0, v 0) and backed up first. This is what Junid's own Undo
// removes. A seed left behind would let the scan treat the new product as placed
// there and raise the same card again.
// Nothing here moves stock. Hub 2 rows the SCAN raised (createdFrom.engine) are
// not intake rows and are not touched.
//
//   node scripts/s68-cancel-intake-duplicates.mjs                    # dry run
//   node scripts/s68-cancel-intake-duplicates.mjs --execute --backup docs/s68-cleanup-backup.json
import { writeFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const EXECUTE = argv.includes("--execute");
const SINCE = opt("--since") || "2026-12-09T22:00:00Z";
const BACKUP = opt("--backup");
const CANCEL_REASON = "intake_moved_on_the_spot";
if (EXECUTE && !BACKUP) { console.error("--execute needs --backup <file>: every record is backed up first."); process.exit(1); }
if (EXECUTE && existsSync(BACKUP)) { console.error(`${BACKUP} exists — refusing to overwrite a backup.`); process.exit(1); }

const req = adminRequire(import.meta.url);
const { _closeRequestTxn: closeRequestTxn } = req(join(ROOT, "functions", "refill-scan.cjs"));
const { requestUntouched, pickInProgress } = req(join(ROOT, "functions", "lib", "shop-source-rule.cjs"));
const ILLEGAL = /[.#$[\]/\s]/g;
const engineKey = (s) => { const v = s == null ? "" : String(s).trim(); return !v ? "_" : v.replace(ILLEGAL, "_"); };

const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
const keyAt = (ms) => { let s = ""; for (let i = 0; i < 8; i++) { s = PUSH[ms % 64] + s; ms = Math.floor(ms / 64); } return s; };

const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const once = async (p) => (await db.ref(p).once("value")).val();

(async () => {
  const nowMs = Date.now();
  const rows = (await db.ref("refill_requests").orderByKey().startAt(keyAt(Date.parse(SINCE))).once("value")).val() || {};
  const targets = [], skipped = [];
  const pids = new Set();
  for (const [id, r] of Object.entries(rows)) {
    if (!r || r.status !== "open" || r.createdFrom?.intake !== true) continue;
    const name = await once(`products/${r.productId}/name`);
    const row = { id, dest: r.requestingLocation, pid: r.productId, name, size: r.size, qty: r.qty, via: r.createdFrom?.via || null, createdAt: r.createdAt, record: r };
    if (!requestUntouched(r, nowMs)) skipped.push({ ...row, why: pickInProgress(r, nowMs) ? "pick in progress" : `already sent ${r.sentQty}` });
    else { targets.push(row); pids.add(r.productId); }
  }
  // The seeds the intake records wrote for those products.
  const seeds = [];
  for (const pid of pids) {
    const rec = await once(`settings/autosolve/intake/${pid}`);
    for (const [loc, keys] of Object.entries(rec?.seeds || {})) {
      for (const k of Object.keys(keys || {})) {
        const cell = await once(`stock/${loc}/${pid}/${k}`);
        const untouched = !!cell && cell.mv === "seed" && Number(cell.qty) === 0 && Number(cell.v || 0) === 0;
        seeds.push({ path: `stock/${loc}/${pid}/${k}`, loc, pid, key: k, cell, untouched });
      }
    }
  }

  console.log(`# S68 cancel intake duplicates — ${EXECUTE ? "EXECUTE" : "DRY RUN"} (since ${SINCE}, ${Object.keys(rows).length} rows read)`);
  console.log(`\nto cancel: ${targets.length}`);
  for (const t of targets) console.log(`  ${t.id} ${t.dest} | ${t.name} [${t.pid}] ${t.size} ×${t.qty} | ${t.via} | raised ${t.createdAt}`);
  console.log(`left alone (sent / mid-pick): ${skipped.length}`);
  for (const t of skipped) console.log(`  ${t.id} ${t.dest} | ${t.name} ${t.size} ×${t.qty} | ${t.why}`);
  console.log(`seed cells: ${seeds.length} (${seeds.filter((s) => s.untouched).length} untouched, removable)`);
  for (const s of seeds) console.log(`  ${s.path} ${s.untouched ? "untouched seed" : `KEPT — ${JSON.stringify({ qty: s.cell?.qty, mv: s.cell?.mv, v: s.cell?.v })}`}`);

  const results = [];
  if (EXECUTE) {
    // 1. Backup BEFORE any write: the full request records, their locks, the seed cells.
    const locks = {};
    for (const t of targets) locks[t.id] = await once(`refill_engine/open/${t.dest}/${t.pid}/${engineKey(t.size)}`);
    writeFileSync(BACKUP, JSON.stringify({ at: new Date(nowMs).toISOString(), by: "scripts/s68-cancel-intake-duplicates.mjs",
      requests: Object.fromEntries(targets.map((t) => [t.id, t.record])), locks, seeds: Object.fromEntries(seeds.map((s) => [s.path, s.cell])) }, null, 1));
    console.log(`\nbacked up → ${BACKUP}`);
    const nowIso = new Date().toISOString();
    for (const t of targets) {
      const c = { dest: t.dest, pid: t.pid, sizeKey: engineKey(t.size), refillId: t.id, reason: CANCEL_REASON, cancelReason: CANCEL_REASON, rrStatus: "cancelled", requireUntouched: true };
      const res = await db.ref(`refill_requests/${t.id}`).transaction((cur) => {
        const out = closeRequestTxn(cur, c, nowIso);
        return out && typeof out === "object" ? { ...out, cancelNote: "S68: new stock is moved on the spot at intake, never requested in Source (Junid, 11 Dec 2026). Backed up first; never fulfilled." } : out;
      });
      const after = res.snapshot.val();
      if (!res.committed || after?.cancelReason !== CANCEL_REASON) { results.push({ id: t.id, outcome: `kept — ${after?.status || "gone"}` }); continue; }
      const lockPath = `refill_engine/open/${t.dest}/${t.pid}/${engineKey(t.size)}`;
      const pre = await once(lockPath);
      if (pre && pre.refillId === t.id) {
        await db.ref(lockPath).transaction((raw) => { const cur = raw === null ? pre : raw; return cur && cur.refillId === t.id ? null : (raw === null ? null : undefined); });
      }
      results.push({ id: t.id, outcome: "cancelled" });
    }
    for (const s of seeds.filter((x) => x.untouched)) {
      const pre = s.cell;
      const res = await db.ref(s.path).transaction((raw) => {
        const cur = raw === null ? pre : raw;
        const still = !!cur && cur.mv === "seed" && Number(cur.qty) === 0 && Number(cur.v || 0) === 0;
        return still ? null : (raw === null ? null : undefined);
      });
      results.push({ path: s.path, outcome: res.committed && res.snapshot.val() == null ? "seed removed" : "seed kept (changed meanwhile)" });
    }
    console.log(`\n## after — re-read`);
    for (const r of results) {
      if (r.id) { const rr = await once(`refill_requests/${r.id}`); console.log(`  ${r.id} ${r.outcome} → ${rr?.status}/${rr?.cancelReason || "-"}`); }
      else { const c = await once(r.path); console.log(`  ${r.path} ${r.outcome} → ${c == null ? "absent" : JSON.stringify(c)}`); }
    }
    writeFileSync(BACKUP.replace(/\.json$/, "") + "-results.json", JSON.stringify({ at: new Date().toISOString(), targets: targets.map(({ record, ...t }) => t), skipped: skipped.map(({ record, ...t }) => t), results }, null, 1));
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

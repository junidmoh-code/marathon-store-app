// ─── S66 RE-RAISE (Junid 15 Dec 2026 12:42) ──────────────────────────────────
// Raise the intake pop-up again for products whose question was never asked
// (perfume before the fix), on the phone that loaded each one, planned from
// what Central holds NOW. It only asks; stock moves only when staff tap. The
// loading phone is the deviceId on the product's last receipt at Central since
// --since (a new product's opening receipt, or a restock); a product whose
// phone cannot be identified is listed, never guessed. Each raised product is
// kept showing by intakeReraiseSweep until staff answer it.
//   node scripts/s66-reraise.mjs --since 2026-12-11 pid…                         # dry run
//   node scripts/s66-reraise.mjs --since 2026-12-11 pid… --execute --log <new file>
// --execute writes a ROLLBACK file (<log>.rollback.json) of every path it will
// touch BEFORE raising anything.
import { writeFileSync, existsSync } from "fs";
import { dirname, join } from "path"; import { fileURLToPath } from "url"; import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
// --receive: a receive of an existing product (Junid 15 Dec 14:15)
const EXECUTE = argv.includes("--execute"); const RECEIVE = argv.includes("--receive");
const LOG = opt("--log"); const SINCE = opt("--since");
const PIDS = argv.filter((a, i) => /^p\d+$/.test(a) && !["--log", "--since"].includes(argv[i - 1]));
if (!SINCE || !Number.isFinite(Date.parse(SINCE))) { console.error("--since <date> is required"); process.exit(1); }
if (EXECUTE && (!LOG || LOG.startsWith("--") || existsSync(LOG) || existsSync(`${LOG}.rollback.json`))) { console.error("--execute needs a new --log file"); process.exit(1); }
const req = adminRequire(import.meta.url); const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(); const once = async (p) => (await db.ref(p).once("value")).val();
const ia = req(join(ROOT, "functions/lib/intake-autosolve.cjs"));
const S = "settings/autosolve";
(async () => {
  // Receipts at Central since --since, read by the indexed ts in pages.
  const want = new Set(PIDS); const last = {};
  let start = new Date(Date.parse(SINCE)).toISOString();
  for (;;) {
    const v = (await db.ref("stock_movements").orderByChild("ts").startAfter(start).limitToFirst(2000).once("value")).val() || {};
    const e = Object.entries(v); if (!e.length) break;
    for (const [id, m] of e) if (want.has(m.productId) && m.to === "central" && !m.from && (m.type === "received" || m.type === "opening") && !(RECEIVE && id.startsWith("np_"))) if (!last[m.productId] || m.ts > last[m.productId].ts) last[m.productId] = { id, ts: m.ts, deviceId: m.by?.deviceId || null, person: m.by?.personName || null };
    start = e.map(([, m]) => m.ts).sort().pop(); if (e.length < 2000) break;
  }
  const plan = [];
  for (const pid of PIDS) {
    const p = await once(`products/${pid}`); const r = last[pid];
    const deviceId = r?.deviceId || null;
    const central = ia.freeAtCentral((await once(`stock/central/${pid}`)) || {});
    plan.push({ pid, name: p?.name || null, receipt: r || null, deviceId, person: r?.person || null, centralNow: Object.values(central).reduce((t, n) => t + n, 0) });
  }
  for (const x of plan) console.log(x.pid, x.name, "| Central now", x.centralNow, "| phone", x.deviceId ? `${x.deviceId.slice(0, 8)}… (${x.person || "?"})` : "UNKNOWN — not raised", "| received", x.receipt?.ts || "none");
  if (!EXECUTE) process.exit(0);
  const rollback = { at: new Date().toISOString(), note: "S66 re-raise: restore each path to this value (null = delete)", paths: {} };
  for (const x of plan) for (const path of [`${S}/intake/${x.pid}`, `${S}/intakeRestocks/${x.pid}`, `${S}/reraise/${x.pid}`, `${S}/intakeRound/${x.pid}`]) rollback.paths[path] = await once(path);
  writeFileSync(`${LOG}.rollback.json`, JSON.stringify(rollback, null, 1));
  const log = { at: rollback.at, results: {} };
  for (const x of plan) {
    if (!x.deviceId) { log.results[x.pid] = { skipped: "loading phone unknown" }; continue; }
    const out = await ia.reraiseIntake({ db, pid: x.pid, deviceId: x.deviceId, sinceMs: Date.parse(x.receipt.ts), nowMs: Date.now(), ...(RECEIVE ? { mode: "receive", why: "receive never asked" } : {}) });
    log.results[x.pid] = { name: x.name, centralNow: x.centralNow, phone: x.deviceId, person: x.person, ...out };
    console.log("  →", x.pid, out.skipped ? `skipped: ${out.skipped}` : `raised (${out.decided}, round ${out.round})`);
    writeFileSync(LOG, JSON.stringify(log, null, 1));
  }
  writeFileSync(LOG, JSON.stringify(log, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

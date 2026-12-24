// ─── S66 BELTS → TROPHY (Junid 14 Dec 2026 12:05/12:06) ──────────────────────
// Belts loaded since 11 Dec with Trophy chosen: the pop-up never asked Trophy
// (the one-size belt under the "per size" belts policy resolved nothing there —
// fixed in lib/intake-autosolve.cjs oneSizeOfPerSizePolicy). For each such belt
// the Trophy step is raised again NOW, in the intake pop-up on the device that
// loaded it (Junid's rule of 5 Dec: Trophy takes no first batch from Central as
// a request; new stock goes Central → Trophy at intake, on the spot, tapped):
//   qty = min(Trophy's own policy − what Trophy holds, what is free at Central).
// Nothing is taken back from Pine; no Hub 2 step (not asked). Per belt:
//   1. the old (closed) record is archived at intakeArchive/{pid}/{at};
//   2. a new pending record (next round) with ONE step, Trophy, is written —
//      the tap moves the units at that moment, never more than Central holds;
//   3. the belt is listed on intakeRestocks so the loading phone shows it.
//   node scripts/s66-belts-trophy.mjs pid…                         # dry run
//   node scripts/s66-belts-trophy.mjs pid… --execute --log <file>
import { writeFileSync, existsSync } from "fs";
import { dirname, join } from "path"; import { fileURLToPath } from "url"; import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2); const EXECUTE = argv.includes("--execute");
const LOG = argv.includes("--log") ? argv[argv.indexOf("--log") + 1] : null;
if (LOG != null && (!LOG || LOG.startsWith("--") || /^p\d+$/.test(LOG))) { console.error("--log needs a file name"); process.exit(1); }
const PIDS = argv.filter((a, i) => /^p\d+$/.test(a) && argv[i - 1] !== "--log");
if (EXECUTE && (!LOG || existsSync(LOG))) { console.error("--execute needs a new --log file"); process.exit(1); }
const req = adminRequire(import.meta.url); const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(); const once = async (p) => (await db.ref(p).once("value")).val();
const ia = req(join(ROOT, "functions/lib/intake-autosolve.cjs"));
const engine = req(join(ROOT, "functions/lib/refill-engine.cjs"));
const { loadNetwork } = req(join(ROOT, "functions/lib/network-load.cjs"));
const INTAKE = "settings/autosolve/intake"; const BY = "system:s66-belts";
const REASON = "Trophy was skipped for this belt — take Trophy's share now (S66, Junid 14 Dec)";
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
(async () => {
  const [config, network] = await Promise.all([once("config/refillEngine"), loadNetwork(db)]);
  const log = { at: new Date().toISOString(), records: {} };
  for (const pid of PIDS) {
    const rec = await once(`${INTAKE}/${pid}`); const product = await once(`products/${pid}`);
    // A belt this script already re-opened (still waiting): only make sure the
    // loading phone lists it — the marker write may have failed last time.
    if (rec?.status === "pending" && rec?.repair?.by === BY) {
      console.log(pid, "already re-opened — restock marker", EXECUTE ? "re-written" : "would be re-written");
      if (EXECUTE) await db.ref(`settings/autosolve/intakeRestocks/${pid}`).set({ at: Date.now(), deviceId: rec.by?.deviceId || null });
      continue;
    }
    const trophyAsked = Object.values(rec?.steps?.s1?.lines || {}).some((l) => num(l?.qty) > 0) || !!rec?.done?.trophy;
    if (!rec || rec.kind !== "clothing" || rec.shop !== "trophy" || product?.categoryKey !== "belts" || trophyAsked || (rec.status !== "done" && rec.status !== "nothing")) {
      console.log(pid, "SKIP", { status: rec?.status, shop: rec?.shop, cat: product?.categoryKey, trophyAsked }); continue;
    }
    const central = (await once(`stock/central/${pid}`)) || {};
    const wants = ia.clothingWantsForTest({ engine, config, network, product, pid, loc: "trophy", centralRow: central, targetRow: await once(`stock_targets/trophy/${pid}`) });
    const free = ia.freeAtCentral(central);
    const lines = {};
    for (const [key, w] of Object.entries(wants)) {
      const onHand = Math.max(num((await once(`stock/trophy/${pid}/${key}/qty`))), 0);
      const qty = Math.max(Math.min(num(w.want) - onHand, num(free[key])), 0);
      lines[key] = { size: w.size, qty, want: num(w.want), onHand, central: num(free[key]) };
    }
    const take = Object.fromEntries(Object.entries(lines).filter(([, l]) => l.qty > 0));
    console.log(pid, product.name, "| Trophy:", Object.entries(lines).map(([k, l]) => `${k} policy ${l.want}, holds ${l.onHand}, Central ${l.central} → ${l.qty}`).join("; ") || "no Trophy policy");
    log.records[pid] = { name: product.name, lines };
    if (!EXECUTE || !Object.keys(take).length) continue;
    const nowMs = Date.now();
    let round = 1;
    await db.ref(`settings/autosolve/intakeRound/${pid}`).transaction((cur) => { round = Math.max(num(cur), num(rec.round)) + 1; return round; });
    await db.ref(`settings/autosolve/intakeArchive/${pid}/${num(rec.at) || nowMs}`).set(rec);
    const next = {
      pid, kind: "clothing", status: "pending", at: nowMs, round, by: rec.by, name: rec.name || product.name, brand: rec.brand || product.brand || null,
      categoryKey: "belts", patternKey: rec.patternKey || null, shop: "trophy", side: "marathon-pine", auto: false, mode: "full",
      reason: REASON, steps: { s1: { loc: "trophy", title: "Take to Trophy now", lines: Object.fromEntries(Object.entries(take).map(([k, l]) => [k, { size: l.size, qty: l.qty, want: l.want }])) } },
      budget: Object.fromEntries(Object.entries(take).map(([k, l]) => [k, l.qty])),
      hubLeg: { hub: "hub2", planned: true, none: "Trophy repair only (S66 belts)" },
      repair: { by: BY, at: nowMs, archivedAt: num(rec.at) || nowMs },
    };
    // A cold first pass sees null: judge it against the record just read (as restockIntake does).
    const swapped = await db.ref(`${INTAKE}/${pid}`).transaction((raw) => { const cur = raw === null ? rec : raw; return cur && num(cur.at) === num(rec.at) && cur.status === rec.status ? next : undefined; });
    if (!swapped.committed) { console.log("   changed meanwhile — skipped"); log.records[pid].skipped = "changed"; continue; }
    await db.ref(`settings/autosolve/intakeRestocks/${pid}`).set({ at: nowMs, deviceId: rec.by?.deviceId || null });
    log.records[pid].reopened = { round, at: nowMs };
    writeFileSync(LOG, JSON.stringify(log, null, 1));
    console.log("   → Trophy step re-raised, round", round);
  }
  if (LOG && EXECUTE) writeFileSync(LOG, JSON.stringify(log, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

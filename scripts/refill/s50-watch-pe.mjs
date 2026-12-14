// ─── S50-WATCH-PE: watches are Trophy stock, not Marathon PE's (Junid, 14 Dec 2026) ─
//
// Junid asked for this change himself: the Gucci / Calvin Klein watches (and any
// other watch in the same state) had open AUTO refill requests at Marathon PE.
// They are Trophy stock. Stop them at Marathon PE ONLY, at the source, and clear
// the open requests. Trophy, every other store, every other category (the Nike
// Tech Fleece PE request stays), tills and every policy number are untouched.
//
// What it does (logic and reasons: s50-watch-pe-core.cjs):
//   dry run (default)  lists every WATCH with an open request or engine lock at
//                      Marathon PE: pid, name, request ids, status, units sent,
//                      units at PE / Trophy, the PE cell's last movement, and
//                      WHICH policy branch armed it there (the root cause).
//   --apply            writes ONE explicit stop row per watch size at Marathon
//                      PE (target 0, the app's own "Exclude here" shape). The
//                      next refill scan then withdraws each open PE watch
//                      request through the engine's own close path
//                      (cancelReason no_longer_needed, lock dropped, R### card
//                      deleted) — no cooldown, no rejection, no write-off.
//                      REFUSES everything if any watch has units at PE that no
//                      PE request sent (Junid's stop-and-report case).
//   --return           (with --apply) moves units that already REACHED Marathon
//                      PE on these requests back to Trophy via the server-side
//                      transfer writer (applyMovementAdmin, transfer_out
//                      PE → Trophy). Only for units staff are physically taking
//                      back. Off by default; the dry run says if it is needed.
//   --verify           after the next scan: no WATCH request open at Marathon
//                      PE, each S50 request cancelled no_longer_needed, and
//                      Trophy's watch requests as they were at --apply.
//   --rollback FILE    deletes the stop rows this run wrote (only rows still
//                      carrying batchId S50-WATCH-PE).
//
// Reads are scoped: open requests by the status index, one location's lock
// index, and single-record reads per watch. No whole-node read.
//
//   cd ~/marathon-store-app && node scripts/refill/s50-watch-pe.mjs
//   node scripts/refill/s50-watch-pe.mjs --apply
//   (wait for the next hourly scan, 07:00–19:00 SAST)
//   node scripts/refill/s50-watch-pe.mjs --verify

import { createRequire } from "module";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { homedir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "../adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const core = require("./s50-watch-pe-core.cjs");
const engine = require(join(ROOT, "functions/lib/refill-engine.cjs"));
const { applyMovementAdmin } = require(join(ROOT, "functions/lib/admin-movement.cjs"));
const { loadNetwork } = require(join(ROOT, "functions/lib/network-load.cjs"));

const argv = process.argv.slice(2);
const APPLY = argv.includes("--apply");
const RETURN = argv.includes("--return");
const VERIFY = argv.includes("--verify");
const RB = argv.includes("--rollback") ? argv[argv.indexOf("--rollback") + 1] : null;
const { PE, TROPHY, BATCH_ID } = core;
const DIR = join(homedir(), "marathon-rollbacks");

const admin = adminRequire(import.meta.url)("firebase-admin");
if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const get = async (p) => (await db.ref(p).once("value")).val();
// The server's clock, not this Mac's (the serverNowMs rule).
const serverNowMs = async () => Date.now() + (Number(await get(".info/serverTimeOffset")) || 0);
const openRequests = async () => (await db.ref("refill_requests").orderByChild("status").equalTo("open").once("value")).val() || {};

async function survey() {
  const [config, reqs, peOpenIndex] = await Promise.all([get("config/refillEngine"), openRequests(), get(`refill_engine/open/${PE}`)]);
  let network = null;
  try { network = await loadNetwork(db, {}); } catch { network = null; }
  const pePids = core.candidatePids({ refillRequests: reqs, peOpenIndex: peOpenIndex || {} });
  const byPid = core.openPeRequestsByPid(reqs);
  const products = {};
  await Promise.all(pePids.map(async (pid) => { products[pid] = await get(`products/${pid}`); }));
  const watches = pePids.filter((pid) => core.isWatch(products[pid]));
  const judged = [];
  for (const pid of watches) {
    const [peCells, trophyCells, peTargets] = await Promise.all([get(`stock/${PE}/${pid}`), get(`stock/${TROPHY}/${pid}`), get(`stock_targets/${PE}/${pid}`)]);
    const peRequests = byPid[pid] || [];
    const movementsSeen = {};
    for (const r of peRequests) movementsSeen[r.id] = !!(await get(`stock_movements/rrf_${r.id}`));
    const j = core.judgeWatch({ pid, product: products[pid], peCells: peCells || {}, trophyCells: trophyCells || {},
      peLocks: (peOpenIndex || {})[pid] || {}, peRequests, peTargets: peTargets || {}, movementsSeen });
    // ROOT CAUSE, per watch: which branch arms it at PE with no stop row, and
    // where the PE cell came from (its last movement).
    const stock = { [PE]: { [pid]: peCells || {} }, [TROPHY]: { [pid]: trophyCells || {} } };
    j.armedBy = [];
    for (const k of j.sizes) {
      let t = null;
      try { t = engine.resolveTarget({ targets: {}, config: config || {}, products: { [pid]: products[pid] }, stock, network }, PE, pid, k === "_" ? "" : k); } catch { t = null; }
      j.armedBy.push(`${k}: ${t ? `${t.source} target ${t.target}` : "nothing"}`);
    }
    j.peCellOrigin = [];
    for (const [k, c] of Object.entries(peCells || {})) {
      const mv = c && c.mv ? await get(`stock_movements/${c.mv}`) : null;
      j.peCellOrigin.push(`${k}: qty ${c?.qty ?? "?"} · last ${c?.lastType || "?"} · mv ${c?.mv || "?"}${c?.trustedVia ? ` · trusted via ${c.trustedVia}` : ""}${mv ? ` · ${mv.type || "?"} ${mv.from || "?"}→${mv.to || "?"} ${mv.ts || mv.createdAt || ""} by ${mv.actor?.name || mv.actorRole || mv.reason || "?"}` : ""}`);
    }
    j.trophyOpen = Object.entries(reqs).filter(([, r]) => r && r.requestingLocation === TROPHY && r.productId === pid).map(([id, r]) => ({ id, size: r.size, qty: r.qty }));
    judged.push(j);
  }
  const notWatches = pePids.filter((pid) => !core.isWatch(products[pid])).map((pid) => products[pid]?.name || pid);
  return { judged, notWatches, reqs };
}

function print({ judged, notWatches }) {
  console.log(`\n${BATCH_ID} — watches with an open request or lock at Marathon PE: ${judged.length}`);
  for (const j of judged) {
    console.log(`\n  ${j.name}  [${j.pid}]  → ${j.verdict.toUpperCase()}`);
    console.log(`    requests at PE: ${j.requests.map((r) => `${r.id} size ${r.size} sent ${r.sent}${r.picking ? " PICKING" : ""}${r.movementSeen ? " MOVEMENT" : ""}`).join(" · ") || "(lock only)"}`);
    console.log(`    units: PE ${j.peUnits} · Trophy ${j.trophyUnits}${j.trophyCarries ? "" : " (no Trophy cell)"}`);
    console.log(`    armed at PE by: ${j.armedBy.join(" · ")}`);
    console.log(`    PE cell origin: ${j.peCellOrigin.join(" · ") || "(no PE cell)"}`);
    console.log(`    Trophy open requests (left alone): ${j.trophyOpen.map((r) => `${r.id} ${r.size}×${r.qty}`).join(" · ") || "none"}`);
    if (j.rowKeys?.length) console.log(`    stop rows to write: stock_targets/${PE}/${j.pid}/{${j.rowKeys.join(",")}} = target 0`);
    if (j.verdict === "stop_and_return") console.log(`    units to bring back to Trophy: ${j.returnUnits}`);
  }
  console.log(`\nOther (non-watch) products asked for at PE — NOT touched: ${notWatches.length}${notWatches.length ? ` (${notWatches.slice(0, 20).join(", ")}${notWatches.length > 20 ? ", …" : ""})` : ""}`);
}

try {
  if (RB) {
    const saved = JSON.parse(readFileSync(RB, "utf8"));
    let n = 0;
    for (const p of Object.keys(saved.rows || {})) {
      const res = await db.ref(p).transaction((cur) => (cur && cur.batchId === BATCH_ID ? null : undefined));
      if (res.committed) n++;
    }
    console.log(`rolled back ${n} of ${Object.keys(saved.rows || {}).length} stop row(s)`);
  } else if (VERIFY) {
    const files = readdirSync(DIR).filter((f) => f.startsWith("s50-watch-pe-")).sort();
    if (!files.length) throw new Error(`no ${BATCH_ID} apply file in ${DIR}`);
    const saved = JSON.parse(readFileSync(join(DIR, files[files.length - 1]), "utf8"));
    const reqs = await openRequests();
    const products = {};
    const pids = new Set([...saved.judged.map((j) => j.pid), ...Object.values(reqs).filter((r) => r && r.requestingLocation === PE).map((r) => r.productId)]);
    await Promise.all([...pids].map(async (pid) => { products[pid] = await get(`products/${pid}`); }));
    const still = core.verifyPe({ refillRequests: reqs, products });
    console.log(`open WATCH requests at Marathon PE now: ${still.length}${still.length ? `\n${still.map((s) => `  ${s.id} ${s.name} ${s.size}`).join("\n")}` : ""}`);
    for (const j of saved.judged) {
      for (const r of j.requests) {
        const now = await get(`refill_requests/${r.id}`);
        console.log(`  ${r.id} ${j.name}: ${now?.status || "gone"}${now?.cancelReason ? ` (${now.cancelReason})` : ""}`);
      }
      const rows = await get(`stock_targets/${PE}/${j.pid}`);
      const ok = (j.rowKeys || []).every((k) => rows?.[k]?.target === 0);
      console.log(`  stop rows for ${j.name}: ${ok ? "in place" : "MISSING"}`);
      const trophyNow = Object.entries(reqs).filter(([, r]) => r && r.requestingLocation === TROPHY && r.productId === j.pid).map(([id]) => id).sort();
      const trophyThen = (j.trophyOpen || []).map((r) => r.id).sort();
      const same = JSON.stringify(trophyNow) === JSON.stringify(trophyThen);
      console.log(`  Trophy requests for ${j.name}: ${same ? "unchanged" : `then ${trophyThen.join(",") || "none"} · now ${trophyNow.join(",") || "none"} (normal Trophy refills may have moved on)`}`);
    }
    if (still.length) process.exitCode = 4;
  } else {
    const s = await survey();
    print(s);
    const homed = s.judged.filter((j) => j.verdict === "homed_at_pe");
    if (homed.length) {
      console.log(`\nSTOP-AND-REPORT: ${homed.length} watch(es) hold units at Marathon PE that no PE request sent: ${homed.map((j) => j.name).join(", ")}. Nothing written.`);
      process.exitCode = 2;
    } else if (!APPLY) {
      console.log("\ndry run — nothing written (add --apply)");
    } else {
      const atMs = await serverNowMs();
      const approvedAt = new Date(atMs).toISOString();
      const upd = core.stopUpdate(s.judged, approvedAt);
      mkdirSync(DIR, { recursive: true });
      const file = join(DIR, `s50-watch-pe-${approvedAt.replace(/[:.]/g, "-")}.json`);
      // Before-state: what each row path held (null = absent), plus the whole survey.
      const before = {};
      for (const p of Object.keys(upd)) before[p] = await get(p);
      writeFileSync(file, JSON.stringify({ batchId: BATCH_ID, at: approvedAt, rows: upd, before, judged: s.judged }, null, 2));
      if (Object.keys(upd).length) await db.ref().update(upd);
      // Read back every row.
      let bad = 0;
      for (const p of Object.keys(upd)) { const v = await get(p); if (!(v && v.target === 0 && v.batchId === BATCH_ID)) { bad++; console.log(`  READ-BACK FAILED: ${p}`); } }
      console.log(`\nwrote ${Object.keys(upd).length} stop row(s) at Marathon PE${bad ? ` — ${bad} failed read-back` : ", all read back"} · audit file ${file}`);
      const moves = core.returnMovements(s.judged, { uid: "system:s50-watch-pe", name: "Junid (S50-WATCH-PE)", role: "admin" });
      if (moves.length && !RETURN) {
        console.log(`${moves.length} return movement(s) needed (units already at PE) — rerun with --apply --return once staff take them back:`);
        for (const m of moves) console.log(`  ${m.productId} ${m.size} ×${m.qty} PE → Trophy`);
      } else if (moves.length) {
        for (const m of moves) {
          const res = await applyMovementAdmin(db, m, { nowIso: new Date(await serverNowMs()).toISOString() });
          console.log(`  return ${m.productId} ${m.size} ×${m.qty}: ${res.ok ? "moved" : `FAILED ${res.reason}`}`);
        }
      }
      console.log("next: the next hourly refill scan withdraws the open PE watch requests (no_longer_needed); then run --verify");
    }
  }
} finally {
  await admin.app().delete().catch(() => {});
}

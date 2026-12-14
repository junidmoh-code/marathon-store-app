// ─── S50-WATCH-PE: watches are Trophy stock, not Marathon PE's (Junid, 14 Dec 2026) ─
//
// Junid asked for this change himself: the Gucci / Calvin Klein watches (and any
// other watch in the same state) had open AUTO refill requests at Marathon PE.
// They are Trophy stock. Stop them at Marathon PE ONLY, at the source, and clear
// the open requests. Trophy, every other store, every other category (the Nike
// Tech Fleece PE request stays), tills and every policy number are untouched.
//
// Logic and reasons: s50-watch-pe-core.cjs. Tests: functions/test/s50-watch-pe.test.cjs.
//
//   (no flag)          DRY RUN. Lists every watch with an open request or engine
//                      lock at Marathon PE, plus every other watch holding a PE
//                      stock cell: pid, name, each request (how it will clear),
//                      units at PE / Trophy, the PE cell's last movement, and
//                      WHICH policy branch armed it there (the root cause).
//   --apply            writes one target-0 stop row per watch size at
//                      stock_targets/marathon-pe ONLY (the app's "Exclude here"
//                      shape), then cancels the open PE watch requests the scan
//                      never looks at (no engine lock, untouched, not a
//                      customer hold) by transaction, cancelReason
//                      no_longer_needed. The next hourly scan withdraws the
//                      engine-locked ones itself (no_longer_needed, R### card
//                      deleted) — no cooldown, no rejection, no write-off.
//                      REFUSES everything if a requested watch holds units at
//                      PE that no PE request sent (Junid's stop-and-report).
//   --verify           after the next scan: no watch request open at PE, how
//                      each S50 request ended, stop rows in place, Trophy's
//                      watch requests as they were at --apply.
//   --return           plans the return to Trophy of units that reached PE on
//                      the S50 requests (from the last apply file; never more
//                      than those requests asked for). --return --apply writes
//                      it through applyMovementAdmin (transfer_out PE → Trophy),
//                      once staff physically take the units back.
//   --rollback FILE    restores what the stop rows replaced and reopens the
//                      requests this script cancelled — only those still ours.
//
// Reads are scoped: refill_requests and products are QUERIED over REST, where
// the server enforces its index (a missing index is a 400, never a whole-node
// download); the rest are single-record reads.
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
const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const ACTOR = { uid: "system:s50-watch-pe", name: "Junid (S50-WATCH-PE)", role: "admin" };

const admin = adminRequire(import.meta.url)("firebase-admin");
if (!admin.apps.length) admin.initializeApp({ databaseURL: DB_URL });
const db = admin.database();
const get = async (p) => (await db.ref(p).once("value")).val();
// The server's clock, not this Mac's (the serverNowMs rule).
const serverNowMs = async () => Date.now() + (Number(await get(".info/serverTimeOffset")) || 0);

// An indexed equality query over REST. The server refuses an unindexed
// orderBy with a 400 instead of shipping the whole node, so this can never
// turn into a whole-node read.
class IndexMissing extends Error {}
async function query(path, child, value) {
  const cred = admin.app().options.credential || admin.credential.applicationDefault();
  const { access_token: token } = await cred.getAccessToken();
  const url = `${DB_URL}/${path}.json?orderBy=${encodeURIComponent(JSON.stringify(child))}&equalTo=${encodeURIComponent(JSON.stringify(value))}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 400) throw new IndexMissing(`${path} has no index on "${child}" — rule needed (print only, do not edit rules here): "${path}": { ".indexOn": ["${child}"] }`);
  if (!res.ok) throw new Error(`query ${path} by ${child} failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()) || {};
}
const openRequests = () => query("refill_requests", "status", "open");

// Every apply file, merged per watch (a later apply never hides an earlier
// apply's watches or requests — core.mergeApplies).
function allApplies() {
  const files = readdirSync(DIR).filter((f) => f.startsWith("s50-watch-pe-") && f.endsWith(".json")).sort();
  if (!files.length) throw new Error(`no ${BATCH_ID} apply file in ${DIR} — run --apply first`);
  return core.mergeApplies(files.map((f) => JSON.parse(readFileSync(join(DIR, f), "utf8"))));
}

async function survey() {
  const [config, reqs, peOpenIndex] = await Promise.all([get("config/refillEngine"), openRequests(), get(`refill_engine/open/${PE}`)]);
  let network = null;
  try { network = await loadNetwork(db, {}); } catch { network = null; }
  const requestedPids = core.candidatePids({ refillRequests: reqs, peOpenIndex: peOpenIndex || {} });
  const byPid = core.openPeRequestsByPid(reqs);
  const products = {};
  await Promise.all(requestedPids.map(async (pid) => { products[pid] = await get(`products/${pid}`); }));
  // Every other watch in the same state: a Marathon PE stock cell, not asked
  // for yet. Found by the categoryKey index, then one PE cell read each.
  let otherNote = null;
  const cellOnly = [];
  try {
    const found = { ...(await query("products", "categoryKey", "watches")), ...(await query("products", "categoryKey", "watch")) };
    for (const [pid, p] of Object.entries(found)) {
      if (requestedPids.includes(pid) || !core.isWatch(p)) continue;
      const cells = await get(`stock/${PE}/${pid}`);
      if (cells) { products[pid] = p; cellOnly.push(pid); }
    }
  } catch (e) {
    if (!(e instanceof IndexMissing)) throw e;
    // An apply must not stop only half the watches: refuse before any write.
    if (APPLY) throw e;
    otherNote = `other watches with a PE cell NOT checked: ${e.message}`;
  }
  const watches = [...requestedPids.filter((pid) => core.isWatch(products[pid])), ...cellOnly.sort()];
  const judged = [];
  for (const pid of watches) {
    const [peCells, trophyCells, peTargets] = await Promise.all([get(`stock/${PE}/${pid}`), get(`stock/${TROPHY}/${pid}`), get(`stock_targets/${PE}/${pid}`)]);
    const peRequests = byPid[pid] || [];
    const peLocks = (peOpenIndex || {})[pid] || {};
    const movementsSeen = {};
    for (const r of peRequests) movementsSeen[r.id] = !!(await get(`stock_movements/rrf_${r.id}`));
    // The R### card of each engine-locked request: its progress lives there.
    const peOrders = {};
    for (const lock of Object.values(peLocks)) if (lock && lock.refillId && lock.orderId) peOrders[lock.refillId] = await get(`orders/${lock.orderId}`);
    const j = core.judgeWatch({ pid, product: products[pid], peCells: peCells || {}, trophyCells: trophyCells || {},
      peLocks, peRequests, peTargets: peTargets || {}, movementsSeen, peOrders });
    // ROOT CAUSE, per watch: which branch arms it at PE with no stop row, and
    // where the PE cell came from (its last movement). Diagnostic only — it
    // omits the scan's division view, so a division rule may differ.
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
  const notWatches = requestedPids.filter((pid) => !core.isWatch(products[pid])).map((pid) => products[pid]?.name || pid);
  return { judged, notWatches, reqs, otherNote, policyAtPe: config?.categoryPolicy?.watches?.[PE] ?? null };
}

const PATH_WORDS = { scan: "scan withdraws it", sweep: "scan sweep drops it", cancel: "script cancels it (no engine lock)",
  customer: "CUSTOMER row, left alone", in_progress: "ALREADY STARTED, left to finish" };

function print({ judged, notWatches, otherNote, policyAtPe }) {
  const asked = judged.filter((j) => j.requested), other = judged.filter((j) => !j.requested);
  console.log(`\n${BATCH_ID} — watches asked for at Marathon PE: ${asked.length} · other watches with a PE cell: ${other.length}`);
  console.log(`watches category policy for Marathon PE: ${policyAtPe ? JSON.stringify(policyAtPe) : "none"} (left as is)`);
  for (const j of judged) {
    console.log(`\n  ${j.name}  [${j.pid}]  → ${j.verdict.toUpperCase()}${j.requested ? "" : " (not asked for yet)"}`);
    for (const r of j.requests) console.log(`    request ${r.id} size ${r.size || "_"} ×${r.qty}${r.sent ? ` sent ${r.sent}` : ""}${r.picking ? " PICKING" : ""}${r.orderStarted ? " CARD STARTED" : ""} → ${PATH_WORDS[r.path]}`);
    console.log(`    units: PE ${j.peUnits} · Trophy ${j.trophyUnits}${j.trophyCarries ? "" : " (no Trophy cell)"}`);
    console.log(`    armed at PE by: ${j.armedBy.join(" · ")}`);
    console.log(`    PE cell origin: ${j.peCellOrigin.join(" · ") || "(no PE cell)"}`);
    if (j.trophyOpen.length) console.log(`    Trophy open requests (left alone): ${j.trophyOpen.map((r) => `${r.id} ${r.size || "_"}×${r.qty}`).join(" · ")}`);
    if (j.rowKeys?.length) console.log(`    stop rows to write: stock_targets/${PE}/${j.pid}/{${j.rowKeys.join(",")}} = target 0`);
  }
  if (otherNote) console.log(`\n${otherNote}`);
  console.log(`\nNon-watch products asked for at PE — NOT touched: ${notWatches.length}${notWatches.length ? ` (${notWatches.slice(0, 20).join(", ")}${notWatches.length > 20 ? ", …" : ""})` : ""}`);
}

try {
  if (RB) {
    const saved = JSON.parse(readFileSync(RB, "utf8"));
    let n = 0, m = 0;
    for (const p of Object.keys(saved.rows || {})) {
      const before = saved.before?.[p] ?? null;
      const res = await db.ref(p).transaction((cur) => core.rollbackRowTxn(cur, before, saved.runId));
      if (res.committed && JSON.stringify(res.snapshot.val()) === JSON.stringify(before)) n++;
    }
    for (const [id, before] of Object.entries(saved.cancelled || {})) {
      const res = await db.ref(`refill_requests/${id}`).transaction((cur) => core.rollbackRequestTxn(cur, before, saved.runId));
      if (res.committed && res.snapshot.val()?.status === before.status) m++;
    }
    console.log(`rolled back ${n} of ${Object.keys(saved.rows || {}).length} stop row(s), reopened ${m} of ${Object.keys(saved.cancelled || {}).length} request(s)`);
  } else if (VERIFY) {
    const judgedAll = allApplies();
    const reqs = await openRequests();
    const products = {};
    const pids = new Set([...judgedAll.map((j) => j.pid), ...Object.values(reqs).filter((r) => r && r.requestingLocation === PE).map((r) => r.productId)]);
    await Promise.all([...pids].map(async (pid) => { products[pid] = await get(`products/${pid}`); }));
    const still = core.verifyPe({ refillRequests: reqs, products });
    console.log(`open WATCH requests at Marathon PE now: ${still.length}${still.length ? `\n${still.map((s) => `  ${s.id} ${s.name} ${s.size || "_"}`).join("\n")}` : ""}`);
    let missingRows = 0;
    for (const j of judgedAll) {
      for (const r of j.requests) {
        const now = await get(`refill_requests/${r.id}`);
        console.log(`  ${r.id} ${j.name}: ${now?.status || "gone"}${now?.cancelReason ? ` (${now.cancelReason})` : ""}${now?.s50WatchPe ? " — cancelled by this script" : ""}`);
      }
      const rows = await get(`stock_targets/${PE}/${j.pid}`);
      const ok = (j.rowKeys || []).every((k) => rows?.[k]?.target === 0);
      if (!ok) missingRows++;
      console.log(`  stop rows for ${j.name}: ${ok ? "in place" : "MISSING"}`);
      const trophyNow = Object.entries(reqs).filter(([, r]) => r && r.requestingLocation === TROPHY && r.productId === j.pid).map(([id]) => id).sort();
      const trophyThen = (j.trophyOpen || []).map((r) => r.id).sort();
      const same = JSON.stringify(trophyNow) === JSON.stringify(trophyThen);
      console.log(`  Trophy requests for ${j.name}: ${same ? "unchanged" : `then ${trophyThen.join(",") || "none"} · now ${trophyNow.join(",") || "none"} (normal Trophy refills may have moved on)`}`);
    }
    if (still.length || missingRows) process.exitCode = 4;
    console.log(still.length || missingRows ? `VERIFY FAILED: ${still.length} open request(s), ${missingRows} watch(es) missing stop rows` : "VERIFY OK");
  } else if (RETURN) {
    const moves = [];
    for (const j of allApplies()) {
      if (!j.requested || j.verdict !== "stop") continue;
      const peCellsNow = (await get(`stock/${PE}/${j.pid}`)) || {};
      // S50 returns already written, read back by id (scoped, one each).
      const returned = {};
      for (const k of new Set([...j.sizes, ...Object.keys(peCellsNow).map(core.sizeKey)])) {
        returned[k] = [];
        for (let i = 1; ; i++) { const mv = await get(`stock_movements/s50wpe_${j.pid}_${k}_${i}`); if (!mv) break; returned[k].push(Number(mv.qty) || 0); }
      }
      moves.push(...core.returnMovements(j, peCellsNow, returned, ACTOR));
    }
    if (!moves.length) console.log("nothing at Marathon PE to return to Trophy");
    for (const m of moves) console.log(`  return ${m.productId} ${m.size} ×${m.qty} PE → Trophy (${m.movementId})`);
    if (moves.length && !APPLY) console.log("dry run — add --apply once staff physically take these units back to Trophy");
    if (moves.length && APPLY) {
      let network = null;
      try { network = await loadNetwork(db, {}); } catch { network = null; }
      for (const m of moves) {
        const res = await applyMovementAdmin(db, m, { nowIso: new Date(await serverNowMs()).toISOString(), network });
        console.log(`  ${m.movementId}: ${res.ok ? (res.idempotent ? "already written earlier" : "moved") : `FAILED ${res.reason}`}`);
      }
    }
  } else {
    const s = await survey();
    print(s);
    const homed = s.judged.filter((j) => j.requested && j.verdict === "homed_at_pe");
    if (homed.length) {
      console.log(`\nSTOP-AND-REPORT: ${homed.length} watch(es) asked for at Marathon PE hold units there that no PE request sent: ${homed.map((j) => j.name).join(", ")}. Nothing written.`);
      process.exitCode = 2;
    } else if (!APPLY) {
      console.log("\ndry run — nothing written (add --apply)");
    } else {
      const atMs = await serverNowMs();
      const approvedAt = new Date(atMs).toISOString();
      const runId = `s50-watch-pe-${approvedAt.replace(/[:.]/g, "-")}`;
      const upd = core.stopUpdate(s.judged, approvedAt, runId);
      const cancels = core.directCancels(s.judged);
      mkdirSync(DIR, { recursive: true });
      const file = join(DIR, `${runId}.json`);
      // Before-state: what each row path held (null = absent), each request
      // this script cancels, plus the whole survey. Written before any write.
      const before = {};
      for (const p of Object.keys(upd)) before[p] = await get(p);
      const cancelledBefore = Object.fromEntries(cancels.map((c) => [c.id, s.reqs[c.id]]));
      writeFileSync(file, JSON.stringify({ batchId: BATCH_ID, runId, at: approvedAt, rows: upd, before, cancelled: cancelledBefore, judged: s.judged }, null, 2));
      if (Object.keys(upd).length) await db.ref().update(upd);
      let bad = 0;
      for (const p of Object.keys(upd)) { const v = await get(p); if (!(v && v.target === 0 && v.batchId === BATCH_ID)) { bad++; console.log(`  READ-BACK FAILED: ${p}`); } }
      console.log(`\nwrote ${Object.keys(upd).length} stop row(s) at Marathon PE${bad ? ` — ${bad} failed read-back` : ", all read back"}`);
      for (const c of cancels) {
        const nowIso = new Date(await serverNowMs()).toISOString();
        const res = await db.ref(`refill_requests/${c.id}`).transaction((cur) => core.cancelRequestTxn(cur, { nowIso, runId }));
        const ok = res.committed && res.snapshot.val()?.s50WatchPe?.run === runId;
        console.log(`  cancel ${c.id} ${c.name} ${c.size || "_"}: ${ok ? "cancelled" : "left (changed since)"}`);
      }
      console.log(`audit / rollback file: ${file}`);
      console.log("next: the next hourly refill scan withdraws the engine-locked PE watch requests (no_longer_needed); then run --verify, and --return if the dry run showed units at PE");
    }
  }
} catch (e) {
  console.error(e instanceof IndexMissing ? `STOP: ${e.message}` : e);
  process.exitCode = process.exitCode || 1;
} finally {
  await admin.app().delete().catch(() => {});
}

// ─── S69 REPAIR (Junid 11 Dec 12:30): clothing intakes stuck on the Hub 2 step ──
// Phones on the pre-11:37 build never showed step 3 ("Take to Hub 2 now"), so
// these records stayed pending: their shop + Concrete sizes MOVED, Hub 2 got
// nothing, and the units are still at Central. Per record (only while every
// s1/s2 size is in and NO s3 size moved):
//   1. BACKUP the record, Hub 2's cells and locks for the product;
//   2. the Hub 2 leftover is recomputed NOW — min(Hub 2 target − what Hub 2
//      holds, what Central holds now, the engine cap), planHubLeg — and raised
//      as a normal Hub 2 refill in the first-batch hub leg's shape (the same
//      shape as the Hub 2 leftover rows Junid said to KEEP, 11:57). A size
//      already bookkept at Hub 2 (open request / engine lock) is skipped;
//   3. each s3 size is marked done {qty 0, none, requestId} and the record is
//      closed by finishIntake (History row), so no phone shows it again.
//   node scripts/s69-repair-hub2-step.mjs pid…                 # dry run
//   node scripts/s69-repair-hub2-step.mjs pid… --execute --log <file>
import { writeFileSync, existsSync } from "fs";
import { dirname, join } from "path"; import { fileURLToPath } from "url"; import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2); const EXECUTE = argv.includes("--execute"); const LOG = argv[argv.indexOf("--log") + 1];
const PIDS = argv.filter((a, i) => /^p\d+$/.test(a) && argv[i - 1] !== "--log");
if (EXECUTE && (!LOG || existsSync(LOG))) { console.error("--execute needs a new --log file"); process.exit(1); }
const req = adminRequire(import.meta.url); const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(); const once = async (p) => (await db.ref(p).once("value")).val();
const ia = req(join(ROOT, "functions/lib/intake-autosolve.cjs"));
const engine = req(join(ROOT, "functions/lib/refill-engine.cjs"));
const { loadNetwork } = req(join(ROOT, "functions/lib/network-load.cjs"));
const { seedIfAbsent } = req(join(ROOT, "functions/lib/first-batch.cjs"));
const REASON = "Hub 2 leftover at intake — a normal Hub 2 refill (S69 repair, Junid 11 Dec 2026)";
(async () => {
  const [config, network] = await Promise.all([once("config/refillEngine"), loadNetwork(db)]);
  const log = { at: new Date().toISOString(), records: {} };
  for (const pid of PIDS) {
    const rec = await once(`settings/autosolve/intake/${pid}`); const product = await once(`products/${pid}`);
    const s3 = rec?.steps?.s3;
    const s12in = ["s1", "s2"].every((s) => Object.keys(rec?.steps?.[s]?.lines || {}).every((k) => rec.done?.[rec.steps[s].loc]?.[k] && !rec.done[rec.steps[s].loc][k].claiming));
    const s3moved = s3 && Object.keys(s3.lines || {}).some((k) => rec.done?.[s3.loc]?.[k]);
    if (!rec || rec.status !== "pending" || rec.kind !== "clothing" || !s3 || !s12in || s3moved) { console.log(pid, "SKIP", { status: rec?.status, s3: !!s3, s12in, s3moved }); continue; }
    const hub = s3.loc;
    const central = await once(`stock/central/${pid}`);
    const leg = await ia.planHubLeg({ db, pid, product, shop: rec.shop, central: central || {}, plannedOut: {}, config, network });
    const open = Object.entries((await db.ref("refill_requests").orderByChild("productId").equalTo(pid).once("value")).val() || {}).filter(([, r]) => r.status === "open" && r.requestingLocation === hub);
    const locks = await once(`refill_engine/open/${hub}/${pid}`);
    const queued = new Set(open.map(([, r]) => String(r.size).replace(/[.#$[\]/\s]/g, "_")));
    const lines = (leg.lines || []).filter((l) => !queued.has(l.key) && !(locks && locks[engine.encodeSizeKey(l.size)]));
    console.log(pid, rec.name, "| hub", hub, "| raise:", lines.map((l) => `${l.size}×${l.qty}`).join(" ") || "nothing", "| was planned:", Object.values(s3.lines).map((l) => `${l.size}×${l.qty}`).join(" "), leg.none ? `| none: ${leg.none}` : "");
    if (!EXECUTE) continue;
    log.records[pid] = { backup: { rec, hubRow: await once(`stock/${hub}/${pid}`), locks }, raised: {} };
    writeFileSync(LOG, JSON.stringify(log, null, 1));
    const nowMs = Date.now(), nowIso = new Date(nowMs).toISOString(), runId = `first_batch:in_${pid}`, hubRow = log.records[pid].backup.hubRow;
    const upd = {};
    for (const l of lines) {
      const lockPath = `refill_engine/open/${hub}/${pid}/${engine.encodeSizeKey(l.size)}`;
      const claim = await db.ref(lockPath).transaction((cur) => (cur ? undefined : { qty: l.qty, source: "central", createdAt: nowIso, runId, pending: true }));
      if (!claim.committed) continue;
      if (!(hubRow && hubRow[l.key] != null)) await db.ref(`settings/autosolve/intake/${pid}/seeds/${hub}/${l.key}`).set(true);
      await seedIfAbsent(db, `stock/${hub}/${pid}/${l.key}`, nowIso, network);
      const id = db.ref("refill_requests").push().key;
      upd[`refill_requests/${id}`] = { productId: pid, size: l.size, qty: l.qty, requestingLocation: hub, status: "open", createdAt: nowIso,
        createdFrom: { firstBatch: true, solveId: `in_${pid}`, source: "central", store: rec.shop, via: "first_batch_hub2_leg", intake: true, by: "system:s69-repair" },
        requestSource: "solve", earlyRelease: { at: nowIso, by: "system:s69-repair", reason: REASON } };
      upd[lockPath] = { qty: l.qty, source: "central", createdAt: nowIso, runId, refillId: id, orderId: null, orderCreatedAt: null };
      upd[`refill_engine/autosolve/intakeRows/${id}`] = { pid, loc: hub, at: nowMs };
      log.records[pid].raised[l.key] = { id, qty: l.qty };
    }
    for (const k of Object.keys(s3.lines)) upd[`settings/autosolve/intake/${pid}/done/${hub}/${k}`] = { qty: 0, at: nowMs, by: "system:s69-repair", none: "raised as a normal Hub 2 refill (S69 repair)", ...(log.records[pid].raised[k] ? { requestId: log.records[pid].raised[k].id } : {}) };
    upd[`settings/autosolve/intake/${pid}/hubLeg`] = { ...(rec.hubLeg || {}), repairedAt: nowMs, by: "system:s69-repair", requests: Object.keys(log.records[pid].raised).length };
    await db.ref().update(upd);
    await ia.finishIntake({ db, pid, uid: "system:s69-repair", nowMs });
    log.records[pid].status = await once(`settings/autosolve/intake/${pid}/status`);
    writeFileSync(LOG, JSON.stringify(log, null, 1));
    console.log("   → raised", JSON.stringify(log.records[pid].raised), "record", log.records[pid].status);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

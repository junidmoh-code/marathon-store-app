// ─── S69-INTAKEFIX: move the stock staff confirmed at intake (Junid, 11 Dec 2026 11:09 + 11:12) ──
// Before PR #1178 the intake pop-up's Confirm RAISED a Source request instead of
// moving stock. Staff physically carried the units; the system still had them at
// Central. Junid 11:12: "Use the quantities recorded at intake … move that stock
// to the correct shop yourself, cancel the matching Source requests."
//
// For each intake record (settings/autosolve/intake/{pid}) given on the command
// line, every STAFF-CONFIRMED size (done/{loc}/{key}, raised by a tap) whose
// request is still OPEN and UNTOUCHED (nothing sent, no pick in progress):
//   1. BACKUP first (request, its engine lock, the Central and destination cells);
//   2. CANCEL the request (refill-scan closeRequestTxn, requireUntouched — a pick
//      that lands in between wins) and release its lock;
//   3. MOVE the same qty Central → that place with the server writer
//      (applyMovementAdmin transfer_out, the same writer PR #1178's intake tap
//      uses), movement id intake_{pid}_{loc}_{key} — the id the fixed pop-up
//      would use, so a stale pop-up tap afterwards can never move it twice.
//      If Central refuses (insufficient), the request is put back from backup.
// A request already sent/fulfilled is LISTED and never moved again. Server-raised
// Hub 2 leftover rows (via first_batch_hub2_leg — nobody tapped them, nothing was
// carried) are listed and left open.
//
//   node scripts/s69-correct-intakes.mjs p1 p2 …                         # dry run
//   node scripts/s69-correct-intakes.mjs p1 p2 … --execute --log <file.json>
// Reverse: scripts/s69-reverse-intakes.mjs --log <file.json>
import { writeFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const EXECUTE = argv.includes("--execute");
const LOG = opt("--log");
const PIDS = argv.filter((a, i) => /^p\d+$/.test(a) && argv[i - 1] !== "--log");
if (!PIDS.length) { console.error("give product ids"); process.exit(1); }
if (EXECUTE && !LOG) { console.error("--execute needs --log <file>"); process.exit(1); }
if (EXECUTE && existsSync(LOG)) { console.error(`${LOG} exists — refusing to overwrite`); process.exit(1); }
const REASON = "intake_moved_on_the_spot";
const req = adminRequire(import.meta.url);
const { _closeRequestTxn: closeRequestTxn } = req(join(ROOT, "functions", "refill-scan.cjs"));
const { requestUntouched, pickInProgress } = req(join(ROOT, "functions", "lib", "shop-source-rule.cjs"));
const { applyMovementAdmin } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
const ILLEGAL = /[.#$[\]/\s]/g;
const engineKey = (s) => { const v = s == null ? "" : String(s).trim(); return !v ? "_" : v.replace(ILLEGAL, "_"); };
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const once = async (p) => (await db.ref(p).once("value")).val();

(async () => {
  const nowMs = Date.now();
  const plan = [], skipped = [], leftOpen = [];
  for (const pid of PIDS) {
    const rec = await once(`settings/autosolve/intake/${pid}`);
    const name = await once(`products/${pid}/name`);
    for (const [loc, keys] of Object.entries(rec?.done || {})) {
      for (const [key, d] of Object.entries(keys || {})) {
        const r = d?.requestId ? await once(`refill_requests/${d.requestId}`) : null;
        const row = { pid, name, loc, key, size: r?.size ?? key, qty: Number(d?.qty) || 0, requestId: d?.requestId || null };
        if (!r) { skipped.push({ ...row, why: "no request" }); continue; }
        if (r.createdFrom?.via === "first_batch_hub2_leg") { leftOpen.push({ ...row, status: r.status, why: "server-raised Hub 2 leftover, nobody confirmed carrying it" }); continue; }
        if (r.status !== "open") { skipped.push({ ...row, why: `request ${r.status}${r.cancelReason ? "/" + r.cancelReason : ""}, sent ${r.sentQty || 0}` }); continue; }
        if (!requestUntouched(r, nowMs)) { skipped.push({ ...row, why: pickInProgress(r, nowMs) ? "pick in progress" : `already sent ${r.sentQty}` }); continue; }
        if (await once(`stock_movements/intake_${pid}_${loc}_${key}`)) { skipped.push({ ...row, why: "already moved (movement exists)" }); continue; }
        if (Number(r.qty) !== row.qty) row.note = `request qty ${r.qty} ≠ confirmed ${row.qty}; moving confirmed`;
        plan.push({ ...row, request: r });
      }
    }
  }
  const tot = {}; for (const p of plan) { const k = `${p.name} → ${p.loc}`; tot[k] = (tot[k] || 0) + p.qty; }
  console.log(`# S69 correct intakes — ${EXECUTE ? "EXECUTE" : "DRY RUN"}`);
  console.log(`to move + cancel: ${plan.length}`); for (const p of plan) console.log(`  ${p.name} [${p.pid}] ${p.size} ×${p.qty} central → ${p.loc} | cancel ${p.requestId}${p.note ? " | " + p.note : ""}`);
  console.log("totals:", JSON.stringify(tot, null, 1));
  console.log(`skipped: ${skipped.length}`); for (const s of skipped) console.log(`  ${s.name} ${s.loc} ${s.size} ×${s.qty} ${s.requestId} — ${s.why}`);
  console.log(`left open: ${leftOpen.length}`); for (const s of leftOpen) console.log(`  ${s.name} ${s.loc} ${s.size} ×${s.qty} ${s.requestId} (${s.status}) — ${s.why}`);
  if (!EXECUTE) process.exit(0);

  // 1. BACKUP everything this run may write, before any write.
  const backup = { at: new Date(nowMs).toISOString(), by: "scripts/s69-correct-intakes.mjs", requests: {}, locks: {}, cells: {} };
  for (const p of plan) {
    backup.requests[p.requestId] = p.request;
    const lp = `refill_engine/open/${p.loc}/${p.pid}/${engineKey(p.size)}`; backup.locks[lp] = await once(lp);
    for (const l of ["central", p.loc]) { const cp = `stock/${l}/${p.pid}/${p.key}`; backup.cells[cp] = await once(cp); }
  }
  const log = { backup, moves: [], skipped, leftOpen };
  const save = () => writeFileSync(LOG, JSON.stringify(log, null, 1));
  save(); console.log(`\nbacked up → ${LOG}`);

  for (const p of plan) {
    const nowIso = new Date().toISOString();
    const c = { dest: p.loc, pid: p.pid, sizeKey: engineKey(p.size), refillId: p.requestId, reason: REASON, cancelReason: REASON, rrStatus: "cancelled", requireUntouched: true };
    const res = await db.ref(`refill_requests/${p.requestId}`).transaction((raw) => {
      // COLD-NULL: the first callback sees null; judge the pre-read instead — a
      // mismatch with the server re-runs this on the real value.
      const cur = raw === null ? p.request : raw;
      const out = closeRequestTxn(cur, c, nowIso);
      return out && typeof out === "object" ? { ...out, cancelNote: "S69-INTAKEFIX: staff carried this at intake; the stock was moved Central → shop by stock movement (Junid, 11 Dec 2026). Backed up first; never fulfilled." } : out;
    });
    const after = res.snapshot.val();
    if (!res.committed || after?.cancelReason !== REASON) { log.moves.push({ ...p, request: undefined, outcome: `not cancelled (${after?.status}) — not moved` }); save(); continue; }
    const lockPath = `refill_engine/open/${p.loc}/${p.pid}/${engineKey(p.size)}`;
    const pre = backup.locks[lockPath];
    if (pre && pre.refillId === p.requestId) {
      await db.ref(lockPath).transaction((raw) => { const cur = raw === null ? pre : raw; return cur && cur.refillId === p.requestId ? null : (raw === null ? null : undefined); });
    }
    const movementId = `intake_${p.pid}_${p.loc}_${p.key}`;
    const mv = await applyMovementAdmin(db, {
      type: "transfer_out", productId: p.pid, size: String(p.size), sizeKey: p.key, qty: p.qty, from: "central", to: p.loc,
      movementId, actor: "system:s69-intakefix", actorRole: "intake",
      reason: "Carried at intake, confirmed in the pop-up; recorded by S69-INTAKEFIX (Junid, 11 Dec 2026)",
      link: { intake: p.pid, refillId: p.requestId },
    }, { nowIso });
    if (!mv.ok) {
      // Nothing moved: put the request and its lock back exactly as backed up.
      await db.ref(`refill_requests/${p.requestId}`).set(p.request);
      if (pre) await db.ref(lockPath).set(pre);
      log.moves.push({ ...p, request: undefined, outcome: `move refused (${mv.reason}, available ${mv.available}) — request restored` }); save(); continue;
    }
    log.moves.push({ ...p, request: undefined, movementId, outcome: "moved + cancelled", at: nowIso }); save();
  }
  console.log("\n## after — re-read");
  for (const m of log.moves) {
    const rr = await once(`refill_requests/${m.requestId}`);
    const cen = await once(`stock/central/${m.pid}/${m.key}/qty`), dst = await once(`stock/${m.loc}/${m.pid}/${m.key}/qty`);
    console.log(`  ${m.name} ${m.size} ×${m.qty} → ${m.loc}: ${m.outcome} | request ${rr?.status}/${rr?.cancelReason || "-"} | central ${cen} ${m.loc} ${dst}`);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

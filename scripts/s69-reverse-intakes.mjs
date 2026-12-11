// ─── S69-INTAKEFIX REVERSE: undo scripts/s69-correct-intakes.mjs from its log ──
// For every "moved + cancelled" entry in --log: moves the same qty back
// place → Central (applyMovementAdmin transfer_out, id s69rev_<movementId>, so a
// rerun never moves twice), then puts the request and its engine lock back
// exactly as backed up — only while the request is still the one we cancelled.
// Dry run unless --execute. Only for undoing the correction; never needed otherwise.
//   node scripts/s69-reverse-intakes.mjs --log <file.json> [--execute]
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const LOG = argv[argv.indexOf("--log") + 1];
const EXECUTE = argv.includes("--execute");
const log = JSON.parse(readFileSync(LOG, "utf8"));
const req = adminRequire(import.meta.url);
const { applyMovementAdmin } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const once = async (p) => (await db.ref(p).once("value")).val();
const ILLEGAL = /[.#$[\]/\s]/g;
const engineKey = (s) => { const v = s == null ? "" : String(s).trim(); return !v ? "_" : v.replace(ILLEGAL, "_"); };
(async () => {
  const todo = log.moves.filter((m) => m.outcome === "moved + cancelled");
  console.log(`# S69 reverse — ${EXECUTE ? "EXECUTE" : "DRY RUN"}: ${todo.length} moves`);
  for (const m of todo) {
    console.log(`  ${m.name} ${m.size} ×${m.qty} ${m.loc} → central; restore ${m.requestId}`);
    if (!EXECUTE) continue;
    const nowIso = new Date().toISOString();
    const mv = await applyMovementAdmin(db, { type: "transfer_out", productId: m.pid, size: String(m.size), sizeKey: m.key, qty: m.qty, from: m.loc, to: "central",
      movementId: `s69rev_${m.movementId}`, actor: "system:s69-intakefix", actorRole: "intake", reason: "S69-INTAKEFIX reverse of the intake correction", link: { intake: m.pid, reverses: m.movementId } }, { nowIso });
    console.log(`    move back: ${mv.ok ? "ok" : mv.reason}`);
    if (!mv.ok) continue;
    const cur = await once(`refill_requests/${m.requestId}`);
    if (cur?.status === "cancelled" && cur?.cancelReason === "intake_moved_on_the_spot") await db.ref(`refill_requests/${m.requestId}`).set(log.backup.requests[m.requestId]);
    const lp = `refill_engine/open/${m.loc}/${m.pid}/${engineKey(m.size)}`;
    if (log.backup.locks[lp] && (await once(lp)) == null) await db.ref(lp).set(log.backup.locks[lp]);
    console.log(`    request ${m.requestId} → ${(await once(`refill_requests/${m.requestId}/status`))}`);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

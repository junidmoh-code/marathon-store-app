// ─── S69 REPAIR (Junid 11 Dec 12:36): restocks at Central that got the old wizard ──
// Stock received at Central into an EXISTING sneaker/clothing product opened the
// old "Initial distribution" wizard; nothing was distributed. Each product here
// is handed to restockIntake (the deployed intakeAutoSolveRestock logic), with
// the RECEIVING phone's device id, so the agreed pop-up appears on that phone
// and the stock moves when staff Confirm. Only a product with NO open refill
// request since its receive (a scan-raised one is already distributing it).
//   node scripts/s69-repair-restocks.mjs pid…                 # dry run
//   node scripts/s69-repair-restocks.mjs pid… --execute --log <file>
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
(async () => {
  const log = { at: new Date().toISOString(), products: {} };
  for (const pid of PIDS) {
    const recv = Object.values((await db.ref("stock_movements").orderByChild("ts").startAt(new Date(Date.now() - 12 * 3600e3).toISOString()).once("value")).val() || {})
      .filter((m) => m.productId === pid && m.type === "received" && m.to === "central").sort((a, b) => (a.ts < b.ts ? 1 : -1))[0];
    const open = Object.values((await db.ref("refill_requests").orderByChild("productId").equalTo(pid).once("value")).val() || {}).filter((r) => r.status === "open" && recv && r.createdAt >= recv.ts);
    const name = await once(`products/${pid}/name`); const deviceId = recv?.by?.deviceId || null;
    console.log(pid, name, "| received", recv?.ts, "by", recv?.by?.personName, deviceId, "| open requests since", open.length);
    if (!recv || open.length || !EXECUTE) continue;
    log.products[pid] = { backup: { intake: await once(`settings/autosolve/intake/${pid}`), round: await once(`settings/autosolve/intakeRound/${pid}`) }, receivedAt: recv.ts, deviceId };
    writeFileSync(LOG, JSON.stringify(log, null, 1));
    log.products[pid].out = await ia.restockIntake({ db, uid: "system:s69-repair", isSuper: true, data: { pid, deviceId }, nowMs: Date.now() });
    const rec = await once(`settings/autosolve/intake/${pid}`);
    log.products[pid].plan = rec ? Object.fromEntries(Object.entries(rec.steps || {}).map(([s, st]) => [s, { loc: st.loc, lines: Object.values(st.lines || {}).map((l) => `${l.size}×${l.qty}`) }])) : null;
    log.products[pid].status = rec?.status || null;
    writeFileSync(LOG, JSON.stringify(log, null, 1));
    console.log("   →", JSON.stringify(log.products[pid].out), rec?.status, JSON.stringify(log.products[pid].plan));
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

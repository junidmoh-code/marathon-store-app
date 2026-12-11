// S69 read-only: intake records since 10 Dec + their requests and stock.
import { dirname, join } from "path"; import { fileURLToPath } from "url"; import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url); const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(); const once = async (p) => (await db.ref(p).once("value")).val();
const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
const keyAt = (ms) => { let s = ""; for (let i = 0; i < 8; i++) { s = PUSH[ms % 64] + s; ms = Math.floor(ms / 64); } return s; };
const LOCS = ["central","marathon-pe","concrete","hub1","hub2","hub3","trophy","marathon-pine"];
(async () => {
  const keys = Object.keys((await db.ref("settings/autosolve/intake").orderByKey().limitToLast(200).once("value")).val() || {});
  console.log("intake records:", keys.length);
  const rows = (await db.ref("refill_requests").orderByKey().startAt(keyAt(Date.parse("2026-12-09T22:00:00Z"))).once("value")).val() || {};
  const intakeRows = Object.entries(rows).filter(([, r]) => r?.createdFrom?.intake === true);
  const pids = new Set([...keys, ...intakeRows.map(([, r]) => r.productId)]);
  const out = {};
  for (const pid of pids) {
    const rec = await once(`settings/autosolve/intake/${pid}`); const name = await once(`products/${pid}/name`);
    const stock = {}; for (const l of LOCS) { const s = await once(`stock/${l}/${pid}`); if (s) stock[l] = Object.fromEntries(Object.entries(s).map(([k, c]) => [k, c?.qty])); }
    const rq = intakeRows.filter(([, r]) => r.productId === pid).map(([id, r]) => ({ id, dest: r.requestingLocation, size: r.size, qty: r.qty, status: r.status, sentQty: r.sentQty || 0, cancelReason: r.cancelReason || null, via: r.createdFrom?.via }));
    const otherRq = Object.entries(rows).filter(([, r]) => r.productId === pid && r?.createdFrom?.intake !== true).map(([id, r]) => ({ id, dest: r.requestingLocation, size: r.size, qty: r.qty, status: r.status, from: Object.keys(r.createdFrom || {}).join(",") }));
    out[pid] = { name, status: rec?.status, decision: rec?.decision?.reason || rec?.reason, savedAt: rec?.createdAt || rec?.at, steps: rec?.steps ? Object.fromEntries(Object.entries(rec.steps).map(([k, s]) => [k, { loc: s.loc || s.place, lines: s.lines, confirmed: s.confirmed }])) : null, stock, intakeRequests: rq, otherRequests: otherRq };
  }
  console.log(JSON.stringify(out, null, 1)); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

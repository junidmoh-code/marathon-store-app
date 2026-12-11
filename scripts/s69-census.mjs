// S69 read-only: every intake record (last 200 keys) since a time, step-by-step progress.
import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url); const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const since = Date.parse(process.argv[2] || "2026-12-11T06:00:00Z");
const recs = (await db.ref("settings/autosolve/intake").orderByKey().limitToLast(200).once("value")).val() || {};
const t = (ms) => new Date(ms + 2 * 3600e3).toISOString().slice(11, 19);
for (const [pid, r] of Object.entries(recs)) {
  if (!r || num(r.at) < since) continue;
  const steps = Object.entries(r.steps || {}).map(([s, st]) => { const ks = Object.keys(st.lines || {}); const d = ks.filter((k) => r.done?.[st.loc]?.[k] && !r.done[st.loc][k].claiming); const mv = ks.filter((k) => r.done?.[st.loc]?.[k]?.movementId); const rq = ks.filter((k) => r.done?.[st.loc]?.[k]?.requestId); return `${s}:${st.loc} ${d.length}/${ks.length}${mv.length ? " mv" + mv.length : ""}${rq.length ? " RQ" + rq.length : ""}`; }).join(" | ");
  console.log(t(num(r.at)), pid, (r.name || "").slice(0, 32).padEnd(32), r.kind, r.status, r.decided || (r.auto ? "auto" : r.ask ? "ask" : ""), r.left ? "LEFT@" + t(r.left.at) : "", "dev:" + (r.by?.deviceId || "").slice(0, 4), "|", steps || JSON.stringify({ reason: r.reason }).slice(0, 80));
}
function num(v) { return Number(v) || 0; }
process.exit(0);

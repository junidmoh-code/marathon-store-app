// S27 read-only: open /refill_requests rows Central → marathon-pe / trophy, by key window (push keys = time), paged.
import { writeFileSync } from "fs";
import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const SINCE = Date.parse(process.argv[2] || "2026-09-15T00:00:00Z");
const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
const floor = (ms) => { let t = Math.floor(ms), s = ""; for (let i = 0; i < 8; i++) { s = PUSH.charAt(t % 64) + s; t = Math.floor(t / 64); } return s; };
let cursor = floor(SINCE), first = true, n = 0;
const all = [], shapes = {};
for (;;) {
  const snap = await db.ref("refill_requests").orderByKey().startAt(cursor).limitToFirst(501).once("value");
  const keys = []; snap.forEach((c) => { keys.push(c.key); });
  let added = 0;
  for (const k of keys) {
    if (!first && k === cursor) continue; added++; n++;
    const r = snap.child(k).val() || {};
    const src = r.sourceLocation ?? r.source ?? r.createdFrom?.source ?? null;
    const key = `${r.status}|${src}|${r.requestingLocation}`; shapes[key] = (shapes[key] || 0) + 1;
    if (r.status === "open" && (r.requestingLocation === "marathon-pe" || r.requestingLocation === "trophy") && src === "central") all.push({ id: k, ...r });
  }
  if (!added || keys.length < 501) break;
  cursor = keys[keys.length - 1]; first = false;
}
writeFileSync(process.argv[3], JSON.stringify(all, null, 1));
console.log("rows read", n, "open central->shop", all.length);
console.log(Object.entries(shapes).filter(([k]) => k.startsWith("open|")).sort((a, b) => b[1] - a[1]).slice(0, 20));
process.exit(0);

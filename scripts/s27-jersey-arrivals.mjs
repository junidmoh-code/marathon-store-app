// S27 read-only: first arrival at Hub 2 for each soccer-jersey pid, from the ledger, one day per query (ts index).
import { readFileSync, writeFileSync } from "fs";
import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const pids = new Set(JSON.parse(readFileSync(process.argv[2], "utf8")));
const out = {};
const days = []; for (let t = Date.parse("2026-06-19T00:00:00Z"); t < Date.now() + 864e5; t += 864e5) days.push(t);
let rows = 0;
for (let i = 0; i < days.length; i += 8) {
  await Promise.all(days.slice(i, i + 8).map(async (t) => {
    const s = new Date(t).toISOString(), e = new Date(t + 864e5 - 1).toISOString();
    const snap = await db.ref("stock_movements").orderByChild("ts").startAt(s).endAt(e).once("value");
    snap.forEach((c) => { rows++; const m = c.val(); if (m && m.to === "hub2" && pids.has(m.productId)) (out[m.productId] ||= []).push({ id: c.key, ts: m.ts, type: m.type, from: m.from || null, qty: m.qty, size: m.size, reason: m.reason || null }); });
  }));
}
writeFileSync(process.argv[3], JSON.stringify(out));
console.log("rows scanned", rows, "pids with arrivals", Object.keys(out).length);
process.exit(0);

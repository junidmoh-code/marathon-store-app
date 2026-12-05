// S27 read-only: every ledger row (any type) for the given pids, one day per ts-index query. No writes.
import { readFileSync, writeFileSync } from "fs";
import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const pids = new Set(JSON.parse(readFileSync(process.argv[2], "utf8")));
const out = {}; let rows = 0;
const days = []; for (let t = Date.parse("2026-06-19T00:00:00Z"); t < Date.now() + 864e5; t += 864e5) days.push(t);
for (let i = 0; i < days.length; i += 8) {
  await Promise.all(days.slice(i, i + 8).map(async (t) => {
    const snap = await db.ref("stock_movements").orderByChild("ts").startAt(new Date(t).toISOString()).endAt(new Date(t + 864e5 - 1).toISOString()).once("value");
    snap.forEach((c) => { rows++; const m = c.val(); if (m && pids.has(m.productId)) (out[m.productId] ||= []).push({ id: c.key, ...m }); });
  }));
}
writeFileSync(process.argv[3], JSON.stringify(out));
console.log("rows scanned", rows, "pids", Object.keys(out).length);
process.exit(0);

// S27: one rollback file from the ledger itself — for every planned line, the stock_movements row with its fixed id.
import { readFileSync, writeFileSync } from "fs";
import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const [planF, out, ...rbFiles] = process.argv.slice(2);
const P = JSON.parse(readFileSync(planF, "utf8"));
const rbs = rbFiles.map((f) => JSON.parse(readFileSync(f, "utf8")));
const results = [];
for (let i = 0; i < P.lines.length; i += 40) await Promise.all(P.lines.slice(i, i + 40).map(async (l) => {
  const row = (await db.ref(`stock_movements/${l.movementId}`).once("value")).val();
  const last = rbs.flatMap((r) => r.results).filter((x) => x.pid === l.pid && x.sizeKey === l.sizeKey);
  results.push({ pid: l.pid, sizeKey: l.sizeKey, size: l.size, planned: l.qty, movementId: l.movementId, moved: row ? Number(row.qty) : 0,
    ok: !!row, before: row?.before ?? null, after: row?.after ?? null, negativeCleared: row?.negativeCleared ?? null, reason: row ? null : (last.map((x) => x.reason).filter(Boolean).pop() || "not_moved"),
    heldNow: last.map((x) => x.heldNow).filter((v) => v != null).pop() ?? null });
}));
const merged = { at: rbs[0].at, reason: rbs[0].reason, from: "hub2", to: "marathon-pe", sources: rbFiles, undo: "node scripts/s27-hub2-to-pe.mjs --undo <this file> --execute", planned: rbs[0].planned, results };
writeFileSync(out, JSON.stringify(merged, null, 1));
const moved = results.filter((x) => x.moved > 0);
console.log(JSON.stringify({ lines: results.length, movedLines: moved.length, units: moved.reduce((n, x) => n + x.moved, 0), products: new Set(moved.map((x) => x.pid)).size, notMoved: results.filter((x) => !x.ok).map((x) => [x.pid, x.sizeKey, x.planned, x.reason]) }));
process.exit(0);

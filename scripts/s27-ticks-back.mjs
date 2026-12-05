#!/usr/bin/env node
// S27-HUBMOVE (5 Dec 22:00, Junid's coded release of his 21:37 email): every product he TICKED on the pull page goes
// back from Marathon PE to Hub 2. Trophy's 31 (already returned by s27-trophy-back.mjs) are excluded via --exclude.
// Per-product undo: --undo rb.json --execute --only p1,p2 (omit --only to undo all).
// Exact sizes and qty from the PART 1 merged rollback (what landed at marathon-pe per line). Same server movement
// writer as PART 1 (functions/lib/admin-movement.cjs, transfer_out marathon-pe -> hub2), reason below, fixed movementIds
// (idempotent). Units sold at Marathon PE since the move, or held there for a website order (/online_reservations
// locs.marathon-pe), stay at Marathon PE and are listed. Reads by key only (cells, holds) plus the ts index for today.
//   --plan out.json --pids ticked.json --exclude trophy31.json --part1 rollback-part1-merged.json     dry run, no writes
//   --execute plan.json --rollback rb.json                                       rollback file written BEFORE any move
//   --undo rb.json --execute                                                     moves each returned line back to marathon-pe
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
export const REASON = "Junid pull-page return to Hub 2, 5 Dec";
const ACTOR = "system:s27-hubmove", FROM = "marathon-pe", TO = "hub2";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
const { applyMovementAdmin } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const heldAt = (holds, loc) => Object.values(holds || {}).reduce((n, h) => n + Math.max(0, Number(h && h.locs && h.locs[loc]) || 0), 0);

async function plan(out) {
  const ex = new Set(opt("--exclude") ? JSON.parse(readFileSync(opt("--exclude"), "utf8")).map((x) => x.pid || x) : []);
  const pids = JSON.parse(readFileSync(opt("--pids"), "utf8")).filter((x) => !ex.has(x.pid));
  const P1 = JSON.parse(readFileSync(opt("--part1"), "utf8"));
  const want = new Map(pids.map((x) => [x.pid, x]));
  const p1 = P1.results.filter((x) => x.moved > 0 && want.has(x.pid));
  // Sales at marathon-pe since the PART 1 move, for these pids (ts index, today's window only).
  const since = P1.at || "2026-12-05T12:00:00Z";
  const snap = await db.ref("stock_movements").orderByChild("ts").startAt(since).once("value");
  const sold = {};
  snap.forEach((c) => { const m = c.val(); if (m && m.type === "sold" && m.from === FROM && want.has(m.productId)) { const k = m.productId + "|" + m.size; sold[k] = (sold[k] || 0) + (Number(m.qty) || 0); } });
  const lines = await Promise.all(p1.map(async (x) => {
    const [cell, holds] = await Promise.all([val(`stock/${FROM}/${x.pid}/${x.sizeKey}`), val(`online_reservations/${x.pid}/${x.sizeKey}`)]);
    const onHand = Number(cell && cell.qty) || 0, held = heldAt(holds, FROM);
    const soldSince = sold[x.pid + "|" + x.size] || 0; // a unit sold at PE since the move counts as one of the moved units: it stays (listed)
    const qty = Math.max(0, Math.min(x.moved - soldSince, onHand - held));
    return { pid: x.pid, name: want.get(x.pid).name, size: x.size, sizeKey: x.sizeKey, movedPart1: x.moved, onHandPe: onHand, heldPe: held,
      soldPeSinceMove: sold[x.pid + "|" + x.size] || 0, qty, leftBehind: x.moved - qty, movementId: `s27ticks_${x.pid}_${x.sizeKey}` };
  }));
  const units = lines.reduce((n, l) => n + l.qty, 0), part1 = lines.reduce((n, l) => n + l.movedPart1, 0);
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), reason: REASON, from: FROM, to: TO, products: new Set(lines.map((l) => l.pid)).size, part1Units: part1, units, lines }, null, 1));
  console.log(JSON.stringify({ products: new Set(lines.map((l) => l.pid)).size, lines: lines.length, part1Units: part1, unitsToReturn: units, leftBehind: lines.filter((l) => l.leftBehind > 0) }));
}

async function execute(planFile, rollbackFile) {
  const P = JSON.parse(readFileSync(planFile, "utf8"));
  if (existsSync(rollbackFile)) throw new Error("rollback file exists — refusing to overwrite: " + rollbackFile);
  const rb = { at: new Date().toISOString(), reason: REASON, from: FROM, to: TO, undo: "node scripts/s27-ticks-back.mjs --undo <this file> --execute", planned: P.lines.map((l) => ({ pid: l.pid, size: l.size, sizeKey: l.sizeKey, plannedQty: l.qty, movementId: l.movementId })), results: [] };
  writeFileSync(rollbackFile, JSON.stringify(rb, null, 1));
  for (const l of P.lines) {
    let r = { ok: false, reason: "planned_zero" }, qty = 0, held = 0;
    for (let a = 0; a < 3 && l.qty > 0; a++) {
      const [cell, holds] = await Promise.all([val(`stock/${FROM}/${l.pid}/${l.sizeKey}`), val(`online_reservations/${l.pid}/${l.sizeKey}`)]);
      held = heldAt(holds, FROM);
      qty = Math.max(0, Math.min(l.movedPart1 - (l.soldPeSinceMove || 0), (Number(cell && cell.qty) || 0) - held));
      if (qty <= 0) { r = { ok: false, reason: held > 0 ? "all_held_for_website" : (l.soldPeSinceMove ? "sold_at_pe" : "nothing_left") }; break; }
      try {
        r = await applyMovementAdmin(db, { type: "transfer_out", productId: l.pid, size: l.size, sizeKey: l.sizeKey, qty, from: FROM, to: TO,
          reason: REASON, movementId: l.movementId, actor: ACTOR, actorRole: "admin", link: { s27: "pull-ticks-back-to-hub2" } }, { nowIso: new Date().toISOString() });
      } catch (e) { r = { ok: false, reason: "threw", error: String(e && e.message || e).slice(0, 300) }; break; }
      if (r.ok || r.reason !== "insufficient_stock") break;
    }
    let moved = 0, row = null;
    if (r.ok) { row = await val(`stock_movements/${l.movementId}`); moved = Number(row && row.qty) || 0; }
    rb.results.push({ pid: l.pid, name: l.name, sizeKey: l.sizeKey, size: l.size, movedPart1: l.movedPart1, heldNow: held, moved, movementId: l.movementId,
      before: row ? row.before : null, after: row ? row.after : null, negativeCleared: row ? row.negativeCleared || null : null, ...r });
    writeFileSync(rollbackFile, JSON.stringify(rb, null, 1));
  }
  const m = rb.results.filter((x) => x.moved > 0);
  console.log(JSON.stringify({ lines: P.lines.length, movedLines: m.length, unitsMoved: m.reduce((n, x) => n + x.moved, 0), notFull: rb.results.filter((x) => x.moved < x.movedPart1).map((x) => [x.name, x.size, x.movedPart1 - x.moved, x.reason]) }));
}

async function undo(rollbackFile) {
  const rb = JSON.parse(readFileSync(rollbackFile, "utf8"));
  const only = opt("--only") ? new Set(opt("--only").split(",")) : null;
  for (const x of rb.results) {
    if (!(x.moved > 0) || (only && !only.has(x.pid))) continue;
    const r = await applyMovementAdmin(db, { type: "transfer_out", productId: x.pid, size: x.size, sizeKey: x.sizeKey, qty: x.moved, from: TO, to: FROM,
      reason: "Undo: " + REASON, movementId: `${x.movementId}_undo`, actor: ACTOR, actorRole: "admin", link: { s27: "pull-ticks-back-undo" } }, { nowIso: new Date().toISOString() });
    console.log(x.pid, x.sizeKey, x.moved, r.ok ? "back" : r.reason);
  }
}

if (opt("--plan")) await plan(opt("--plan"));
else if (opt("--undo") && argv.includes("--execute")) await undo(opt("--undo"));
else if (opt("--execute") && opt("--rollback")) await execute(opt("--execute"), opt("--rollback"));
else console.log("usage: --plan out.json --pids p.json --part1 rb.json | --execute plan.json --rollback rb.json | --undo rb.json --execute");
process.exit(0);

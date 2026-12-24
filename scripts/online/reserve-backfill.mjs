#!/usr/bin/env node
// ─── Reserved for online: the one-time move of open orders' sent units (Junid, 5 Dec 2026) ───
// After functions/onlineReserve is live, units that were ALREADY sent (line `handed`) on open website orders still
// count on their shelf. This runs the same sync the functions run, once per such order, so they leave the shelf now —
// each by exact key, each through applyMovementAdmin (deterministic ids: a re-run moves nothing twice).
//
//   node scripts/online/reserve-backfill.mjs                       dry run: what would move, per place
//   node scripts/online/reserve-backfill.mjs --commit --out <dir>  writes the ROLLBACK FILE FIRST, then moves
//   node scripts/online/reserve-backfill.mjs --rollback <file> --commit   puts every unit in the file back
//
// Reads: the open orders by the indexed `status` (new / picking / ready / needs_attention), then each touched cell and
// reservation record by exact path. No whole-node read.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { adminRequire } from "../adminRequire.mjs";

const require = createRequire(import.meta.url);
const { planOrder } = require("../../functions/lib/online-reserve.cjs");
const { syncOrderReserve } = require("../../functions/onlineReserve/sync.cjs");
const { applyMovementAdmin } = require("../../functions/lib/admin-movement.cjs");

const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const HOLDING = ["new", "picking", "ready", "needs_attention"];
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const COMMIT = argv.includes("--commit");

const admin = adminRequire(import.meta.url)("firebase-admin");
admin.initializeApp({ databaseURL: DB_URL });
const db = admin.database();
const get = async (p) => (await db.ref(p).get()).val();
const increment = (n) => admin.database.ServerValue.increment(n);
const cellPath = (loc, pid, sk) => `stock/${loc}/${pid}/${sk}`;

async function rollback(file) {
  const plan = JSON.parse(readFileSync(file, "utf8"));
  let back = 0;
  for (const it of plan.items) {
    const rec = await get(`online_reserved/${it.orderId}/${it.line}`);
    if (!rec || rec.state !== "out" || rec.mvId !== it.movementId) { console.log(`  skip ${it.ref} line ${it.line}: ${rec ? rec.state : "no record"}`); continue; }
    console.log(`  ${COMMIT ? "back" : "would put back"}: ${it.ref} line ${it.line} ${it.pid} ${it.size} → ${it.loc}`);
    if (!COMMIT) continue;
    const nowIso = new Date().toISOString();
    const r = await applyMovementAdmin(db, { type: "online_reserve_return", from: null, to: it.loc, productId: it.pid, size: it.size, sizeKey: it.sizeKey, qty: it.qty,
      movementId: `online_reserve_rollback_${it.movementId}`, actor: "system:online-reserve", actorRole: "admin", reason: `backfill rolled back (${plan.at})`,
      link: { orderId: it.orderId }, ts: nowIso, onlineReserve: { orderId: it.orderId, line: it.line, kind: "return", gen: it.gen, why: "backfill rollback" } }, { nowIso });
    if (!r.ok) { console.log(`    REFUSED ${r.reason}`); continue; }
    await db.ref().update({
      [`online_reserved/${it.orderId}/${it.line}/state`]: "returned", [`online_reserved/${it.orderId}/${it.line}/endKind`]: "rollback",
      [`online_reserved/${it.orderId}/${it.line}/endedAt`]: Date.now(), [`online_orders/${it.orderId}/reserveOut/${it.line}`]: null,
      [`shopify_inventory_dirty/${it.pid}`]: increment(1),
    });
    const hold = `online_reservations/${it.pid}/${it.sizeKey}/${it.orderId}`;
    await db.ref(hold).transaction((h) => (h == null ? h : { ...h, out: Math.max(0, (Number(h.out) || 0) - it.qty) || null }));
    await syncOrderReserve(db, it.orderId, { on: false, increment }); // refresh the open index
    back++;
  }
  console.log(`${COMMIT ? "Put back" : "Would put back"} ${back} unit(s).`);
}

async function main() {
  if (opt("--rollback")) return rollback(opt("--rollback"));
  const ids = new Set();
  const orders = {};
  for (const st of HOLDING) {
    const snap = await db.ref("online_orders").orderByChild("status").equalTo(st).get();
    snap.forEach((c) => { const o = c.val(); if (o && Object.values(o.lines || {}).some((l) => l && l.source && l.source.status === "handed")) { ids.add(c.key); orders[c.key] = o; } });
  }
  const items = [];
  for (const id of ids) {
    const recs = (await get(`online_reserved/${id}`)) || {};
    const { actions } = planOrder({ order: { ...orders[id], id }, recs, on: true });
    for (const a of actions.filter((x) => x.kind === "reserve")) {
      const cell = await get(cellPath(a.loc, a.pid, a.sizeKey));
      items.push({ orderId: id, ref: a.ref, line: a.i, gen: a.gen, pid: a.pid, title: a.title, size: a.size, sizeKey: a.sizeKey, loc: a.loc, qty: a.qty,
        movementId: a.movementId, cellPath: cellPath(a.loc, a.pid, a.sizeKey), cellBefore: cell ? cell.qty ?? null : null, cellVBefore: cell ? cell.v ?? null : null });
    }
  }
  const perLoc = {};
  for (const it of items) { const p = (perLoc[it.loc] ||= { lines: 0, units: 0 }); p.lines++; p.units += it.qty; }
  console.log(`Open orders with sent units: ${ids.size}; units to reserve: ${items.reduce((n, x) => n + x.qty, 0)}`);
  for (const [loc, p] of Object.entries(perLoc).sort()) console.log(`  ${loc}: ${p.units} unit(s) on ${p.lines} line(s)`);
  if (!COMMIT) { for (const it of items) console.log(`  ${it.ref} l${it.line} ${it.title} ${it.size} @ ${it.loc} (cell ${it.cellBefore})`); return; }

  // THE ROLLBACK FILE FIRST: every cell this run will change, its value before, and the one command that undoes it.
  const dir = opt("--out") || join(process.env.HOME, "brain", "reports");
  mkdirSync(dir, { recursive: true });
  const at = new Date().toISOString();
  const file = join(dir, `S22-reserve-backfill-rollback-${at.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ at, undo: `node scripts/online/reserve-backfill.mjs --rollback ${file} --commit`, items }, null, 2));
  console.log(`Rollback file: ${file}`);

  const results = [];
  for (const id of ids) {
    const r = await syncOrderReserve(db, id, { on: true, increment, log: (m) => console.log(m) });
    results.push({ id, r });
  }
  const after = {};
  for (const it of items) {
    const rec = await get(`online_reserved/${it.orderId}/${it.line}`);
    const cell = await get(it.cellPath);
    it.state = rec ? rec.state : null;
    it.cellAfter = cell ? cell.qty ?? null : null;
    const p = (after[it.loc] ||= { reserved: 0, short: 0 });
    if (it.state === "out") p.reserved += it.qty; else if (it.state === "short") p.short += it.qty;
  }
  writeFileSync(file.replace(/\.json$/, "-result.json"), JSON.stringify({ at, items, results }, null, 2));
  for (const [loc, p] of Object.entries(after).sort()) console.log(`  ${loc}: reserved ${p.reserved}, short (count already 0) ${p.short}`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

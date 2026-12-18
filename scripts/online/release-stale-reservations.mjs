#!/usr/bin/env node
// ─── One-off: release named stale website holds (S115-RESERVED, 18 Dec 2026) ───
// NOT run by the session that wrote it. For holds that went stale before functions:onlineReservationRelease existed.
//
//   node scripts/online/release-stale-reservations.mjs online_reservations/p1796971873701/4/19102202101909 [more rows...]
//        dry run (default): says what it would remove and why not
//   node scripts/online/release-stale-reservations.mjs <rows...> --apply --log rollback.json
//        reads each exact row, checks the order status is cancelled / closed / fulfilled_elsewhere and the row has no
//        `out`, writes the rollback file with the exact rows BEFORE deleting anything, then deletes (and bumps the
//        website dirty counters)
//   node scripts/online/release-stale-reservations.mjs --undo rollback.json [--apply]
//        puts the rows in the file back (dry run unless --apply)
//
// Exact row paths only: online_reservations/{pid}/{sizeKey}/{orderId}. No whole-node read.

import { readFileSync, writeFileSync } from "node:fs";
import { adminRequire } from "../adminRequire.mjs";

const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const TERMINAL = ["cancelled", "closed", "fulfilled_elsewhere"];
const DIRTY_PATHS = ["shopify_inventory_dirty", "shopify_inventory_dirty_concrete"];
const ROW_RE = /^online_reservations\/([A-Za-z0-9_-]{1,200})\/([A-Za-z0-9_-]{1,200})\/([A-Za-z0-9_-]{1,120})$/;

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const APPLY = argv.includes("--apply");
const LOG = opt("--log");
const UNDO = opt("--undo");
const rows = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--log" && argv[i - 1] !== "--undo");

const admin = adminRequire(import.meta.url)("firebase-admin");
admin.initializeApp({ databaseURL: DB_URL });
const db = admin.database();
const get = async (p) => (await db.ref(p).get()).val();
const bump = async (pids) => {
  const up = {};
  for (const pid of pids) for (const p of DIRTY_PATHS) up[`${p}/${pid}`] = admin.database.ServerValue.increment(1);
  if (Object.keys(up).length) await db.ref().update(up);
};

async function undo(file) {
  const log = JSON.parse(readFileSync(file, "utf8"));
  const pids = new Set();
  for (const it of log.items) {
    const m = ROW_RE.exec(it.path);
    if (!m) { console.log(`SKIP ${it.path}: not an exact row path`); continue; }
    const now = await get(it.path);
    if (now) { console.log(`SKIP ${it.path}: a row is already there`); continue; }
    console.log(`${APPLY ? "RESTORE" : "would restore"} ${it.path}`);
    if (APPLY) { await db.ref(it.path).set(it.row); pids.add(m[1]); }
  }
  if (APPLY) await bump(pids);
  if (!APPLY) console.log("dry run: add --apply to restore");
}

async function release() {
  if (!rows.length) { console.error("give at least one row path"); process.exit(2); }
  if (APPLY && !LOG) { console.error("--apply needs --log <rollback file>"); process.exit(2); }
  const todo = [];
  for (const path of rows) {
    const m = ROW_RE.exec(path);
    if (!m) { console.log(`SKIP ${path}: not online_reservations/{pid}/{sizeKey}/{orderId}`); continue; }
    const [, pid, , orderId] = m;
    const row = await get(path);
    if (!row) { console.log(`SKIP ${path}: no such row`); continue; }
    const status = await get(`online_orders/${orderId}/status`);
    if (!TERMINAL.includes(status)) { console.log(`SKIP ${path}: order status is ${JSON.stringify(status)}, not ${TERMINAL.join("/")}`); continue; }
    if (Number(row.out) > 0) { console.log(`SKIP ${path}: row has out=${row.out} (the sweep returns those)`); continue; }
    console.log(`${APPLY ? "REMOVE" : "would remove"} ${path}  status=${status} ${JSON.stringify(row)}`);
    todo.push({ path, pid, orderId, status, row });
  }
  if (!APPLY) { console.log(`dry run: ${todo.length} row(s) would be removed; add --apply --log <file> to do it`); return; }
  // The rollback file goes down FIRST.
  writeFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), items: todo.map(({ path, row, status }) => ({ path, row, status })) }, null, 2));
  console.log(`rollback written: ${LOG}`);
  const pids = new Set();
  for (const t of todo) {
    // Re-check just before deleting: still terminal, still no out.
    const st = await get(`online_orders/${t.orderId}/status`);
    const cur = await get(t.path);
    if (!TERMINAL.includes(st) || !cur || Number(cur.out) > 0) { console.log(`SKIP ${t.path}: changed since the read`); continue; }
    await db.ref(t.path).remove();
    pids.add(t.pid);
  }
  await bump(pids);
  console.log(`removed ${pids.size ? todo.length : 0} row(s)`);
}

(UNDO ? undo(UNDO) : release()).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

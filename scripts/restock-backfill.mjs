#!/usr/bin/env node
// ─── BACKFILL: RECEIVES AT CENTRAL ALREADY MADE IN THE WINDOW (Junid, 5 Dec 2026) ─
//
// Dry run by default; writes only with --apply.
//   node scripts/restock-backfill.mjs                       what it would do
//   node scripts/restock-backfill.mjs --apply --rollback-dir=DIR
//   node scripts/restock-backfill.mjs --rollback=FILE       puts back what --apply changed
//
// What it does: the receives at Central (stock_movements, type received, to
// central) inside the window (settings/restockWindowDays, default 40) are run,
// oldest first, through the SAME code the live trigger uses
// (functions/newArrivals/receive.js handleMovement): the receive record
// (settings/restockLast + settings/restocks) and the product's place in the New
// Arrivals queue. Run once, after the trigger is live; running it again changes
// nothing (each movement is counted once by its id).
//
// READS: stock_movements by its ts index from the window's start, in pages
// (bounded); then exact keys only. Never a whole node.
// IT ONLY LISTS: no refill request, policy, target, seat or stock cell; no photo;
// nothing posted.
//
// ROLLBACK: before any write, every path it may change is saved to a JSON file
// (the queue item, its index entries, the receive record). --rollback=FILE writes
// those values back and removes the index entries the backfill added.
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { adminRequire } from "./adminRequire.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const admin = adminRequire(import.meta.url)("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const fnRequire = createRequire(new URL("../functions/package.json", import.meta.url));
const restock = fnRequire("./newArrivals/restock.cjs");
const core = fnRequire("./newArrivals/core.cjs");
const { _internals: rcv } = fnRequire("./newArrivals/receive.js");
const val = async (p) => (await db.ref(p).once("value")).val();

if (args.rollback) {
  const rb = JSON.parse(fs.readFileSync(args.rollback, "utf8"));
  const up = {};
  for (const [p, v] of Object.entries(rb.paths)) up[p] = v;
  // Index entries the backfill wrote that were not there before.
  const after = await Promise.all(Object.keys(rb.lastBefore).map(async (pid) => [pid, await val(`${restock.LAST}/${pid}`)]));
  for (const [pid, rec] of after) if (rec && rec.key && !(rb.lastBefore[pid] && rb.lastBefore[pid].key === rec.key)) up[`${restock.INDEX}/${rec.key}`] = null;
  for (const [pid, rec] of Object.entries(rb.lastBefore)) if (rec && rec.key) up[`${restock.INDEX}/${rec.key}`] = rec;
  console.log(`rollback: ${Object.keys(up).length} paths`);
  if (args.apply) { await db.ref().update(up); console.log("rolled back"); } else console.log("dry run — add --apply to write");
  process.exit(0);
}

const nowMs = Date.now();
const days = await restock.readWindowDays(db, nowMs);
const startIso = new Date(restock.windowStartMs(nowMs, days)).toISOString();
console.log(`window: ${days} days (from ${startIso})`);

// The receives, by the ts index, in pages of 5000.
const moves = [];
let cursor = null;
for (let page = 0; page < 200; page++) {
  let q = db.ref("stock_movements").orderByChild("ts");
  q = cursor ? q.startAt(cursor.ts, cursor.key) : q.startAt(startIso);
  const snap = await q.limitToFirst(5000).once("value");
  const rows = [];
  snap.forEach((c) => { rows.push([c.key, c.val()]); });
  const fresh = cursor ? rows.filter(([k]) => k !== cursor.key) : rows;
  for (const [k, m] of fresh) if (restock.receiveOf(m)) moves.push([k, m]);
  if (rows.length < 5000) break;
  const [lk, lm] = rows[rows.length - 1];
  cursor = { ts: lm.ts, key: lk };
}
moves.sort((a, b) => restock.receiveOf(a[1]).at - restock.receiveOf(b[1]).at || (a[0] < b[0] ? -1 : 1));
const pids = [...new Set(moves.map(([, m]) => m.productId))];
console.log(`receives at Central in the window: ${moves.length} movements, ${pids.length} products`);

// What each product's last receive would be, and what the queue would do (pure, from current state).
const plan = { create: 0, reopen: 0, none: 0, restocks: 0 };
const lastOf = new Map();
for (const [k, m] of moves) {
  const r = restock.receiveOf(m);
  const next = restock.mergeReceive(lastOf.get(r.pid) || null, k, r);
  if (next) lastOf.set(r.pid, next);
}
const items = new Map();
const bfPosted = new Map();
for (let i = 0; i < pids.length; i += 50) {
  await Promise.all(pids.slice(i, i + 50).map(async (pid) => {
    items.set(pid, await val(`${core.ITEMS}/${pid}`));
    bfPosted.set(pid, Number(await val(`bf_campaign_2026/posted/${pid}/at`)) > 0);
  }));
}
const reopen = [];
for (const pid of pids) {
  const rec = lastOf.get(pid);
  if (rec.restock) plan.restocks += 1;
  const p = rcv.reopenPlan(items.get(pid), Number(rec.firstAt), { restock: rec.restock === true, bfPosted: bfPosted.get(pid) });
  plan[p.action] += 1;
  if (p.action === "reopen") reopen.push(`${pid} ${items.get(pid).status} → ${p.to}`);
}
console.log(`plan: ${plan.restocks} received again (restocks); queue: ${plan.create} new items, ${plan.reopen} back to New, ${plan.none} unchanged`);
for (const r of reopen.slice(0, 40)) console.log(`  reopen ${r}`);
if (args.why) { const t = {}; for (const pid of pids) { const rec = lastOf.get(pid); const it = items.get(pid); const k = `${rec.restock ? "restock" : "first"}:${it ? it.status : "none"}:${rcv.reopenPlan(it, Number(rec.firstAt), { restock: rec.restock === true, bfPosted: bfPosted.get(pid) }).why || ""}`; t[k] = (t[k] || 0) + 1; } console.log(t); }

if (!args.apply) { console.log("dry run — add --apply --rollback-dir=DIR to write"); process.exit(0); }

// ROLLBACK FILE FIRST.
const dir = args["rollback-dir"];
if (!dir || dir === true) { console.error("--rollback-dir=DIR is required with --apply"); process.exit(2); }
const rb = { at: nowMs, days, paths: {}, lastBefore: {} };
for (const pid of pids) {
  const item = items.get(pid);
  rb.paths[`${core.ITEMS}/${pid}`] = item;
  for (const s of core.STATUSES) rb.paths[`${core.BY_STATUS}/${s}/${pid}`] = item && item.status === s ? (Number(item.enqueuedAt) || 0) : null;
  const last = await val(`${restock.LAST}/${pid}`);
  rb.lastBefore[pid] = last;
  rb.paths[`${restock.LAST}/${pid}`] = last;
}
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `S23-restock-backfill-rollback-${new Date(nowMs).toISOString().replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(file, JSON.stringify(rb));
console.log(`rollback file: ${file}`);

const out = { create: 0, reopen: 0, none: 0, recorded: 0 };
for (const [k, m] of moves) {
  const r = await rcv.handleMovement(db, k, m, nowMs);
  if (r.rec) out.recorded += 1;
  if (r.queued) out[r.queued.action] += 1;
}
console.log(`applied: ${out.recorded} movements recorded; queue: ${out.create} created, ${out.reopen} back to New`);
process.exit(0);

#!/usr/bin/env node
// ─── PINE DESIGNER MOVE — dry run, then raise (Junid, 5 Dec 2026) ────────────
// Old designer shoes not selling at Hub 1 / Hub 2 → Hub 3. The rule is in
// functions/lib/pine-designer.cjs. Junid asked for these requests to be raised
// (his 5 Dec 21:33 instruction lifts the request-creation rule for this one
// Hub 1 / Hub 2 → Hub 3 designer move only).
//
//   node scripts/pine-designer-raise.mjs            dry run: prints the list, writes nothing
//   node scripts/pine-designer-raise.mjs --json f   dry run, list also saved to file f
//   node scripts/pine-designer-raise.mjs --live     raises the rows (one per size) and the Concrete-tab mirror
//
// ROLLBACK: set /config/refillEngine/pineDesigner/mode = "off". The next
// hourly scan withdraws every open row (cancelReason pine_withdrawn) and
// empties the Concrete tab. A row already sent is never withdrawn.
//
// READS: the four stock location nodes the move compares (hub1, hub2, hub3,
// central), each product keyed, the movement ledger by its ts index one day at
// a time, /refill_requests once (the same node the hourly scan reads — the
// only way to see every open and recent request for a product), and the
// website reservations keyed per candidate product.

import { adminRequire } from "./adminRequire.mjs";
import { createRequire } from "module";

const require = adminRequire(import.meta.url);
const local = createRequire(import.meta.url);
const admin = require("firebase-admin");
const fs = require("fs");
const pd = local("../functions/lib/pine-designer.cjs");

const args = process.argv.slice(2);
const LIVE = args.includes("--live");
const jsonOut = args.includes("--json") ? args[args.indexOf("--json") + 1] : null;
const LEDGER_DAYS = 200;

admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();

const nowMs = Date.now();
const config = (await val("config/refillEngine")) || {};
if (LIVE && pd.pineDesignerConfig(config).mode === "off") { console.error("pineDesigner mode is off (rolled back): not raising."); process.exit(2); }

const stock = {};
for (const loc of ["hub1", "hub2", "hub3", "central"]) stock[loc] = (await val(`stock/${loc}`)) || {};
const pids = [...new Set([...Object.keys(stock.hub1), ...Object.keys(stock.hub2)])];
const products = {};
await Promise.all(pids.map(async (p) => { products[p] = await val(`products/${p}`); }));
const designer = new Set(pids.filter((p) => pd.isDesignerShoe(products[p])));

const movements = [];
let ledgerStartMs = 0;
for (let d = LEDGER_DAYS; d > 0; d--) {
  const a = new Date(nowMs - d * 864e5).toISOString(), b = new Date(nowMs - (d - 1) * 864e5).toISOString();
  const s = (await db.ref("stock_movements").orderByChild("ts").startAt(a).endAt(b).once("value")).val() || {};
  for (const [id, m] of Object.entries(s)) {
    if (!m) continue;
    const ms = Date.parse(m.ts);
    if (Number.isFinite(ms) && (!ledgerStartMs || ms < ledgerStartMs)) ledgerStartMs = ms;
    if (designer.has(m.productId)) movements.push({ id, ...m });
  }
}
const allRequests = (await val("refill_requests")) || {};
const refillRequests = Object.fromEntries(Object.entries(allRequests).filter(([, r]) => r && designer.has(r.productId)));
const reservations = {};
await Promise.all([...designer].map(async (p) => { const v = await val(`online_reservations/${p}`); if (v) reservations[p] = v; }));

const { config: sel, picks, skipped } = pd.selectPineDesigner({ nowMs, config, products, stock, movements, ledgerStartMs, refillRequests, reservations });

const day = (iso) => (iso ? iso.slice(0, 10) : "none");
const ago = (iso) => (iso ? `${Math.floor((nowMs - Date.parse(iso)) / 864e5)}d` : "-");
console.log(`PINE DESIGNER MOVE — ${LIVE ? "LIVE" : "DRY RUN"} ${new Date(nowMs).toISOString()}`);
console.log(`criteria: first in >= ${sel.ageDays}d, nothing in for ${sel.quietInDays}d, no Marathon-side sale for ${sel.noSaleDays}d, no Central ask at the hub for ${sel.centralAskDays}d, split above ${sel.splitAbove}`);
console.log(`ledger from ${new Date(ledgerStartMs).toISOString().slice(0, 10)}; designer products at the hubs: ${designer.size}`);
console.log(`skipped: ${Object.entries(skipped).map(([k, v]) => `${k} ${v.length}`).join(", ")}`);
console.log(`picks: ${picks.length} designs, ${picks.reduce((t, p) => t + p.send, 0)} pairs (Hub 1 ${picks.filter((p) => p.hub === "hub1").length}, Hub 2 ${picks.filter((p) => p.hub === "hub2").length})\n`);
picks.forEach((p, i) => {
  const h3 = Object.entries(p.hub3Holds).map(([k, q]) => `${k}x${q}`).join(" ") || "none";
  console.log(`${String(i + 1).padStart(2)}. ${p.name} [${p.brand || "-"}] ${p.hub.toUpperCase()} holds ${p.hubUnits}, sends ${p.send}: ${p.sizes.map((s) => `${s.size || "one size"}x${s.send}`).join(" ")}`
    + ` | first in ${p.firstInBeforeLedger ? `before ${day(new Date(ledgerStartMs).toISOString())}` : `${day(p.firstInAt)} (${ago(p.firstInAt)})`}, last sale ${p.lastSaleAt ? `${day(p.lastSaleAt)} (${ago(p.lastSaleAt)})` : "none since ledger start"} | Hub 3 holds ${h3}`);
});
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ at: new Date(nowMs).toISOString(), ledgerStartMs, criteria: sel, picks, skipped }, null, 1));

if (LIVE) {
  const createdAt = new Date(nowMs).toISOString();
  const batch = createdAt.slice(0, 16).replace(/:/g, "-");
  const upd = {};
  let n = 0;
  for (const pick of picks) for (const size of pick.sizes) {
    const key = db.ref("refill_requests").push().key;
    const row = pd.pineRequestRecord({ pick, size, batch, createdAt });
    upd[`refill_requests/${key}`] = row;
    upd[`${pd.OPEN_PATH}/${key}`] = pd.openMirrorEntry(row);
    n++;
  }
  // The batch is registered FIRST: refillRequestSourceGuard accepts a Pine row
  // only when its batch is on this server-only node (lib/request-source.cjs).
  // Each row id is registered too — the guard checks the row's own id, so a
  // batch name read off the node cannot be replayed into a forged row. Merged
  // (update), so a re-run in the same minute never drops earlier ids.
  const ids = Object.fromEntries(Object.keys(upd).filter((k) => k.startsWith("refill_requests/")).map((k) => [k.slice("refill_requests/".length), true]));
  await db.ref(`${pd.RUNS_PATH}/${batch}`).update({ at: createdAt, criteria: sel, designs: picks.length, rows: n, pairs: picks.reduce((t, p) => t + p.send, 0) });
  await db.ref(`${pd.RUNS_PATH}/${batch}/ids`).update(ids);
  // Mirror entries left by rows no longer open (an earlier batch the guard
  // refused, rows answered) leave the tab now rather than at the next scan.
  const mirrorNow = (await val(pd.OPEN_PATH)) || {};
  for (const id of Object.keys(mirrorNow)) if (!upd[`${pd.OPEN_PATH}/${id}`] && (await val(`refill_requests/${id}/status`)) !== "open") upd[`${pd.OPEN_PATH}/${id}`] = null;
  await db.ref().update(upd);
  console.log(`\nRAISED ${n} rows (${picks.length} designs) — batch ${batch}`);
}
process.exit(0);

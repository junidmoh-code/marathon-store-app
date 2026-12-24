// ─── S32 display on arrival: open-request index backfill + backlog COUNT ─────
//   node scripts/display/display-on-arrival-backlog.mjs              # read-only: count + top 20
//   node scripts/display/display-on-arrival-backlog.mjs --backfill   # also writes /display_requests_open
// The backlog = what the arrival rule WOULD raise right now if every sneaker
// already sitting at a hub had just arrived: per hub, per footwear product with
// units there, per served shop — no open display row and no open request.
// It NEVER raises anything (Junid: list the count, don't replay).
// Orders are read per destShop (indexed), never /orders whole.
import { db } from "../specials/_db.mjs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const S = require("../../functions/displayOnArrival/shared.generated.cjs");
const { normalizeNetwork, storesServedBy, wallAllows, listLocations } = require("../../functions/lib/network-registry.cjs");

const backfill = process.argv.includes("--backfill");
const reg = normalizeNetwork((await db.ref("network").get()).val());
const HUBS = S.gatedSneakerHubs(reg); // the hubs the trigger acts on

// 1. open display requests, from every location's orders (destShop index)
const open = {}; // store → pid → [orderId]
const locIds = listLocations(reg).map((l) => l.id || l);
for (const loc of locIds) {
  const v = (await db.ref("orders").orderByChild("destShop").equalTo(loc).get()).val() || {};
  for (const [id, o] of Object.entries(v)) {
    if (!S.isOpenDisplayRequest(o)) continue;
    const st = S.requestStoreFor(o);
    if (!st || !o.productId) continue;
    ((open[st] ||= {})[o.productId] ||= []).push(id);
  }
}
const openCount = Object.values(open).reduce((n, m) => n + Object.values(m).reduce((k, a) => k + a.length, 0), 0);
console.log(`open display requests now: ${openCount}`);
if (backfill) {
  const u = {};
  for (const [st, m] of Object.entries(open)) for (const [pid, ids] of Object.entries(m)) for (const id of ids) u[`display_requests_open/${st}/${pid}/${id}`] = true;
  if (Object.keys(u).length) await db.ref().update(u);
  console.log(`backfilled ${Object.keys(u).length} index keys`);
}

// 2. what the rule would raise
const rowsBy = {};
const products = {};
const would = [];
for (const hub of HUBS) {
  const cells = (await db.ref(`stock/${hub}`).get()).val() || {};
  for (const [pid, sizes] of Object.entries(cells)) {
    const units = Object.values(sizes || {}).reduce((n, c) => n + Math.max(0, Number(c && typeof c === "object" ? c.qty : c) || 0), 0);
    if (units <= 0) continue;
    products[pid] ??= (await db.ref(`products/${pid}`).get()).val();
    const p = products[pid];
    if (!p || !S.productIsFootwear(p) || p.deactivated) continue;
    for (const store of storesServedBy(reg, hub)) {
      if (!wallAllows(reg, store, hub)) continue;
      rowsBy[store] ??= (await db.ref(`${S.DISPLAY_ROWS_ROOT}/${store}`).get()).val() || {};
      if (Object.values(rowsBy[store][pid] || {}).some((r) => S.rowIsOpen(r))) continue;
      if ((open[store] || {})[pid]) continue;
      if (would.some((w) => w.store === store && w.pid === pid)) continue; // two hubs, one wall: one request
      would.push({ hub, store, pid, name: p.name || pid, units });
    }
  }
}
would.sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
const byStore = {}; for (const w of would) byStore[w.store] = (byStore[w.store] || 0) + 1;
console.log(`\nwould raise if replayed: ${would.length}`, byStore);
console.log("top 20 (most units at the hub):");
for (const w of would.slice(0, 20)) console.log(`  ${w.store.padEnd(14)} ← ${w.hub}  ${w.name} (${w.units} at hub)`);
process.exit(0);

// ─── S87: ask for the displays Hub 3's new stock never got (Junid, 16 Dec 2026) ──
//   node scripts/display/s87-hub3-catchup.mjs                         # dry run: list only
//   node scripts/display/s87-hub3-catchup.mjs --apply                 # raise them
//   node scripts/display/s87-hub3-catchup.mjs --rollback <raised.json>
//   options: --hub hub3   --since 2026-12-09
// Deploy the fixed functions FIRST, or tomorrow's order numbers wipe these too.
// Looks only at stock that ARRIVED at the hub since the date (movements read by
// their ts index, never whole), and raises through the arrival rule's own code:
// one request per shoe for the division, none where a display stands at either
// shop or a request is open. Skips a shoe with nothing left at the hub, one whose
// display was sent after it arrived, and one whose request was answered by the hub.
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { db } from "../specials/_db.mjs";
const require = createRequire(import.meta.url);
const D = require("../../functions/displayOnArrival/displayOnArrival.js");
const S = require("../../functions/displayOnArrival/shared.generated.cjs");
const { loadNetwork } = require("../../functions/lib/network-load.cjs");
const { sectionOf } = require("../../functions/lib/network-registry.cjs");

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const val = async (p) => (await db.ref(p).once("value")).val();

const undo = arg("--rollback", null);
if (undo) {
  for (const r of JSON.parse(fs.readFileSync(undo, "utf8"))) {
    if (!r.orderId) {
      const log = await val(r.logKey);
      if (!log) { console.log(`${r.name}: never raised`); continue; }
      r.orderId = log.orderId; r.createdAt = log.at;
    }
    const t = await db.ref(`orders/${r.orderId}`).transaction((cur) => (cur === null ? null
      : cur.productId === r.pid && cur.createdAt === r.createdAt && S.isOpenDisplayRequest(cur) ? { ...cur, cancelled: true } : undefined));
    console.log(`#${r.orderId} ${r.name}: ${t.committed && t.snapshot.val() ? "cancelled" : "left alone (sent, or the number is another order now)"}`);
  }
  process.exit(0);
}

const apply = process.argv.includes("--apply");
const hub = arg("--hub", "hub3");
const since = new Date(`${arg("--since", "2026-12-09")}T00:00:00+02:00`).toISOString();
const reg = await loadNetwork(db);
if (!S.gatedSneakerHubs(reg).includes(hub)) { console.error(`${hub} is not a hub the arrival rule acts on. THAT is why nothing is asked: check its Solve and Auto-refill switches.`); process.exit(1); }
const division = sectionOf(reg, hub);
const dkey = D.divisionKey(division);

// Newest arrival per shoe, one day of movements at a time.
const last = new Map();
for (let t = Date.parse(since); t < Date.now(); t += 86400000) {
  const page = (await db.ref("stock_movements").orderByChild("ts").startAt(new Date(t).toISOString()).endAt(new Date(t + 86400000 - 1).toISOString()).once("value")).val() || {};
  for (const [id, m] of Object.entries(page)) {
    if (D.arrivalHub(m, reg) !== hub) continue;
    const had = last.get(m.productId);
    if (!had || String(m.ts) > String(had.m.ts)) last.set(m.productId, { id, m, ids: [...(had?.ids || []), id] });
    else had.ids.push(id);
  }
}

const skipped = {};
const raised = [];
// The rollback list is on disk BEFORE each write and completed after it, so a run
// that dies part-way can still be undone. An entry left without an order number
// (the answer was lost) is found again through its server-side log.
const journal = apply ? path.join(os.homedir(), "marathon-rollbacks", `S87-HUB3DISPLAY-${Date.now()}`, "raised.json") : null;
const save = () => fs.writeFileSync(journal, JSON.stringify(raised, null, 1));
if (apply) { fs.mkdirSync(path.dirname(journal), { recursive: true }); save(); console.log(`rollback: node scripts/display/s87-hub3-catchup.mjs --rollback ${journal}`); }
const skip = (why, name) => { (skipped[why] ||= []).push(name); };
for (const [pid, a] of last) {
  const product = await val(`products/${pid}`);
  const name = product?.name || pid;
  if (!product || !S.productIsFootwear(product)) { skip("not sneakers", name); continue; }
  if (product.deactivated) { skip("deactivated", name); continue; }
  const cells = (await val(`stock/${hub}/${pid}`)) || {};
  const units = Object.values(cells).reduce((n, c) => n + Math.max(0, Number(c && typeof c === "object" ? c.qty : c) || 0), 0);
  if (units <= 0) { skip("nothing left at the hub", name); continue; }
  const sent = await val(`settings/displaySent/${dkey}/${pid}`);
  if (sent?.at && Date.parse(sent.at) >= Date.parse(a.m.ts)) { skip("display already sent", name); continue; }
  // What became of the request each arrival raised?
  let answered = false, wiped = false, asked = false;
  for (const id of a.ids) {
    const log = await val(`${D.AUTO_LOG_ROOT}/${id}_${dkey}`);
    if (!log) continue;
    asked = true;
    const o = await val(`orders/${log.orderId}`);
    if (o && o.createdAt === log.at && o.productId === pid) { if (!S.isOpenDisplayRequest(o)) answered = true; } else wiped = true;
  }
  if (answered) { skip("request answered by the hub", name); continue; }
  const why = wiped ? "request wiped by a reused order number" : asked ? "asked" : "never asked";
  let standing = null;
  for (const shop of D.divisionShops(reg, division)) {
    if (Object.values((await val(`${S.DISPLAY_ROWS_ROOT}/${shop}/${pid}`)) || {}).some((r) => S.rowIsOpen(r))) standing = shop;
  }
  if (standing) { skip(`display registered at ${standing}`, name); continue; }
  let open = false;
  for (const key of [dkey, ...D.divisionShops(reg, division)]) if ((await D.requestOpen(db, key, pid, Date.now())).open) open = true;
  if (open) { skip("request already open", name); continue; }
  if (!apply) { raised.push({ pid, name, units, why, type: a.m.type, from: a.m.from || null, reason: a.m.reason || null }); continue; }
  const logKey = `${D.AUTO_LOG_ROOT}/s87_${a.id}_${dkey}`;
  const entry = { pid, name, units, why, type: a.m.type, reason: a.m.reason || null, logKey };
  raised.push(entry); save();
  const r = await D.raiseForDivision(db, { reg, hub, division, pid, product, movementId: a.id, nowMs: Date.now(),
    logKey, log: { movementId: a.id, catchup: "S87" } });
  if (r.raised) { const log = await val(logKey); entry.orderId = r.orderId; entry.createdAt = log.at; } else { raised.pop(); skip(r.skip, name); }
  save();
}

console.log(`${last.size} products arrived at ${hub} since ${since}`);
console.log(`${apply ? "raised" : "would raise"}: ${raised.length}`);
for (const r of raised) console.log(`  ${r.orderId ? `#${r.orderId} ` : ""}${r.name} (${r.units} at hub; ${r.why}; ${r.type}${r.reason ? `, ${r.reason}` : ""})`);
for (const [why, names] of Object.entries(skipped)) console.log(`skipped, ${why}: ${names.length}`);
process.exit(0);

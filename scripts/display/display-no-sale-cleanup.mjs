// ─── S34 cleanup: display requests raised by a partner SEND with no sale ─────
//   node scripts/display/display-no-sale-cleanup.mjs           # read-only: count + top 20
//   node scripts/display/display-no-sale-cleanup.mjs --apply   # close the unsent ones as "no sale"
// (Junid, 9 Dec 2026.) Before S34, marking a customer's display-partner order
// READY scheduled a replacement display request whether or not the shoe sold.
// This lists those raised in the last 14 days where the order was never rung
// at the till (no sale), and closes the ones still UNSENT (displayRefillStatus
// null) as "noSale". Already-sent ones are never touched. No stock moves.
// Orders are read per destShop (indexed), never /orders whole.
import { db } from "../specials/_db.mjs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const S = require("../../functions/displayOnArrival/shared.generated.cjs");
const { normalizeNetwork, listLocations } = require("../../functions/lib/network-registry.cjs");

const apply = process.argv.includes("--apply");
const NOW = Date.now();
const SINCE = NOW - 14 * 24 * 3600 * 1000;
const reg = normalizeNetwork((await db.ref("network").get()).val());

const isPartner = (o) => o && o.requestDisplayPartner === true && o.displayPairRequest !== true && o.wallWalk !== true
  && (o.displayDivision === null || o.displayDivision === undefined) && o.status !== S.WALL_WALK_STATUS;
const sold = (o) => o.status === "collected" || o.collectedAt != null || !!o.collectedSaleId;

const found = [];
for (const loc of listLocations(reg).map((l) => l.id || l)) {
  const v = (await db.ref("orders").orderByChild("destShop").equalTo(loc).get()).val() || {};
  for (const [id, o] of Object.entries(v)) {
    if (!isPartner(o)) continue;
    const at = Date.parse(o.displayRefillScheduledAt || "");
    if (!Number.isFinite(at) || at < SINCE) continue;
    if (sold(o)) continue;                       // a matching sale happened
    found.push({ id, o, at, unsent: !o.displayRefillStatus });
  }
}
found.sort((a, b) => b.at - a.at);
const unsent = found.filter((f) => f.unsent);
console.log(`raised after a partner send with NO sale (14 days): ${found.length}  (unsent: ${unsent.length}, already sent/resolved: ${found.length - unsent.length})`);
for (const f of unsent.slice(0, 20)) {
  console.log(`  #${f.id}  ${f.o.destShop}  ${f.o.productName || f.o.productId}  size ${f.o.sentSize ?? f.o.size ?? "?"}  order ${f.o.status}  raised ${f.o.displayRefillScheduledAt}  hub ${f.o.displayRefillHub}`);
}

if (apply) {
  let closed = 0;
  const nowIso = new Date().toISOString();
  for (const f of unsent) {
    const tx = await db.ref(`orders/${f.id}`).transaction((cur) => {
      if (cur === null) return null;   // Admin SDK null guess — undefined here would abort
      if (cur.createdAt !== f.o.createdAt || cur.displayRefillStatus || !cur.displayRefillScheduledAt || sold(cur)) return undefined;
      return { ...cur, displayRefillStatus: "noSale", displayRefillNoSaleAt: nowIso, displayRefillClosedBy: "system:s34-no-sale-cleanup" };
    });
    if (tx.committed) closed++;
  }
  console.log(`closed as "no sale": ${closed}`);
}
process.exit(0);

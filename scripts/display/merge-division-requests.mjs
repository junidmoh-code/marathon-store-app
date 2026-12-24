// ─── Junid, 9 Dec 2026: new-stock display requests are ONE per DIVISION ──────
// The first cut raised one per SHOP (PE + Trophy, Concrete + Pine) — two pairs
// per side for one shoe. This merges what is still open:
//   per product + division: keep the OLDEST open new-stock request, strip its
//   shop (destShop null, displayDivision set, "Display refill"), and close the
//   rest as "merged-division" (cancelled — they never reach the completed list).
//   A lone open request is converted the same way, so none names a shop.
// Only orders the arrival trigger raised (found via /display_requests_auto),
// still open, and still naming a shop. The after-sale and wall-walk requests
// are never touched.
//   node scripts/display/merge-division-requests.mjs           # dry run
//   node scripts/display/merge-division-requests.mjs --apply   # writes the before-state to
//                                                              # /display_requests_cleanup/{runId} FIRST
import { db } from "../specials/_db.mjs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const S = require("../../functions/displayOnArrival/shared.generated.cjs");
const { DIVISION_REQUEST_LABEL } = require("../../functions/displayOnArrival/displayOnArrival.js");
const { normalizeNetwork, sectionOf } = require("../../functions/lib/network-registry.cjs");

const apply = process.argv.includes("--apply");
const reg = normalizeNetwork((await db.ref("network").get()).val());
const log = (await db.ref("display_requests_auto").get()).val() || {};
const ids = [...new Set(Object.values(log).map((v) => v && v.orderId).filter(Boolean))];

const groups = {};
const before = {};
for (const id of ids) {
  const o = (await db.ref(`orders/${id}`).get()).val();
  if (!o || !o.autoRaisedFromMovement || !o.destShop || !S.isOpenDisplayRequest(o)) continue;
  const division = sectionOf(reg, o.destShop);
  if (division === null || division === undefined) continue;
  before[id] = o;
  (groups[`${o.productId}::${division}`] ||= []).push({ id, o, division });
}

const nowIso = new Date().toISOString();
const updates = {};
let kept = 0, closed = 0;
const perDivision = {};
for (const list of Object.values(groups)) {
  list.sort((a, b) => String(a.o.createdAt).localeCompare(String(b.o.createdAt)) || a.id.localeCompare(b.id));
  const [keep, ...rest] = list;
  updates[`orders/${keep.id}/destShop`] = null;
  updates[`orders/${keep.id}/placedStore`] = null;
  updates[`orders/${keep.id}/displayDivision`] = keep.division;
  updates[`orders/${keep.id}/customerName`] = DIVISION_REQUEST_LABEL;
  updates[`orders/${keep.id}/updatedAt`] = nowIso;
  kept++; perDivision[keep.division] = (perDivision[keep.division] || 0) + 1;
  for (const r of rest) {
    updates[`orders/${r.id}/displayRefillStatus`] = "merged-division";
    updates[`orders/${r.id}/cancelled`] = true;
    updates[`orders/${r.id}/mergedIntoOrderId`] = keep.id;
    updates[`orders/${r.id}/updatedAt`] = nowIso;
    closed++;
  }
}
console.log(`open per-shop new-stock requests: ${Object.keys(before).length}`);
console.log(`kept (now division requests): ${kept}`, perDivision, `| closed as merged-division: ${closed}`);
if (!apply) { console.log("dry run"); process.exit(0); }
const runId = `merge_${Date.now()}`;
await db.ref(`display_requests_cleanup/${runId}`).set({ at: nowIso, before, kept, closed, perDivision });
await db.ref().update(updates);
console.log(`applied — before-state at /display_requests_cleanup/${runId}`);
process.exit(0);

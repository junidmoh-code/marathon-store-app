// ─── A SOLD HUB 3 DISPLAY ASKS FOR ITS REPLACEMENT (S111-HUB3CHECK, Junid) ───
// A display pair standing on a Concrete-division wall (concrete / marathon-pine)
// that is SOLD at the till has its row closed (status "closed", closedReason
// "sold") by closeDisplayRowOnSale / the S107 replay. Nothing then asked for a
// replacement, so the shoe sat at Hub 3 with no display and no request.
// Rule: a sold display asks for its replacement; a shoe not on display needs a
// display request. ONE division request (no shop, "Display refill"), raised
// through raiseForDivision, which skips when a display stands at either shop or
// a request is open and is idempotent through its logKey.
// NOT a partner-sale close (displayReplacementOnSale schedules its own).
// PARTNER SALE: displayReplacementOnSale fires on the order write at sale time and its request is
// in the open index well before the till's movement-driven close (~2 min later), so
// raiseForDivision's shop-key open check skips. If both ever land within the same second, the
// worst case is two display requests for one shoe (staff send one), never a lost one.
// SCOPE: REPLACE_ON_SOLD_HUBS only (Hub 3). Hub 1 / Hub 2 are untouched.
//
// DEPLOY BY NAME (functions are shared with marathon-pos-app):
//   firebase deploy --only functions:displayReplacementOnSoldRow
"use strict";

const { onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const S = require("./shared.generated.cjs");
const { raiseForDivision, divisionShops, divisionKey, retryIfPending, hubUnits, REPLACE_ON_SOLD_HUBS, AUTO_LOG_ROOT } = require("./displayOnArrival.js");
const { loadNetwork } = require("../lib/network-load.cjs");
const { sectionOf } = require("../lib/network-registry.cjs");

const SAFE = /^[^.#$/[\]\s]+$/;
const MAX_EVENT_AGE_MS = 6 * 3600 * 1000;
const val = async (db, path) => (await db.ref(path).once("value")).val();

/** Pure: an OPEN row closed as SOLD (not by a partner sale). */
function soldRowNeedsReplacement(before, after) {
  return !!before && !!after && S.rowIsOpen(before)
    && after.status === "closed" && after.closedReason === "sold" && after.closedVia !== "partner_sale";
}

async function handleSoldRow(db, { store, pid, rowId, before, after, nowMs = Date.now(), registry = null }) {
  if (!soldRowNeedsReplacement(before, after)) return { skip: "not_a_sold_display" };
  const hub = after.bookedHub || before.bookedHub;
  if (!hub || !REPLACE_ON_SOLD_HUBS.includes(hub)) return { skip: "hub_not_in_scope" };   // before any read
  const reg = registry || await loadNetwork(db);
  if (!S.gatedSneakerHubs(reg).includes(hub)) return { skip: "hub_not_in_scope" };
  const division = sectionOf(reg, hub);
  if (division === null || division === undefined) return { skip: "hub_has_no_division" };
  if (!divisionShops(reg, division).includes(store)) return { skip: "shop_not_in_division", hub, pid, division };
  if (!SAFE.test(String(pid)) || !SAFE.test(String(rowId))) return { skip: "unsafe_id" };
  const product = await val(db, `products/${pid}`);
  if (!product || !S.productIsFootwear(product)) return { skip: "not_sneakers" };
  if (product.deactivated) return { skip: "deactivated" };
  if (!(await hubUnits(db, hub, pid) > 0)) return { skip: "nothing_at_hub", hub, pid, division };
  return raiseForDivision(db, { reg, hub, division, pid, product, movementId: null, nowMs,
    logKey: `${AUTO_LOG_ROOT}/sold_${store}_${rowId}_${divisionKey(division)}`,
    log: { soldRow: rowId, store, closedRef: after.closedRef || null, closedVia: after.closedVia || null },
    patch: { raisedVia: "sold_display", replacesRow: rowId, replacesStore: store } });
}

const displayReplacementOnSoldRow = onValueWritten(
  { ref: "/settings/displayRows/{store}/{pid}/{rowId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retry: true, maxInstances: 1, concurrency: 1 },
  async (event) => {
    const before = event.data.before.val(), after = event.data.after.val();
    if (!soldRowNeedsReplacement(before, after)) return; // no read for the rest
    const { store, pid, rowId } = event.params;
    const age = Date.now() - Date.parse(event.time || "");
    if (age > MAX_EVENT_AGE_MS) { console.error(`displayReplacementOnSoldRow ${store}/${pid}/${rowId}: gave up after ${Math.round(age / 60000)} min`); return; }
    try {
      const r = retryIfPending(await handleSoldRow(admin.database(), { store, pid, rowId, before, after }));
      if (r && r.raised) console.log(`displayReplacementOnSoldRow: #${r.orderId} ${r.pid} → division ${r.division} from ${r.hub} (sold at ${store})`);
      else if (r && r.skip) console.log(`displayReplacementOnSoldRow: ${pid} sold at ${store} raised nothing: ${r.skip}${r.shop ? ` (${r.shop})` : ""}${r.orderId ? ` (#${r.orderId})` : ""}`);
    } catch (e) {
      console.error(`displayReplacementOnSoldRow ${store}/${pid}/${rowId}: ${String(e?.message || e)}`);
      throw e; // retried
    }
  }
);

module.exports = { displayReplacementOnSoldRow, soldRowNeedsReplacement, handleSoldRow };

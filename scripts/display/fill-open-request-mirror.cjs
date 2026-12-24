// S68: fill (and clean) the client-readable copy of the open display request
// index. Run once after deploying functions:displayOpenIndex, and again any
// time a shoe is wrongly missing from a Display Register list.
//
//   node scripts/display/fill-open-request-mirror.cjs           (dry run)
//   node scripts/display/fill-open-request-mirror.cjs --apply
//
// Reads per shop / division key, then one order per entry — never /orders whole.
// Every id goes through the function's own syncOpenIndex: the entry is rewritten
// from the order AS IT IS NOW, and removed if that request is no longer open.
// Writes only /display_requests_open and settings/displayRows_meta/openRequests.
"use strict";
const path = require("node:path");
const fn = (p) => require(path.join(__dirname, "../../functions", p));
const admin = fn("node_modules/firebase-admin");
if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}
const S = fn("displayOnArrival/shared.generated.cjs");
const { syncOpenIndex, openIndexUpdates, divisionKey, OPEN_INDEX_ROOT } = fn("displayOnArrival/displayOnArrival.js");
const { loadNetwork } = fn("lib/network-load.cjs");
const { listLocations } = fn("lib/network-registry.cjs");

(async () => {
  const apply = process.argv.includes("--apply");
  const db = admin.database();
  const val = async (p) => (await db.ref(p).once("value")).val();
  const stores = listLocations(await loadNetwork(db), { type: "store" });
  const keys = [...stores.map((s) => s.id), ...new Set(stores.map((s) => divisionKey(s.section)))];
  const entries = new Map();   // "key/pid/id" → { key, pid, id }
  for (const root of [OPEN_INDEX_ROOT, S.OPEN_REQUEST_MIRROR_ROOT]) {
    for (const key of keys) {
      for (const [pid, ids] of Object.entries((await val(`${root}/${key}`)) || {})) {
        for (const id of Object.keys(ids)) entries.set(`${key}/${pid}/${id}`, { key, pid, id });
      }
    }
  }
  let open = 0, gone = 0;
  for (const [suffix, { key, pid, id }] of entries) {
    const order = await val(`orders/${id}`);
    const now = openIndexUpdates(id, null, order);
    const isOpen = !!now && `${OPEN_INDEX_ROOT}/${suffix}` in now;
    if (isOpen) open++; else gone++;
    if (!apply) continue;
    // The entry as it stands, handed in as "before", so it is removed unless
    // the order still holds it.
    const division = /^division_(.+)$/.exec(key);
    await syncOpenIndex(db, id, { productId: pid, requestDisplayPartner: true, status: S.WALL_WALK_STATUS,
      destShop: division ? null : key, displayDivision: division ? Number(division[1]) : null }, null);
  }
  console.log(`${apply ? "applied" : "dry run"}: ${entries.size} entries, ${open} open, ${gone} no longer open`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

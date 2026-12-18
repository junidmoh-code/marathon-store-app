// S107-DOUBLEDISPLAY: one live display per product per division. A new slot registration
// clears the older one in the same division (tombstone) and closes its open rows as "replaced".
// Logic + rules: divisionOneDisplay.cjs. Loop-safe: the clear writes a non-live slot, which returns at once.
// DEPLOY BY NAME:  firebase deploy --only functions:displayOnePerDivision
"use strict";
const { onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const { enforceOneDisplay, live } = require("./divisionOneDisplay.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");

if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });

const displayOnePerDivision = onValueWritten(
  { ref: "/settings/displaySlots/{store}/{productId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    const after = event.data.after.val(), before = event.data.before.val();
    const { store, productId } = event.params;
    // Payload-only gate: a cleared / unchanged slot costs no read (and ends the loop our own clear starts).
    if (!live(after) || (live(before) && before.sizeKey === after.sizeKey && before.at === after.at)) return;
    try {
      const db = admin.database();
      const registry = await loadNetwork(db);
      const r = await enforceOneDisplay(db, { store, productId, after, before, registry, nowIso: new Date().toISOString() });
      if (r.ok && (r.cleared.length || r.closedRows.length)) {
        console.log(`displayOnePerDivision: ${productId} kept at ${r.winner.store} size ${r.winner.size}; cleared ${r.cleared.join(",") || "-"}; closed ${r.closedRows.length} row(s)`);
      }
    } catch (e) {
      console.error(`displayOnePerDivision ${store}/${productId}: ${String(e?.message || e)}`);
    }
  }
);
module.exports = { displayOnePerDivision };

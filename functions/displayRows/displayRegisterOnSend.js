// S94-DISPLAYSEND: a division display sent from a phone still on the OLD app version
// (which writes only the order and the marker) is registered here, at the picked size.
// The new app writes the row itself in the same update, and registerDivisionSend finds it
// and writes nothing. Footwear only; no stock, no policy, no request raised.
// DEPLOY BY NAME:  firebase deploy --only functions:displayRegisterOnSend
"use strict";
const { onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const { registerDivisionSend, cancelDivisionSend } = require("./divisionSend.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");

if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });

/** Payload-only gate: only the moment an order turns "refilled" costs a read. */
const turnedRefilled = (b, a) => !!a && a.displayRefillStatus === "refilled" && (!b || b.displayRefillStatus !== "refilled")
  && !a.destShop && a.displayDivision !== null && a.displayDivision !== undefined && !!a.displayRefillSize;

/** An order that WAS refilled and no longer is: the old app's undo. */
const undoneRefill = (b, a) => !!b && !!a && b.displayRefillStatus === "refilled" && a.displayRefillStatus !== "refilled"
  && !a.destShop && a.displayDivision !== null && a.displayDivision !== undefined;

const displayRegisterOnSend = onValueWritten(
  { ref: "/orders/{orderId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    const b = event.data.before.val(), a = event.data.after.val();
    const undo = undoneRefill(b, a);
    if (!undo && !turnedRefilled(b, a)) return;
    try {
      const db = admin.database();
      const registry = await loadNetwork(db);
      if (undo) {
        const u = await cancelDivisionSend(db, event.params.orderId, a, { registry });
        if (u.ok) console.log(`displayRegisterOnSend: #${event.params.orderId} undone, cancelled ${u.closed.join(",")}`);
        return;
      }
      // Let a new-app atomic write and this trigger never race: the row is in the SAME update as the
      // order, so it is already visible; the check inside still tolerates either order.
      const r = await registerDivisionSend(db, event.params.orderId, a, { registry });
      if (r.ok) console.log(`displayRegisterOnSend: #${event.params.orderId} registered at ${r.store} size ${r.size}`);
      else if (r.skip !== "already_registered") console.log(`displayRegisterOnSend: #${event.params.orderId} registered nothing — ${r.skip}`);
    } catch (e) {
      console.error(`displayRegisterOnSend ${event.params.orderId}: ${String(e?.message || e)}`);
    }
  }
);
module.exports = { displayRegisterOnSend, turnedRefilled, undoneRefill };

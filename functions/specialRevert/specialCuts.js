// ─── specialCutOnPriceBatch — remember specials made as plain price cuts (S74) ─
// Fires on every new /price_history batch and updates /special_cuts/{pid} for
// each product in it (cutTracker.cjs decides). One small transaction per
// product; nothing else is read or written. Deploy BY NAME:
//   firebase deploy --only functions:specialCutOnPriceBatch
"use strict";

const { onValueCreated } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const { nextCuts } = require("./cutTracker.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

async function handleBatch(db, batchId, rec) {
  if (!rec || typeof rec !== "object" || !rec.lines || typeof rec.lines !== "object") return { skip: "no_lines" };
  const atMs = Number(rec.atMs) || Date.parse(rec.at || "") || Date.now();
  const done = [];
  for (const [pid, line] of Object.entries(rec.lines)) {
    if (!/^[A-Za-z0-9_-]+$/.test(pid)) continue;
    let out = null;
    await db.ref(`special_cuts/${pid}`).transaction((cur) => {
      const r = nextCuts({ pid, cur, line, action: rec.action, atMs, batchId });
      out = r;
      return r.changed ? r.value : undefined; // undefined = leave as is
    }, undefined, false);
    if (out && out.changed) done.push(pid);
  }
  return { updated: done };
}

const specialCutOnPriceBatch = onValueCreated(
  { ref: "/price_history/{batchId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    try {
      const r = await handleBatch(admin.database(), event.params.batchId, event.data.val());
      if (r.updated && r.updated.length) console.log(`specialCutOnPriceBatch ${event.params.batchId}: ${r.updated.join(", ")}`);
    } catch (e) {
      console.error(`specialCutOnPriceBatch ${event.params.batchId}: ${String(e?.message || e)}`);
    }
  }
);

module.exports = { specialCutOnPriceBatch, handleBatch };

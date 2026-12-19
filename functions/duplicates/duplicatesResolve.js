// ─── duplicatesResolve — decide one group on the Duplicates card ──────────────
// [S127-DUPLICATES] Same people as mergeProducts (stock admin / verified
// super-admin). Reads ONE group from /config/duplicates/ready, plans one
// multi-path update (lib/duplicates-resolve.cjs) and applies it. Never touches
// /products or /stock (only narrow `mergedInto` reads for the "merged" check).
//   firebase deploy --only functions:duplicatesResolve

"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

const { _assertMergeAccess } = require("../productMerge/mergeProducts.js");
const { planResolve, validateInput, READY } = require("../lib/duplicates-resolve.cjs");

if (!admin.apps.length) {
  admin.initializeApp({
    databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app",
  });
}

async function runResolve(db, data, actor, at) {
  const input = validateInput(data);
  if (!input.ok) throw new HttpsError("invalid-argument", `Bad request: ${input.reason}`);
  const { groupId, action, pid } = input;

  const group = (await db.ref(`${READY}/${groupId}`).get()).val();
  if (!group) return { ok: true, gone: true };

  let mergedInto = null;
  if (action === "merged") {
    const pids = Array.isArray(group.pids) ? group.pids : Object.values(group.pids || {});
    mergedInto = {};
    await Promise.all(pids.map(async (p) => {
      mergedInto[p] = (await db.ref(`products/${p}/mergedInto`).get()).val() || null;
    }));
  }

  const plan = planResolve(group, action, pid, actor, { groupId, at, mergedInto });
  if (!plan.ok) {
    if (plan.reason === "not-merged") return { ok: false, reason: "not-merged" };
    throw new HttpsError("invalid-argument", `Bad request: ${plan.reason}`);
  }
  if (Object.keys(plan.updates).length) await db.ref().update(plan.updates);
  return { ok: true };
}

exports._runResolve = runResolve;

exports.duplicatesResolve = onCall({ region: "europe-west1" }, async (request) => {
  const db = admin.database();
  const actor = await _assertMergeAccess(request, db);
  try {
    return await runResolve(db, request.data, actor, admin.database.ServerValue.TIMESTAMP);
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("[duplicatesResolve] failed", err);
    throw new HttpsError("internal", `Could not update the duplicates list: ${err.message || err}`);
  }
});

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
const { planResolve, groupTxBody, validateInput, READY, DISMISSED } = require("../lib/duplicates-resolve.cjs");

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
  // Dismissed pairs are additive: a plain update. The group edit/removal is a
  // transaction that re-plans against the group as it is NOW, so a nightly
  // publish that rewrote it in between is never clobbered.
  const additive = {};
  for (const [k, v] of Object.entries(plan.updates)) if (k.startsWith(`${DISMISSED}/`)) additive[k] = v;
  if (Object.keys(additive).length) await db.ref().update(additive);
  const tx = await db.ref(`${READY}/${groupId}`).transaction((cur) => groupTxBody(cur, action, pid, group.pairs));
  // dismissed / merged must have removed the group; if a value is still there the
  // group changed under the person — say so, the card reloads and shows it again.
  if ((action === "dismissed" || action === "merged") && tx && tx.snapshot && tx.snapshot.val() != null) {
    return { ok: false, reason: "changed" };
  }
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

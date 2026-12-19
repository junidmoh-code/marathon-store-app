// ─── DUPLICATES RESOLVE — pure planning for duplicatesResolve ────────────────
// [S127-DUPLICATES] (Junid, 19 Dec 2026.) The Duplicates card reads a precomputed
// list at /config/duplicates/ready. When a person decides a group, the callable
// plans ONE multi-path update here (pure, node-tested) and applies it.
//
//   dismissed — every pair in the group is remembered at
//               /config/duplicates/dismissed/{pairId} (so the finder never
//               suggests it again) and the group leaves the ready list.
//   exclude   — "not this one": only the pairs containing `pid` are dismissed,
//               pid leaves the group; a group left with < 2 products goes.
//   merged    — nothing is remembered; the group leaves the ready list, but only
//               once all but one of its products carry `mergedInto`.
//
// Never touches /products or /stock.

"use strict";

const READY = "config/duplicates/ready/groups";
const DISMISSED = "config/duplicates/dismissed";

const ACTIONS = ["dismissed", "merged", "exclude"];
const BAD_KEY = /[\/.#$\[\]]/;

function validateInput(data) {
  const d = data && typeof data === "object" ? data : {};
  const { groupId, action, pid } = d;
  if (typeof groupId !== "string" || !groupId || groupId.length > 300 || BAD_KEY.test(groupId)) {
    return { ok: false, reason: "bad-group-id" };
  }
  if (!ACTIONS.includes(action)) return { ok: false, reason: "bad-action" };
  if (action === "exclude") {
    if (typeof pid !== "string" || !pid || pid.length > 300 || BAD_KEY.test(pid)) return { ok: false, reason: "bad-pid" };
  }
  return { ok: true, groupId, action, pid: action === "exclude" ? pid : null };
}

function pairParts(pairId) {
  const i = String(pairId).indexOf("__");
  return i < 0 ? [pairId, ""] : [pairId.slice(0, i), pairId.slice(i + 2)];
}

function dismissRecord(pairId, actor, at) {
  const [a, b] = pairParts(pairId);
  return { a, b, at, by: actor.uid, byEmail: actor.email || null };
}

/**
 * planResolve(group, action, pid, actor, { groupId, at, mergedInto })
 *   actor      { uid, email }
 *   at         timestamp value (server TIMESTAMP sentinel in production)
 *   mergedInto { [pid]: truthy } — only for action "merged"
 * Returns { ok:true, updates } | { ok:false, reason }.
 */
function planResolve(group, action, pid, actor, opts) {
  const { groupId, at, mergedInto } = opts || {};
  if (!group || typeof group !== "object") return { ok: true, gone: true, updates: {} };
  const groupPath = `${READY}/${groupId}`;
  const pids = Array.isArray(group.pids) ? group.pids : Object.values(group.pids || {});
  const pairs = group.pairs && typeof group.pairs === "object" ? group.pairs : {};
  const updates = {};

  if (action === "dismissed") {
    for (const pairId of Object.keys(pairs)) updates[`${DISMISSED}/${pairId}`] = dismissRecord(pairId, actor, at);
    updates[groupPath] = null;
    return { ok: true, updates };
  }

  if (action === "exclude") {
    if (!pids.includes(pid)) return { ok: false, reason: "pid-not-in-group" };
    for (const pairId of Object.keys(pairs)) {
      const [a, b] = pairParts(pairId);
      if (a !== pid && b !== pid) continue;
      updates[`${DISMISSED}/${pairId}`] = dismissRecord(pairId, actor, at);
      updates[`${groupPath}/pairs/${pairId}`] = null;
    }
    const left = pids.filter((p) => p !== pid);
    // A group left with no confirmed pair between the remaining products (A~B,
    // A~C, exclude A) is no longer a duplicate suggestion: it goes too.
    const pairsLeft = Object.keys(pairs).filter((pairId) => { const [a, b] = pairParts(pairId); return a !== pid && b !== pid; });
    if (left.length < 2 || pairsLeft.length === 0) {
      updates[groupPath] = null;
      // the whole group goes; drop the child writes that would resurrect it
      for (const k of Object.keys(updates)) if (k.startsWith(`${groupPath}/`)) delete updates[k];
    } else {
      updates[`${groupPath}/pids`] = left;
      updates[`${groupPath}/products/${pid}`] = null;
    }
    return { ok: true, updates };
  }

  if (action === "merged") {
    const still = pids.filter((p) => !(mergedInto && mergedInto[p]));
    if (still.length > 1) return { ok: false, reason: "not-merged" };
    updates[groupPath] = null;
    return { ok: true, updates };
  }

  return { ok: false, reason: "bad-action" };
}

module.exports = { planResolve, validateInput, READY, DISMISSED, pairParts };

// ─── DISPLAY CHECKS — completeDisplayCheck CALLABLE (PR 7, the write path) ────
// A staff member closes an OPEN display check from the feed with one of two
// results — "confirmed" (display restocked) or "no_stock" (nothing to put out).
// This is the module's first STAFF-DRIVEN write. Server-authoritative on purpose:
// a compliance record must not trust the client to enforce write-once, the
// no-stock soft-block, or the copy-not-move completion.
//
// ── THE INVARIANT THIS FILE EXISTS TO HONOR ──────────────────────────────────
// Completion NEVER deletes the active record. It COPIES the completed check to
// the day-node archive and FLIPS the active record to a `completed` TOMBSTONE
// in place. That tombstone (never a deletion) is the entire foundation of the
// cold-cache resurrection close: a sale-bump's `cur ?? preRead` transaction can
// only resurrect a record that was DELETED, and no writer — this one included —
// ever deletes an active record. The transaction below returns a completed
// record, never null. See display-checks-complete.test.cjs, the test named
// "completion NEVER deletes the active record" — it fails if this ever deletes.
//
// Order: FLIP first (write-once transaction, the authority), THEN archive the
// COMMITTED tombstone. So two staff racing the same check can't leave the day
// node and the active tombstone disagreeing — the loser's transaction aborts
// before it archives; the winner archives exactly what it committed.
//
// WEBSITE ORDERS (kind "online_pick", docs/ONLINE-ORDERS.md): the Mac mini
// writes display-check-shaped records for website order lines routed to a
// shop's floor. They close through THIS callable with their own two results,
// "handed" (to the packer) and "not_found" — never confirmed/no_stock, and a
// display check never takes theirs (lib.cjs resultFitsRecord). No stock
// soft-block. After the committed flip, and on every heal of an
// already-completed one, the order line is flipped too (onlineOrder.cjs);
// the call reports ok only once the archive, the log AND that order write
// have all landed.
//
// NO PIN: identity is request.auth (uid + verified email) — the logged-in user,
// stamped as completedBy. DEPLOY (scoped): firebase deploy --only functions:completeDisplayCheck

"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const {
  isTriggerStoreEnabled,
  isWebsiteStripEnabled,
  stockSizeKey,
  saDateStringFromMs,
  saMonthOfDate,
  completionDecision,
  completionFlipMutation,
  isOnlinePickRecord,
  isOnlineReturnRecord,
  DISPLAY_RESULTS,
  ONLINE_PICK_RESULTS,
  ONLINE_RETURN_RESULTS,
} = require("./lib.cjs");

const ALL_RESULTS = [...DISPLAY_RESULTS, ...ONLINE_PICK_RESULTS, ...ONLINE_RETURN_RESULTS];
const { guardedMutate } = require("./guardedTransaction.cjs");
const { applyOnlineOrderOutcome, applyFoundOnCheck } = require("./onlineOrder.cjs");
const { holdRejection } = require("../lib/shelf-rejects.cjs");
const { DIRTY_PATH, CONCRETE_DIRTY_PATH } = require("../lib/shopify-inventory-dirty.cjs");

/** A display check closed "no stock" over stock the app shows: hold that shelf until it is checked. Never throws. */
async function holdNoStock(db, store, record) {
  try {
    if (!record || record.result !== "no_stock" || isOnlinePickRecord(record) || !record.productId) return null;
    const sizeKey = record.sizeKey || stockSizeKey(record.size);
    const at = Number(record.completedAt) || Date.now();
    return await holdRejection(db, { loc: store, pid: record.productId, sizeKey, size: record.size ?? null, at, kind: "display_no_stock", ref: `display check ${record.checkId || ""}`.trim() }, {
      nowMs: at,
      markDirty: async (pid) => { for (const node of [DIRTY_PATH, CONCRETE_DIRTY_PATH]) await db.ref(`${node}/${pid}`).set(admin.database.ServerValue.increment(1)); },
    });
  } catch (e) {
    console.warn(`[displayChecks] no-stock hold for ${store} not written (${e && e.message})`);
    return null;
  }
}
const { locationName, SEED_REGISTRY } = require("../lib/network-registry.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");
const { loadStoreSettings } = require("./settings.cjs");
const { isStaffAccount, isTvAccount } = require("./staffAccess.cjs");

if (!admin.apps.length) {
  admin.initializeApp({
    databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app",
  });
}

const { isSuperAdmin } = require("../lib/super-admins.cjs"); // Junid and Jafer (mirrors config/displayChecks.js)

// Reject-code → callable error code. Everything else is a failed-precondition.
const ERROR_CODE = {
  "not-found": "not-found",
  "stale-check": "failed-precondition",
  "already-completed": "failed-precondition",
  "not-open": "failed-precondition",
  "bad-result": "invalid-argument",
  "wrong-kind": "invalid-argument", // a display verdict on an online pick, or the reverse
  "store-off": "failed-precondition", // a display check at a store whose Display Checks are off (website strip only)
  "archive-failed": "unavailable", // RETRYABLE: flip committed but the durable copy didn't land — retry re-heals
};

// Idempotent set with a small retry, so a transient write failure doesn't strand
// the archive/log. Deterministic paths → a retry overwrites the same node.
async function setWithRetry(ref, value, attempts = 3) {
  for (let i = 0; ; i++) {
    try { await ref.set(value); return true; }
    catch (err) {
      if (i >= attempts - 1) { console.error("completeDisplayCheck: write failed after retries:", err && err.message); return false; }
    }
  }
}

// Audit type per result. The online_pick results get their own names so the
// log never reads a hand-over as a display confirmation.
const COMPLETED_LOG_TYPE = Object.freeze({
  confirmed: "completed_confirmed",
  no_stock: "completed_no_stock",
  handed: "completed_handed",
  not_found: "completed_not_found",
  put_back: "completed_put_back",
});

// Archive a committed completed record to the day node + write the audit log,
// both idempotent (deterministic keys) and reproducible FROM THE RECORD ALONE —
// so a reconcile/retry re-runs it identically without re-reading stock. This is
// the write that closes the "flip committed but archive lost" gap: it re-runs on
// every completion attempt that finds an already-completed tombstone.
// Returns TRUE only if BOTH the archive and the audit write landed — the caller
// must NOT report a completion as ok when the durable copy didn't persist
// (else a "done" check is invisible in the feed and unaudited; Codex P1).
async function archiveAndLog(db, store, record) {
  const { checkId, completedSaDate: saDate, result } = record;
  const archived = await setWithRetry(db.ref(`displayChecks/${store}/${saDate}/${checkId}`), record);
  const logged = await setWithRetry(db.ref(`displayChecks_log/${store}/${saMonthOfDate(saDate)}/${checkId}_completed`), {
    checkId,
    type: COMPLETED_LOG_TYPE[result] || `completed_${result}`,
    at: record.completedAt,
    actor: record.completedBy || null,
    payload: {
      result,
      overridden: !!record.resultOverridden,
      ...(result === "no_stock" ? { stockQty: Number(record.stockAtClose) || 0 } : {}),
    },
  });
  return archived && logged;
}

// The completion mutation core — injectable `db` so it is unit-testable without
// admin (mirrors bumpCheck). Does the stock soft-block read, the write-once
// tombstone flip, the day-node archive and the audit log. Returns a discriminated
// result; the onCall wrapper maps it to HttpsError / a return value.
//   { kind:"reject", code }
//   { kind:"needs_override", stockQty }
//   { kind:"ok", result, completedAt, overridden }
async function runComplete(db, { store, key, checkId, result, override, actor, nowMs, storeName, websiteOnly = false }) {
  const saDate = saDateStringFromMs(nowMs);
  const activeRef = db.ref(`displayChecks_active/${store}/${key}`);
  const preRead = (await activeRef.get()).val();
  // At a store with only its website strip on, a display-check record is not
  // this callable's to close (it should not exist; if it does, it waits).
  if (websiteOnly && preRead && !isOnlinePickRecord(preRead) && !isOnlineReturnRecord(preRead)) {
    return { kind: "reject", code: "store-off" };
  }

  // For a no-stock close, read the live stock cell for the soft-block (the till
  // proving the item exists is what contradicts the claim). Keyed read. NOTE: a
  // soft-block is advisory — the read is a snapshot, not re-checked inside the
  // flip; the qty is recorded as evidence of what the system saw, not a lock.
  let stockQty = 0;
  if (result === "no_stock" && preRead && preRead.productId && !isOnlinePickRecord(preRead)) {
    const sk = preRead.sizeKey || stockSizeKey(preRead.size);
    stockQty = Number((await db.ref(`stock/${store}/${preRead.productId}/${sk}/qty`).get()).val()) || 0;
  }

  // Report ok for THIS completion only if its durable copy (day node + audit)
  // actually landed; otherwise a RETRYABLE archive-failed — never a false ok
  // (Codex P1: a "done" check that's invisible in the feed and unaudited). The
  // tombstone stays committed, so the client's retry re-heals through the
  // already-completed path below.
  // An online_pick's order write is part of the same durable step: the shop's
  // "Handed to packer" is only done once the order line says so too.
  const name = storeName || locationName(SEED_REGISTRY, store);
  const durable = (record) => Promise.all([
    archiveAndLog(db, store, record),
    applyOnlineOrderOutcome(db, store, record, { storeName: name }),
    // "It is on display" also undoes a website write-down on that shelf (never decides ok: best-effort).
    applyFoundOnCheck(db, store, record),
    // "No Stock Available" while the app shows stock there: the shop's own "not found anywhere". The count is NOT
    // changed; the shelf is held off the website and put on its shelf check (Junid, 24 Nov 2026 evening). Best-effort.
    holdNoStock(db, store, record),
  ]).then(([a, o]) => a && o);
  const okOrRetry = (record) => durable(record).then((ok) =>
    ok ? { kind: "ok", result: record.result, completedAt: record.completedAt, overridden: !!record.resultOverridden }
       : { kind: "reject", code: "archive-failed" });
  // Already completed → WRITE-ONCE: reject (the first result stands). But still
  // ENSURE the durable copy exists (a prior flip may have committed then failed
  // to archive); only if that heal can't land do we ask the client to retry.
  const healThenReject = (record) => durable(record).then((ok) =>
    ({ kind: "reject", code: ok ? "already-completed" : "archive-failed" }));

  const decision = completionDecision({ record: preRead, expectedCheckId: checkId, result, override: override === true, stockQty });
  if (decision.kind === "reject") {
    if (decision.code === "already-completed" && preRead && preRead.status === "completed"
        && preRead.checkId === checkId && preRead.completedSaDate) {
      return healThenReject(preRead);
    }
    return decision;
  }
  if (decision.kind === "needs_override") return { kind: "needs_override", stockQty: decision.stockQty };

  // ── FLIP the active record to a completed TOMBSTONE (write-once, NEVER null) ──
  // guardedMutate owns the cold-cache latch + authoritative-null abort (a null on
  // a later callback = the slot was genuinely deleted, e.g. a tombstone reaped
  // after an across-midnight completion → abort, never resurrect the stale open
  // preRead). This mutation only ever sees a non-null current, and returns a
  // completed record or undefined — never null — so it can never delete.
  const res = await guardedMutate(activeRef, preRead,
    completionFlipMutation({ expectedCheckId: checkId, result, nowMs, saDate, actor, overridden: decision.overridden, stockQty }));

  if (res.committed) {
    // Archive the COMMITTED tombstone (flip-first, so concurrent closers can't
    // diverge the two copies). Only report ok if the durable copy actually landed.
    return okOrRetry(res.snapshot.val());
  }

  // Aborted. Read the authoritative current value to tell the causes apart AND —
  // the important part — SELF-HEAL: if the slot already holds THIS completed
  // check, a prior attempt committed the flip but may have crashed before
  // archiving; ensure the durable copy exists so a completed record can never be
  // stranded in the active tombstone without a day-node copy.
  const cur = res.snapshot.val();
  if (!cur) return { kind: "reject", code: "not-found" };
  if (cur.checkId !== checkId) return { kind: "reject", code: "stale-check" };
  // Heal only a well-formed completed tombstone — the completedSaDate guard keeps
  // a record missing the day key from archiving to a literal `.../undefined/...`
  // node (Kimi P2). buildCompletedRecord always stamps it; belt-and-suspenders.
  if (cur.status === "completed" && cur.completedSaDate) {
    return healThenReject(cur);
  }
  return { kind: "reject", code: "already-completed" };
}

// Who may complete a check for THIS store: a super admin (Junid or Jafer) with a
// VERIFIED email, or ANY signed-in staff account — for ANY shop (Junid, 29 Dec
// 2026; staffAccess.cjs). It used to need the display_checks tick, and before
// that destShop === store too. The shared TV login is not staff.
// The shop itself is checked by the caller (enabled / website strip).
function displayCheckAllowed({ email, emailVerified, userRec, store }) {
  const perms = Array.isArray(userRec?.permissions) ? userRec.permissions : [];
  const isSuper = isSuperAdmin(email) && emailVerified === true;
  // Central's website strip lives inside Source (Junid, 24 Nov 2026): whoever may work Source may answer it.
  // Central is not a shop: display_checks does not reach it.
  if (store === "central") return isSuper || perms.includes("source");
  if (typeof store !== "string" || !store) return isSuper;
  if (isSuper) return true;
  return !isTvAccount({ email, userRec }) && (perms.includes("display_checks") || isStaffAccount({ email, userRec }));
}

// The completer's stamp: who, plus the shop the action counted for and their
// own shop — read server-side, so it cannot be forged by the client.
function completionActor({ uid, userRec, email, store }) {
  const home = typeof userRec?.destShop === "string" && userRec.destShop ? userRec.destShop : null;
  return {
    uid,
    name: userRec?.displayName || userRec?.username || (email ? email.split("@")[0] : "staff"),
    email,
    actingStore: store,
    actingHomeStore: home,
    actingAway: !!home && home !== store,
  };
}
exports._completionActor = completionActor;
exports._displayCheckAllowed = displayCheckAllowed;

// Exported for the completion regression tests (write-once, no-stock soft-block,
// and THE hard gate: completion never deletes the active record).
exports.runComplete = runComplete;

exports.completeDisplayCheck = onCall(
  { region: "europe-west1", timeoutSeconds: 30, memory: "256MiB" },
  async (request) => {
    // ── Auth: a real signed-in user (never anonymous) ──
    const provider = request.auth && request.auth.token && request.auth.token.firebase
      && request.auth.token.firebase.sign_in_provider;
    if (!request.auth || provider === "anonymous") {
      throw new HttpsError("unauthenticated", "Sign-in required to complete a display check.");
    }
    const uid = request.auth.uid;
    const email = (request.auth.token && request.auth.token.email) || null;

    // ── Input ──
    const { store, key, checkId, result, override } = request.data || {};
    if (!store || typeof store !== "string" || !key || typeof key !== "string"
        || !checkId || typeof checkId !== "string") {
      throw new HttpsError("invalid-argument", "store, key and checkId are required.");
    }
    // Which of the four fits THIS record is decided against the record itself
    // (completionDecision → "wrong-kind"), not here.
    if (!ALL_RESULTS.includes(result)) {
      throw new HttpsError("invalid-argument", "result must be 'confirmed', 'no_stock', 'handed' or 'not_found'.");
    }
    const network = await loadNetwork(admin.database());
    const storeSettings = await loadStoreSettings(admin.database(), store);
    // A store whose sale-driven Display Checks are off (Pine: not live) can
    // still close WEBSITE lines on its strip (isWebsiteStripEnabled, Junid
    // 12 Nov 2026) — but only website records: runComplete refuses any other.
    let websiteOnly = false;
    if (!isTriggerStoreEnabled(store, network, storeSettings)) {
      if (!isWebsiteStripEnabled(store, network, storeSettings)) {
        throw new HttpsError("failed-precondition", "Display Checks is not enabled for this store.");
      }
      websiteOnly = true;
    }

    const db = admin.database();

    // ── Authorize: super-admin, or any signed-in staff account, any shop
    // (mirrors config/displayChecks.canUseDisplayChecks server-side). ──
    // The super-admin shortcut trusts the email claim, so it MUST be a VERIFIED
    // email — otherwise a self-signed-up account claiming a super-admin address with
    // email_verified:false would inherit super-admin. Google sign-in (the real
    // super-admin's provider) sets email_verified:true, so this is safe. The
    // staff path never GRANTS on email — it authorizes by the uid-keyed /users record.
    const emailVerified = !!(request.auth.token && request.auth.token.email_verified);
    const userRec = (await db.ref(`users/${uid}`).get()).val() || {};
    const allowed = displayCheckAllowed({ email, emailVerified, userRec, store });
    if (!allowed) {
      throw new HttpsError("permission-denied", "You can't complete checks for this store.");
    }

    const actor = completionActor({ uid, userRec, email, store });

    const out = await runComplete(db, {
      store, key, checkId, result, override: override === true, actor, nowMs: Date.now(), websiteOnly,
      storeName: locationName(network, store),
    });
    if (out.kind === "reject") {
      throw new HttpsError(ERROR_CODE[out.code] || "failed-precondition", out.code);
    }
    if (out.kind === "needs_override") {
      // Soft-block: don't complete. The client shows "inventory shows N × size —
      // check the shelf again" and only re-calls with override:true if insisted.
      return { ok: false, needsOverride: true, stockQty: out.stockQty };
    }
    return { ok: true, result: out.result, completedAt: out.completedAt, overridden: out.overridden };
  }
);

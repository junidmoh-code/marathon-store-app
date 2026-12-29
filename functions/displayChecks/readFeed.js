// ─── DISPLAY CHECKS — getDisplayChecksFeed CALLABLE (read only) ──────────────
// WHY (29 Dec 2026, staff blocked): the database rules let an account read a
// store's displayChecks* nodes only when its own /users/{uid}/destShop IS that
// store (or it is an owner). Staff with no destShop, or looking at any other
// store, got PERMISSION_DENIED whatever the app did. Junid: every signed-in
// staff user works every store. This serves the same data through the server
// after its own check (staffAccess.cjs), so no rule changes and nothing opens
// up for anonymous sessions.
//
// IN   { store?, rev?, gz? }   store omitted → the switches only; gz: a FULL list may come as `itemsGz`
//                             (base64 of gzipped JSON: 0.6 MB instead of 3.1 MB at Marathon PE) in place of `items`
// OUT  { switches, store, saDate, rev, full, items, removed, completed }
//   switches   { storeId: { enabled, scope } } — a store whose settings could not be read is LEFT OUT
//   items      open + held records by key: all of them (full), or only those changed since `rev`
//   removed    keys gone since `rev` (never with full)
//   completed  today's day node (small), read fresh on every call
//
// BOUNDED: one store's active index and one day node, never a parent node. The
// active index is 4.7 MB at Marathon PE, so it is (a) read through the ETag
// reader (not downloaded while unchanged), (b) looked at no more than once per
// ACTIVE_TTL_MS per instance, (c) sent trimmed, and only the changes to a phone
// that already has a recent version. A check confirmed in between is still in
// `items`; it is in `completed` too, and the client drops it by checkId.
//
// DEPLOY (scoped): firebase deploy --only functions:getDisplayChecksFeed
"use strict";

const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { isRegistryStore, triggerStoreFlags, isTriggerStoreEnabled, isWebsiteStripEnabled, isOnlinePickRecord, isOnlineReturnRecord, saDateStringFromMs } = require("./lib.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");
const { loadStoreSettings, loadSettingsFor } = require("./settings.cjs");
const { isSuperAdmin } = require("../lib/super-admins.cjs");
const { isStaffAccount, isTvAccount } = require("./staffAccess.cjs");
const etag = require("../lib/etag-read.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const ACTIVE_TTL_MS = 90 * 1000;
const KEEP_VERSIONS = 12;

// What the screens never use. Everything else is passed through, so a new field shows without a change here.
const DROP = new Set(["appliedMovements", "dedupeKey", "triggerMovementId", "triggerSaleId"]);
function trim(rec) {
  const out = {};
  for (const [k, v] of Object.entries(rec)) if (!DROP.has(k)) out[k] = v;
  return out;
}
const isRecord = (v) => !!v && typeof v === "object";
const isWebsite = (r) => isOnlinePickRecord(r) || isOnlineReturnRecord(r);

/** One version of a store's list: trimmed open + held records, a short hash of each, and a hash of the whole. PURE. */
function buildVersion(node, websiteOnly) {
  const items = {};
  const hashes = new Map();
  const all = crypto.createHash("sha1").update(websiteOnly ? "w" : "a");
  for (const key of Object.keys(node || {}).sort()) {
    const r = node[key];
    if (!isRecord(r) || (r.status !== "open" && r.status !== "held")) continue;   // a completed tombstone is not work
    if (websiteOnly && !isWebsite(r)) continue;
    items[key] = trim(r);
    const h = crypto.createHash("sha1").update(JSON.stringify(items[key])).digest("base64").slice(0, 12);
    hashes.set(key, h);
    all.update(`${key}=${h};`);
  }
  return { rev: all.digest("base64").slice(0, 20), items, hashes };
}

/** What to send a phone that holds the version `base` (its hashes), or everything when we no longer know it. PURE. */
function diffVersion(cur, base) {
  if (!base) return { full: true, items: cur.items, removed: [] };
  const items = {};
  for (const [k, h] of cur.hashes) if (base.get(k) !== h) items[k] = cur.items[k];
  const removed = [...base.keys()].filter((k) => !cur.hashes.has(k));
  return { full: false, items, removed };
}

/** A full list, packed once per version for the phones that can unpack it. */
function packed(cur) {
  if (!cur.gz) cur.gz = zlib.gzipSync(JSON.stringify(cur.items)).toString("base64");
  return cur.gz;
}

function createFeedReader({ read = etag.read, ttlMs = ACTIVE_TTL_MS } = {}) {
  const kept = new Map();   // "store|mode" → { atMs, cur, history: Map(rev → hashes), pending }
  async function versionOf(db, store, websiteOnly, nowMs) {
    const id = `${store}|${websiteOnly ? "web" : "all"}`;
    let slot = kept.get(id);
    if (!slot) kept.set(id, slot = { atMs: 0, cur: null, history: new Map(), pending: null });
    if (slot.cur && nowMs >= slot.atMs && nowMs - slot.atMs < ttlMs) return slot;
    if (!slot.pending) {
      slot.pending = (async () => {
        const cur = buildVersion(await read(db, `displayChecks_active/${store}`), websiteOnly);
        slot.history.delete(cur.rev);
        slot.history.set(cur.rev, cur.hashes);
        while (slot.history.size > KEEP_VERSIONS) slot.history.delete(slot.history.keys().next().value);
        slot.cur = cur; slot.atMs = nowMs;
      })().finally(() => { slot.pending = null; });
    }
    await slot.pending;
    return slot;
  }
  return async function readFeed(db, { store, rev, gz = false, websiteOnly, nowMs }) {
    const saDate = saDateStringFromMs(nowMs);
    const [slot, daySnap] = await Promise.all([
      versionOf(db, store, websiteOnly, nowMs),
      db.ref(`displayChecks/${store}/${saDate}`).once("value"),
    ]);
    const completed = {};
    for (const [k, r] of Object.entries(daySnap.val() || {})) {
      if (isRecord(r) && (!websiteOnly || isWebsite(r))) completed[k] = trim(r);
    }
    const base = typeof rev === "string" ? slot.history.get(rev) : null;
    const part = diffVersion(slot.cur, base);
    if (gz && part.full) { delete part.items; part.itemsGz = packed(slot.cur); }
    return { store, saDate, rev: slot.cur.rev, ...part, completed };
  };
}
const sharedReadFeed = createFeedReader();

/** The whole answer, with everything injectable. Returns { error: [code, message] } or { data }. */
async function runGetFeed(db, { uid, email, emailVerified, data, nowMs, network, readFeed = sharedReadFeed }) {
  const store = data && data.store != null ? data.store : null;
  if (store !== null && (typeof store !== "string" || !isRegistryStore(store, network))) {
    return { error: ["invalid-argument", "Unknown store."] };
  }
  const isSuper = isSuperAdmin(email) && emailVerified === true;
  if (!isSuper) {
    const userRec = (await db.ref(`users/${uid}`).once("value")).val();
    const ticked = Array.isArray(userRec?.permissions) && userRec.permissions.includes("display_checks");
    if (isTvAccount({ email, userRec }) || (!ticked && !isStaffAccount({ email, userRec }))) return { error: ["permission-denied", "Staff only."] };
  }
  const stores = Object.keys(triggerStoreFlags(network));
  const all = await loadSettingsFor(db, stores);
  const switches = {};
  for (const s of stores) if (all[s]) switches[s] = { enabled: all[s].enabled ?? null, scope: all[s].scope ?? null };
  if (store === null) return { data: { switches } };

  const settings = await loadStoreSettings(db, store);
  if (!settings) return { error: ["unavailable", "This store's settings could not be read."] };
  if (!isWebsiteStripEnabled(store, network, settings)) {
    return { data: { switches, store, saDate: saDateStringFromMs(nowMs), rev: null, full: true, items: {}, removed: [], completed: {} } };
  }
  const websiteOnly = !isTriggerStoreEnabled(store, network, settings);
  try {
    return { data: { switches, ...(await readFeed(db, { store, rev: data.rev, gz: data.gz === true, websiteOnly, nowMs })) } };
  } catch (e) {
    console.error("getDisplayChecksFeed: read failed", store, e && e.message);
    return { error: ["unavailable", "The feed could not be read."] };
  }
}

exports.getDisplayChecksFeed = onCall(
  { region: "europe-west1", timeoutSeconds: 30, memory: "512MiB", maxInstances: 4 },
  async (request) => {
    const token = (request.auth && request.auth.token) || {};
    const provider = token.firebase && token.firebase.sign_in_provider;
    if (!request.auth || provider === "anonymous") throw new HttpsError("unauthenticated", "Sign-in required.");
    const db = admin.database();
    const out = await runGetFeed(db, {
      uid: request.auth.uid, email: token.email || null, emailVerified: token.email_verified === true,
      data: request.data || {}, nowMs: Date.now(), network: await loadNetwork(db),
    });
    if (out.error) throw new HttpsError(out.error[0], out.error[1]);
    return out.data;
  }
);
exports.runGetFeed = runGetFeed;
exports.createFeedReader = createFeedReader;
exports.buildVersion = buildVersion;
exports.diffVersion = diffVersion;

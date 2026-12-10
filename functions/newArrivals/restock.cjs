// ─── RECEIVES AT CENTRAL — THE RESTOCK RECORD (Junid, 5 Dec 2026) ────────────
// "Every stock receive at Central, new or existing product, puts that product
// in the Black Friday new arrivals list" and "a product received again that a
// division does not keep is offered again at the top of Missing Products".
//
// THIS MODULE ONLY LISTS. It never creates a refill request, never touches a
// policy, target, seat or stock cell, never posts and never generates a photo.
// It reads one stock movement and keeps a small record of the LAST receive of
// each product at Central:
//
//   settings/restockLast/{pid}         the last receive: { pid, key, firstAt, at,
//                                      sizes: { sizeKey: { size, qty } }, units,
//                                      restock, rev, mv: { movementId: true } }
//   settings/restocks/t{firstAt}_{pid} the same record, keyed by time — the
//                                      window is read by key (orderByKey().startAt),
//                                      never a whole node and with no .indexOn rule
//   settings/restockWindowDays         THE WINDOW, in days (default 40). One number:
//                                      change it and every list follows within a
//                                      minute, no rebuild, no deploy.
//
// WHY /settings: the Missing Products screen is built in the app and must read
// these records; /settings is readable by every signed-in user and is the app's
// home for small feature state (missingProductsHidden lives there too). So no
// rules change is needed. Functions write with the admin SDK.
//
// ONE RECEIVE = the movements of one product at Central with no gap of more than
// GROUP_GAP_MS (3 hours) between them (one size after another, seconds apart).
// RECEIVED AGAIN (restock) = a receive more than a day after the product's upload,
// or more than a day after its previous receive on record.
// A later movement after a longer gap starts a NEW receive: the record is
// replaced and the product moves back to the top. The record is re-derivable
// from /stock_movements at any time (the backfill does exactly that).
"use strict";

const ROOT = "settings";
const LAST = `${ROOT}/restockLast`;
const INDEX = `${ROOT}/restocks`;
const WINDOW_PATH = `${ROOT}/restockWindowDays`;
const DEFAULT_WINDOW_DAYS = 40;
const MAX_WINDOW_DAYS = 120;
const DAY_MS = 86_400_000;
// (3 hours: a receive scanned either side of a lunch break is still one receive — architect review.)
const GROUP_GAP_MS = 3 * 60 * 60 * 1000;
// A receive more than a day after the product was uploaded is a RESTOCK (the
// product was received again). The upload's own receive, and one the next
// morning to finish the size run, are part of the new arrival.
const RESTOCK_AFTER_MS = DAY_MS;
// Records older than this are pruned from the time index (they are re-derivable).
const PRUNE_DAYS = MAX_WINDOW_DAYS + 10;
const CENTRAL = "central";
const PID_RE = /^p\d{10,}$/;

/** The receiving size key — the same encoding as the stock cells (social-select stockSizeKey). Pure. */
function sizeKeyOf(size) {
  if (size == null || size === "" || size === "Free Size") return "_";
  return String(size).replace(/[.#$[\]/\s]/g, "_");
}

/** The upload time from the product id ("p" + creation ms), or null. Pure. */
function uploadedAtOf(pid) {
  const m = /^p(\d{10,})$/.exec(String(pid || ""));
  return m ? Number(m[1]) : null;
}

/** The window in days from the stored value: a whole number 1..MAX, else the default. Pure. */
function windowDaysOf(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_WINDOW_DAYS) : DEFAULT_WINDOW_DAYS;
}
const windowStartMs = (nowMs, days) => nowMs - windowDaysOf(days) * DAY_MS;
/** The time index key of a receive. 13-digit ms keeps the keys in time order. Pure. */
const indexKey = (firstAt, pid) => `t${String(Math.floor(firstAt)).padStart(13, "0")}_${pid}`;
const indexKeyAt = (ms) => `t${String(Math.floor(Math.max(ms, 0))).padStart(13, "0")}`;

/**
 * Is this movement a receive at Central? → { pid, at, seen, size, qty } | null. Pure.
 * at    the receive's own time (the movement's ts) — the order of the lists
 * seen  the SERVER's time it was recorded (seenMs: the trigger's clock; else the
 *       movement's appliedAt) — compared with a Hide's serverNowMs stamp, so a
 *       device clock running fast can never outlive a Hide (architect review).
 */
function receiveOf(mv, seenMs = null) {
  if (!mv || typeof mv !== "object") return null;
  if (mv.type !== "received" || mv.to !== CENTRAL) return null;
  const pid = String(mv.productId || "");
  if (!PID_RE.test(pid)) return null;
  const qty = Number(mv.qty);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const at = Date.parse(mv.ts) || Date.parse(mv.appliedAt) || Number(mv.by && mv.by.atMs) || NaN;
  if (!Number.isFinite(at) || at <= 0) return null;
  const seen = Number(seenMs) > 0 ? Number(seenMs) : (Date.parse(mv.appliedAt) || at);
  return { pid, at, seen, size: mv.size == null ? "" : String(mv.size), qty };
}

/**
 * The record after one receive movement, or undefined when it changes nothing
 * (already counted, or a movement older than the receive on record). Pure.
 */
function mergeReceive(rec, mvId, r) {
  const id = String(mvId || "");
  if (!id || !r) return undefined;
  const k = sizeKeyOf(r.size);
  const up = uploadedAtOf(r.pid);
  const seen = Number(r.seen) || r.at;
  // Received again: a day after the upload, or a day after the previous receive on record.
  const again = (first, prevAt) => (up !== null && first - up > RESTOCK_AFTER_MS) || (Number(prevAt) > 0 && first - Number(prevAt) > RESTOCK_AFTER_MS);
  const fresh = () => {
    const prevAt = rec && Number(rec.at) > 0 ? Number(rec.at) : null;
    return {
      pid: r.pid, firstAt: r.at, at: r.at, seenAt: seen, firstSeenAt: seen,
      sizes: { [k]: { size: r.size, qty: r.qty } }, units: r.qty,
      restock: again(r.at, prevAt), ...(prevAt ? { prevAt } : {}),
      rev: ((rec && Number(rec.rev)) || 0) + 1, mv: { [id]: true },
      key: indexKey(r.at, r.pid),
    };
  };
  if (!rec || typeof rec !== "object" || !Number.isFinite(Number(rec.at))) return fresh();
  if (rec.mv && rec.mv[id]) return undefined;
  const firstAt = Number(rec.firstAt) || Number(rec.at);
  const lastAt = Number(rec.at);
  if (r.at > lastAt + GROUP_GAP_MS) return fresh();                 // a new receive
  if (r.at < firstAt - GROUP_GAP_MS) return undefined;              // part of an older receive
  const sizes = { ...(rec.sizes || {}) };
  sizes[k] = { size: r.size, qty: (Number(sizes[k] && sizes[k].qty) || 0) + r.qty };
  const first = Math.min(firstAt, r.at);
  return {
    pid: r.pid, firstAt: first, at: Math.max(lastAt, r.at), seenAt: Math.max(Number(rec.seenAt) || 0, seen), sizes,
    // The FIRST time the server saw this receive: it never moves as more sizes are scanned (settledFrom).
    firstSeenAt: Math.min(Number(rec.firstSeenAt) || Number(rec.seenAt) || seen, seen),
    units: (Number(rec.units) || 0) + r.qty,
    restock: again(first, rec.prevAt), ...(Number(rec.prevAt) > 0 ? { prevAt: Number(rec.prevAt) } : {}),
    rev: (Number(rec.rev) || 0) + 1, mv: { ...(rec.mv || {}), [id]: true },
    key: indexKey(first, r.pid),
  };
}

const sizeRank = (s) => {
  const order = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL"];
  const u = String(s).toUpperCase();
  const i = order.indexOf(u);
  if (i >= 0) return 1000 + i;
  const n = parseFloat(u);
  return Number.isFinite(n) ? n : 5000;
};
/** "8: 2, 9: 3" — the sizes of one receive, smallest first. "One size: 4" for a one-size product. Pure. */
function sizesText(rec) {
  const rows = Object.values((rec && rec.sizes) || {}).filter((x) => x && Number(x.qty) > 0);
  rows.sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || String(a.size).localeCompare(String(b.size)));
  return rows.map((x) => `${x.size === "" || x.size === "_" ? "One size" : x.size}: ${Number(x.qty)}`).join(", ");
}

/** The fields a list row carries about a receive (no movement ids). Pure. */
function receiveView(rec, centralUnits = null) {
  if (!rec) return null;
  return {
    at: Number(rec.firstAt) || Number(rec.at) || null, lastAt: Number(rec.at) || null, seenAt: Number(rec.seenAt) || null,
    sizes: sizesText(rec), units: Number(rec.units) || 0, restock: rec.restock === true,
    ...(centralUnits === null || centralUnits === undefined ? {} : { central: centralUnits }),
  };
}

/**
 * When a receive counts from, for "was it approved since?" (S44, architect review): the receive's own time comes
 * from the DEVICE that scanned it, an approval's from the server — a tablet running fast would date the receive
 * after every approval, for ever. Never later than the server FIRST saw it (firstSeenAt — it does not move when
 * another size of the same receive is scanned; older records hold only seenAt). Pure.
 */
function settledFrom(rec) {
  const first = Number(rec && rec.firstAt) || 0;
  const seen = Number(rec && rec.firstSeenAt) || Number(rec && rec.seenAt) || 0;
  return seen > 0 ? Math.min(first, seen) : first;
}

/** Units on hand in one product's cells ({ sizeKey: { qty } }), negatives as 0. Pure. */
function unitsIn(cells) {
  return Object.entries(cells || {}).reduce((t, [k, c]) => (k === "_meta" ? t : t + Math.max(Number(c && c.qty) || 0, 0)), 0);
}

// ── the database side ────────────────────────────────────────────────────────
const val = async (db, path) => (await db.ref(path).once("value")).val();

const windowCache = new WeakMap(); // db → { at, days }
const WINDOW_TTL_MS = 60 * 1000;
/** The window in days (settings/restockWindowDays), cached a minute per instance. */
async function readWindowDays(db, nowMs = Date.now()) {
  const hit = windowCache.get(db);
  if (hit && nowMs - hit.at < WINDOW_TTL_MS) return hit.days;
  let days = DEFAULT_WINDOW_DAYS;
  try { days = windowDaysOf(await val(db, WINDOW_PATH)); } catch (e) { console.error(`restock: window not read — ${e.message}`); }
  windowCache.set(db, { at: nowMs, days });
  return days;
}

/**
 * Record one receive movement. → { rec, changed } (rec: the record after it;
 * null when the movement is not a receive at Central).
 */
async function recordReceive(db, mvId, mv, seenMs = null) {
  const r = receiveOf(mv, seenMs);
  if (!r) return { rec: null, changed: false };
  let prevKey = null;
  let wrote = false;
  const res = await db.ref(`${LAST}/${r.pid}`).transaction((cur) => {
    prevKey = cur && cur.key ? cur.key : null;
    const next = mergeReceive(cur, mvId, r);
    wrote = next !== undefined;
    return next === undefined ? undefined : next;
  });
  const rec = res && res.snapshot ? res.snapshot.val() : null;
  if (!rec || !rec.key) return { rec, changed: false };
  // The time index follows the record — ALWAYS reconciled, not only when this movement changed it, so a
  // run that died after the record committed is repaired by the next delivery or the backfill. The newer
  // revision wins whatever order two triggers finish in. The copy leaves out the movement ids (readers
  // never use them).
  const { mv: _ids, ...lean } = rec;
  await db.ref(`${INDEX}/${rec.key}`).transaction((cur) => (!cur || (Number(cur.rev) || 0) < (Number(lean.rev) || 0) ? lean : undefined));
  if (res.committed && wrote) {
    if (prevKey && prevKey !== rec.key) {
      // (null first: the SDK's first call passes null even when the entry exists — the cold-cache trap.)
      await db.ref(`${INDEX}/${prevKey}`).transaction((cur) => (!cur ? null : cur.pid === r.pid && (Number(cur.rev) || 0) < rec.rev ? null : undefined));
    }
  }
  return { rec, changed: res.committed && wrote };
}

/** Prune index entries older than PRUNE_DAYS (bounded: by key, at most `limit`). → number pruned */
async function prune(db, nowMs = Date.now(), limit = 50) {
  const snap = await db.ref(INDEX).orderByKey().endAt(indexKeyAt(nowMs - PRUNE_DAYS * DAY_MS)).limitToFirst(limit).once("value");
  const old = snap.val() || {};
  const keys = Object.keys(old);
  for (const k of keys) {
    const pid = old[k] && old[k].pid;
    await db.ref(`${INDEX}/${k}`).remove();
    if (pid && PID_RE.test(pid)) await db.ref(`${LAST}/${pid}`).transaction((cur) => (!cur ? null : cur.key === k ? null : undefined));
  }
  return keys.length;
}

const recentCache = new WeakMap(); // db → { at, days, map }
const RECENT_TTL_MS = 60 * 1000;
const RECENT_CEILING = 6000;
/**
 * Every product received at Central in the window: Map pid → record, newest
 * receive first. Read by key from the window's start (never a whole node),
 * cached a minute per instance.
 */
async function recentReceives(db, nowMs = Date.now(), { fresh = false } = {}) {
  const days = await readWindowDays(db, nowMs);
  const hit = recentCache.get(db);
  if (!fresh && hit && hit.days === days && nowMs - hit.at < RECENT_TTL_MS) return hit.map;
  const snap = await db.ref(INDEX).orderByKey().startAt(indexKeyAt(windowStartMs(nowMs, days))).limitToLast(RECENT_CEILING).once("value");
  const rows = Object.values(snap.val() || {}).filter((x) => x && PID_RE.test(String(x.pid || "")) && Number(x.firstAt) > 0);
  rows.sort((a, b) => Number(b.firstAt) - Number(a.firstAt));
  const map = new Map();
  for (const x of rows) if (!map.has(x.pid)) map.set(x.pid, x);
  recentCache.set(db, { at: nowMs, days, map });
  return map;
}
/** Is this time inside the window? */
async function inWindow(db, atMs, nowMs = Date.now()) {
  const days = await readWindowDays(db, nowMs);
  return Number(atMs) >= windowStartMs(nowMs, days);
}

module.exports = {
  ROOT, LAST, INDEX, WINDOW_PATH, DEFAULT_WINDOW_DAYS, MAX_WINDOW_DAYS, DAY_MS, GROUP_GAP_MS, RESTOCK_AFTER_MS, PRUNE_DAYS, CENTRAL,
  sizeKeyOf, uploadedAtOf, windowDaysOf, windowStartMs, indexKey, indexKeyAt, receiveOf, mergeReceive, sizesText, receiveView, settledFrom, unitsIn,
  readWindowDays, recordReceive, prune, recentReceives, inWindow,
};

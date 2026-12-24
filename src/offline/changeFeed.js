// ─── OFFLINE MIRROR — reading /mirror_changes ────────────────────────────────
//
// After a device's one setup download, THIS is how eighteen of the twenty
// mirrored nodes stay true. A Cloud Function appends a pointer record for every
// write (functions/mirrorChanges/), and this reads them forward from a stored
// cursor:
//
//     /mirror_changes/{pushKey} = { n: "<node>", k: "<row key>", t: <ms> }
//
// Push keys sort as time, so `orderByKey().startAfter(cursor)` is a complete
// forward feed needing no index. For each record the row's ONE child is
// re-read and upserted; a child that reads back null was deleted upstream and
// is deleted locally.
//
// ── THE FOUR THINGS THIS FILE IS CAREFUL ABOUT ──────────────────────────────
//
// 1. A PAGE COMMITS WITH ITS CURSOR, OR NOT AT ALL. The rows and the cursor
//    advance in one IndexedDB transaction (db.putPage). An interruption
//    anywhere re-reads that page next time, and an upsert makes the overlap
//    free. The alternative — cursor first, rows after — loses a change for
//    ever on a reload, silently.
//
// 2. COALESCING. A refill run writes hundreds of rows in a burst, and the same
//    row is often written several times in one page. Re-reading a child once
//    per RECORD would multiply the traffic this exists to remove, so records
//    are collapsed to a SET of (node, row) before anything is fetched. The
//    burst then costs one read per distinct row.
//
// 3. A CURSOR THAT HAS FALLEN OFF THE BACK OF RETENTION IS NOT RESUMABLE, and
//    must not pretend to be. The server keeps thirty days; a device whose
//    cursor is older than that may have missed records that no longer exist.
//    It raises CursorExpiredError, the leg records a failure, and the setup
//    download runs again for that leg. This is the ONLY route back to a whole-
//    node read after setup, and it is deliberate and visible.
//
// 4. A FAILED ROW READ DOES NOT ADVANCE THE CURSOR PAST IT. If any row in a
//    page cannot be fetched the whole page is abandoned — cursor unmoved — so
//    the next pass tries again. Advancing over a row we could not read would
//    leave the local copy permanently wrong about it with nothing to say so.
//
// ── WHAT THIS FILE DOES NOT DO ──────────────────────────────────────────────
// It never reads a whole node. It never deletes local rows because a read came
// back short. It has no cadence of its own — the engine calls it.

import { LEG_BY_NODE, rowPath, storeKey, rowKeySegments } from "./nodes";
import { isCanonicalLocationId } from "./locationIds";
import { pageEntries, maxKey, compareKeys } from "./rtdbOrder";
import { noteTouched } from "./censusJournal";
import { getLegHealth, healthKey, heldRows, claimLoweredBy } from "./health";
import { MirrorWriteFencedError } from "./db";

export const CHANGES_ROOT = "mirror_changes";
export const COUNTS_ROOT = "mirror_counts";

// Must equal CHANGE_RETENTION_MS in functions/mirrorChanges/legs.cjs. Pinned by
// __tests__/changeLegsMatch.test.js, which reads both files.
export const CHANGE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// How much of the retention window a cursor must stay inside. A cursor at 29
// days is technically still resumable, but a device that is about to take a
// 104 MB download should not discover it needs one in the middle of a trading
// day. The margin turns the wall into a slope.
export const CURSOR_SAFETY_MS = 24 * 60 * 60 * 1000;

export const FEED_CURSOR_META = "feedCursor.changes";

// Records per page. Small enough that a page commits quickly on a tablet,
// large enough that a burst of several hundred writes clears in a pass or two.
export const CHANGE_PAGE_SIZE = 500;

// Distinct rows fetched at once. The cost of a child read is round-trip
// latency, not bytes, so a handful in parallel cuts wall-clock by about that
// factor without saturating anything.
export const ROW_CONCURRENCY = 8;

const PUSH_CHARS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";

// The epoch milliseconds a push key encodes, from its first 8 characters. The
// inverse of pushKeyForMs in insightsLogRange.js and in the functions' lib.cjs;
// all three are pinned against each other.
export function msFromPushKey(key) {
  if (typeof key !== "string" || key.length < 8) return null;
  let n = 0;
  for (let i = 0; i < 8; i += 1) {
    const d = PUSH_CHARS.indexOf(key[i]);
    if (d < 0) return null;
    n = n * 64 + d;
  }
  return n;
}

export class CursorExpiredError extends Error {
  constructor(cursor, cursorMs, nowMs) {
    const days = Number.isFinite(cursorMs) ? Math.round((nowMs - cursorMs) / 86400000) : null;
    super(
      `offline mirror: the change cursor "${cursor}" is ${days ?? "an unknown number of"} days old, ` +
      "past the 30 days of change records the server keeps. Changes may have been swept that this " +
      "device never saw, so the feed CANNOT be resumed — the affected legs must download again.",
    );
    this.name = "CursorExpiredError";
    this.cursor = cursor;
    this.cursorMs = cursorMs;
  }
}

// ─── A PHONE TOO FAR BEHIND REBUILDS INSTEAD OF WALKING THE LOG (20 Dec 2026) ─
// WHY PHONES GET STUCK (measured on mirror_devices, 20 Dec): the log grows by
// ~25,000 records a day (peaks of 3,700 in half an hour) and a phone drains it
// only while the app is in the foreground. A desktop drained 16 hours in 160 s
// (125 records/s); Junid's installed iPhone moved 30 Nov -> 2 Dec in about half
// an hour open. 20 days is ~500,000 records: hours of FOREGROUND time a phone in
// a pocket never gets, while the log grows on. Some phones also time out on the
// 500-record key page (Ayob's iPhone: OfflineTimeoutError, 8 s) and then retry
// the same page.
// THE RULE (last resort, never for a healthy phone):
//   - the first record waiting is older than 3 days: walking it costs more
//     foreground time than a rebuild takes in the background -> rebuild;
//   - older than 1 day AND losing ground: over 10 passes / 10 minutes open the
//     position gained less than an hour on the clock (no progress) -> rebuild.
// A rebuild raises the same wall as an expired cursor (sync.js): every
// change-fed leg downloads again (about 100 MB, once) and the feed restarts at
// the head of the log. Meanwhile the screens read live (servingDecision.js).
// At most once a day per phone, so it can never loop; on mobile data (where the
// browser says so) only past 7 days.
export const REBUILD_FAR_MS = 3 * 24 * 60 * 60 * 1000;
export const REBUILD_WATCH_FROM_MS = 24 * 60 * 60 * 1000;
export const REBUILD_NO_PROGRESS_PASSES = 10;
export const REBUILD_CELLULAR_ONLY_PAST_MS = 7 * 24 * 60 * 60 * 1000;
export const REBUILD_GUARD_KEY = "marathon-store.offlineMirror.farBehindRebuildAt";
export const REBUILD_WATCH_KEY = "marathon-store.offlineMirror.farBehindWatch";
export const REBUILD_GUARD_MS = 24 * 60 * 60 * 1000;

export class FeedFarBehindError extends CursorExpiredError {
  constructor(cursor, firstMs, nowMs, why = "far") {
    super(cursor, firstMs, nowMs);
    this.name = "FeedFarBehindError";
    this.why = why;
    this.message = `offline mirror: this copy is ${Math.round((nowMs - firstMs) / 3600000)} hours behind the change feed (${why}); ` +
      "it is rebuilt from the server instead of walking the whole backlog.";
  }
}

const ls = () => { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } };
const onMobileData = () => { try { return typeof navigator !== "undefined" && navigator.connection?.type === "cellular"; } catch { return false; } };

/**
 * Pure: should this phone rebuild? `watch` = what the previous passes left
 * ({ ms, at, lastAt, passes }); returns { rebuild, why, watch }.
 *
 * "No progress" means the phone is LOSING GROUND: over at least 10 distinct
 * passes and 10 minutes of the app being open, the position in the log moved
 * less than an hour more than the clock did. (A healthy phone walks 100x
 * faster than the log grows.) A pause of more than 30 minutes between passes
 * (app closed, phone asleep) restarts the count: time the app was not running
 * is not time it failed to progress.
 */
export const REBUILD_WATCH_PASS_GAP_MS = 45 * 1000;
export const REBUILD_WATCH_PAUSE_MS = 30 * 60 * 1000;
export const REBUILD_WATCH_MIN_MS = 10 * 60 * 1000;
export const REBUILD_WATCH_MIN_GAIN_MS = 60 * 60 * 1000;
export function farBehindDecision({ firstMs, nowMs, watch, cellular = false }) {
  const age = nowMs - firstMs;
  if (!(age > REBUILD_WATCH_FROM_MS)) return { rebuild: false, why: null, watch: null };
  if (age > REBUILD_FAR_MS) {
    return { rebuild: !cellular || age > REBUILD_CELLULAR_ONLY_PAST_MS, why: "far", watch: null };
  }
  const fresh = { ms: firstMs, at: nowMs, lastAt: nowMs, passes: 1 };
  const w = watch && Number.isFinite(watch.ms) && Number.isFinite(watch.at) && firstMs >= watch.ms
    && nowMs - watch.lastAt <= REBUILD_WATCH_PAUSE_MS ? watch : null;
  if (!w) return { rebuild: false, why: null, watch: fresh };
  // The page loop calls this once per PAGE; a pass is up to 4 pages, so count a pass only when time has moved on.
  const passes = w.passes + (nowMs - w.lastAt >= REBUILD_WATCH_PASS_GAP_MS ? 1 : 0);
  const lastAt = passes > w.passes ? nowMs : w.lastAt;
  const next = { ms: w.ms, at: w.at, lastAt, passes };
  if (passes >= REBUILD_NO_PROGRESS_PASSES && nowMs - w.at >= REBUILD_WATCH_MIN_MS) {
    const gained = (firstMs - w.ms) - (nowMs - w.at);   // log time walked, beyond what the clock added
    if (gained < REBUILD_WATCH_MIN_GAIN_MS) return { rebuild: !cellular, why: "no-progress", watch: null };
    return { rebuild: false, why: null, watch: fresh };   // it is catching up: start counting again
  }
  return { rebuild: false, why: null, watch: next };
}

const defaultRebuildGuard = {
  allowed: (nowMs) => {
    const st = ls(); if (!st) return false;
    try { return nowMs - (Number(st.getItem(REBUILD_GUARD_KEY)) || 0) > REBUILD_GUARD_MS; } catch { return false; }
  },
  mark: (nowMs) => { try { ls()?.setItem(REBUILD_GUARD_KEY, String(nowMs)); } catch { /* no storage: never rebuilds */ } },
  readWatch: () => { try { return JSON.parse(ls()?.getItem(REBUILD_WATCH_KEY) || "null"); } catch { return null; } },
  writeWatch: (w) => { try { if (w) ls()?.setItem(REBUILD_WATCH_KEY, JSON.stringify(w)); else ls()?.removeItem(REBUILD_WATCH_KEY); } catch { /* ignore */ } },
  cellular: onMobileData,
};

/**
 * Is a stored cursor still inside the window the server retains?
 *
 * A cursor with no encodable time is treated as expired: it is either corrupt
 * or from a key format this build does not understand, and in both cases
 * resuming from it would skip an unknown amount. The honest answer is to
 * download again.
 */
export function cursorIsResumable(cursor, nowMs, {
  retentionMs = CHANGE_RETENTION_MS, safetyMs = CURSOR_SAFETY_MS,
} = {}) {
  if (cursor === null || cursor === undefined) return true;   // nothing consumed yet
  const ms = msFromPushKey(cursor);
  if (!Number.isFinite(ms)) return false;
  return ms >= nowMs - retentionMs + safetyMs;
}

/**
 * Collapse a page of change records to the distinct rows it touches.
 *
 * Returns [{ leg, key }], in first-seen order, and drops:
 *   - records naming a node this build does not mirror (a leg added on the
 *     server before a device has the bundle that reads it — harmless, and the
 *     census will not be checking it either),
 *   - /stock rows naming a location this app does not know. Storing one under
 *     a guessed path is exactly the failure locationIds.js exists to refuse.
 *
 * `skipped` names what was dropped and why, so a pass can record it rather
 * than discard it silently.
 */
// ── A ROW THIS ACCOUNT MAY NOT READ ─────────────────────────────────────────
// /orders is readable by a SHOP-BOUND account (users/{uid}/destShop) only
// through a destShop query, so its per-row re-read here is refused. That used
// to reject the whole page — "a failed row read abandons the page" — so the
// cursor never moved and every change-fed leg on a Marathon PE or Pine tablet
// silently stopped updating while it went on being served. (Fleet, 2026-09-21.)
// A refusal is not a failure to retry: the row is skipped, named, and the rest
// of the page is applied. It is never read as a DELETE.
export const isPermissionDenied = (err) =>
  /permission[_ ]denied/i.test(`${err?.code ?? ""} ${err?.message ?? ""}`);
const NOT_PERMITTED = Symbol("not-permitted");

// Thrown when a page's rows were read under conditions that no longer hold
// (the signed-in account's scope changed mid-page). Nothing is written and
// the cursor does not move: the next pass reads the same page again.
//
// `committed` — what an EARLIER store of the same page had already written when
// a later one was fenced: { applied, deleted, paths }. The cursor has not
// moved (it rides the last store), but those rows ARE on disk, and the
// readers of them must hear so.
export class FeedPageAbandonedError extends Error {
  constructor(committed = null) {
    super("offline mirror: the account changed while a change page was being read; nothing more was applied");
    this.name = "FeedPageAbandonedError";
    this.committed = committed ?? { applied: 0, deleted: 0, paths: [] };
  }
}

// Thrown when a change page does not move the cursor forward. sync.js counts
// these and benches the feed after LEG_MAX_ATTEMPTS — see runPass.
export class FeedCursorStuckError extends Error {
  constructor(cursor) {
    super(`offline mirror: the change feed cannot advance past "${cursor}"`);
    this.name = "FeedCursorStuckError";
  }
}

export function rowsFromChangePage(page) {
  const seen = new Set();
  const rows = [];
  const skipped = [];
  for (const [changeKey, rec] of pageEntries(page, { keepNull: true })) {
    if (!rec || typeof rec !== "object") { skipped.push({ changeKey, why: "malformed" }); continue; }
    const leg = LEG_BY_NODE[rec.n];
    if (!leg) { skipped.push({ changeKey, why: "unknown-node", node: rec.n }); continue; }
    const key = typeof rec.k === "string" ? rec.k : null;
    if (key === null) { skipped.push({ changeKey, why: "no-row-key", node: rec.n }); continue; }
    if (leg.depth > 0 && key === "") { skipped.push({ changeKey, why: "no-row-key", node: rec.n }); continue; }
    if (leg.name === "stock") {
      const [loc] = rowKeySegments(key);
      // STRICTLY canonical, not "canonicalisable". A change record carries the
      // RTDB key verbatim, and /stock's keys ARE the canonical ids — so a "pe"
      // here means something has written /stock/pe, the very path the POS
      // mirror read for weeks and got nothing from. Translating it to
      // marathon-pe would file those cells over the real ones. It is skipped
      // and named instead.
      if (!isCanonicalLocationId(loc)) {
        skipped.push({ changeKey, why: "unknown-location", node: rec.n, location: loc });
        continue;
      }
    }
    const dedupe = `${leg.name}\u0000${key}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    rows.push({ leg, key });
  }
  return { rows, skipped };
}

// Run `fn` over `items` with at most `limit` in flight. Order of results
// matches order of items; the first rejection rejects the whole batch, which
// is what "a failed row read abandons the page" rests on.
export async function mapWithLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  let failed = false; // one has failed: the result is thrown away, so nothing more is read for it
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = next;
      next += 1;
      if (i >= items.length || failed) return;
      try { out[i] = await fn(items[i], i); } catch (err) { failed = true; throw err; }
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * Read one page of the change feed and apply it.
 *
 * Returns { applied, deleted, cursor, done, skipped }. `done` is true when the
 * page came back shorter than the page size, which is the only honest
 * "caught up" signal a forward key walk has.
 *
 * NOTHING HERE TREATS A SHORT PAGE AS A REASON TO DELETE. A short page means
 * "no more records right now" and nothing else; the rows it did carry are
 * applied and the cursor advances to the last record SEEN, not to some
 * imagined end.
 */
export async function runChangeFeedPage({
  db, adapter, now = Date.now, pageSize = CHANGE_PAGE_SIZE, concurrency = ROW_CONCURRENCY,
  // Three hooks for a leg held for ONE SHOP only (legScope.js); with the
  // defaults this function is exactly what it was.
  //   readRow    how one row is read — the engine names the scope it captured
  //              when the page began, on every read;
  //   screenRow  the last look at a value before it is written: a row that is
  //              not that shop's is answered as "not there" (null);
  //   mayCommit  asked once, after every row is read and before any ROW is
  //              written: false abandons the page with the cursor unmoved.
  //              It is an early way out, not the lock —
  //   writeGuard is the lock: the guard (db.js `fenced`) each leg's rows are
  //              written under. It is checked INSIDE the transaction that
  //              writes them, so a copy whose identity changed during any
  //              await below receives nothing and the cursor does not move.
  //
  // A page abandoned either way may already have filed its journal note
  // (noteTouched, below). That is the same case as any page that fails after
  // the note — read again and counted twice, which only ever WIDENS a census
  // allowance — and is why the note is written first.
  readRow = (leg, key) => adapter.readPath(rowPath(leg, key)),
  screenRow = (leg, value) => value,
  mayCommit = () => true,
  writeGuard = () => null,
  rebuildGuard = defaultRebuildGuard,
  // Where the page of records comes from: the shared socket, or feedRest.js.
  readPage = (path, opts) => adapter.readKeyPage(path, opts),
}) {
  const cursor = (await db.getMeta(FEED_CURSOR_META)) ?? null;
  const nowMs = now();
  if (!cursorIsResumable(cursor, nowMs)) {
    throw new CursorExpiredError(cursor, msFromPushKey(cursor), nowMs);
  }

  const page = await readPage(CHANGES_ROOT, { after: cursor, limit: pageSize });
  const changeKeys = pageEntries(page).map(([k]) => k);
  if (changeKeys.length === 0) {
    // `paths` on EVERY return, including this one. It is the commonest return
    // there is — most passes have nothing new — and a caller spreading it
    // threw a TypeError on every quiet pass, which took the whole feed step
    // down with it. Caught by the self-repair test, which was the first thing
    // to read a report from a pass that found no changes.
    return { applied: 0, deleted: 0, cursor, done: true, skipped: [], paths: [] };
  }
  // Key order, not object order. The cursor must be the LARGEST key in the
  // page by RTDB ordering, and that is a property to establish rather than
  // inherit — "the last entry" is how the #624 fleet loop happened. See
  // rtdbOrder.js.
  // The first record waiting is more than a day old: this phone may be too far
  // behind to walk. Decide (once a day at most, see REBUILD_* above).
  {
    const firstMs = Math.min(...changeKeys.map((k) => msFromPushKey(k)).filter(Number.isFinite));
    if (Number.isFinite(firstMs)) {
      const d = farBehindDecision({ firstMs, nowMs, watch: rebuildGuard.readWatch?.() ?? null, cellular: rebuildGuard.cellular?.() ?? false });
      rebuildGuard.writeWatch?.(d.watch);
      if (d.rebuild && rebuildGuard.allowed(nowMs)) {
        rebuildGuard.mark(nowMs);
        rebuildGuard.writeWatch?.(null);
        throw new FeedFarBehindError(cursor, firstMs, nowMs, d.why);
      }
    }
  }
  const lastKey = maxKey(changeKeys);
  // A page that does not move the cursor forward would be read again on every
  // pass, four times a pass, for ever. Thrown, and sync.js backs the feed off
  // and benches it after LEG_MAX_ATTEMPTS.
  if (cursor !== null && compareKeys(lastKey, cursor) <= 0) {
    throw new FeedCursorStuckError(cursor);
  }

  const { rows, skipped } = rowsFromChangePage(page);

  // Every row's current value, fetched once each however many records named
  // it. A rejection here abandons the page WITHOUT moving the cursor.
  const values = await mapWithLimit(rows, concurrency, ({ leg, key }) =>
    // ONE SLOW ROW IS ASKED FOR AGAIN before it costs the whole page (S89, 17 Dec 2026).
    Promise.resolve().then(() => readRow(leg, key)).catch((err) => {
      if (isPermissionDenied(err)) throw err;
      return readRow(leg, key);
    }).then((value) => screenRow(leg, value), (err) => {
      if (isPermissionDenied(err)) return NOT_PERMITTED;
      throw err;
    }));
  if (!mayCommit()) throw new FeedPageAbandonedError();

  // WHAT THIS PAGE ADDED AND REMOVED, FILED BEFORE IT COMMITS. The census
  // check widens its allowance by the rows the feed has added to or removed
  // from a leg since the census was taken (censusJournal.js) — and ONLY those.
  // An edit to a row the device already holds does not change how many rows
  // there are, and counting it would let a busy day's edits hide a leg that
  // had really lost rows. So each row is asked: was it held before this page?
  //
  // Written first on purpose: a page that fails after this is read again and
  // counted twice, which widens an allowance; written after, a crash in
  // between would lose the count and the census would call real churn a drift.
  const membership = [];
  // leg -> rows this page removes from, and adds to, what the device holds.
  const netByLeg = new Map();
  {
    const byStoreKeys = new Map();
    for (let i = 0; i < rows.length; i += 1) {
      if (values[i] === NOT_PERMITTED) continue;
      const { leg, key } = rows[i];
      const list = byStoreKeys.get(leg.store) ?? [];
      list.push(storeKey(leg, key));
      byStoreKeys.set(leg.store, list);
    }
    const heldBy = new Map();
    for (const [store, keys] of byStoreKeys) heldBy.set(store, await db.heldKeys(store, keys));
    for (let i = 0; i < rows.length; i += 1) {
      const value = values[i];
      if (value === NOT_PERMITTED) continue;
      const { leg, key } = rows[i];
      const wasHeld = heldBy.get(leg.store).has(storeKey(leg, key));
      const isHeld = !(value === null || value === undefined);
      if (wasHeld !== isHeld) {
        membership.push(rows[i]);
        const net = netByLeg.get(leg.name) ?? { removed: 0, added: 0 };
        if (wasHeld) net.removed += 1; else net.added += 1;
        netByLeg.set(leg.name, net);
      }
    }
  }
  await noteTouched(db, { cursor, lastKey, rows: membership, now });

  // Group by object store so each store commits its rows and the shared cursor
  // in one transaction.
  const byStore = new Map();
  const appliedRows = [];
  for (let i = 0; i < rows.length; i += 1) {
    const { leg, key } = rows[i];
    const value = values[i];
    if (value === NOT_PERMITTED) {
      skipped.push({ why: "not-permitted", node: leg.node, leg: leg.name, key });
      continue;
    }
    appliedRows.push(rows[i]);
    const bucket = byStore.get(leg.store) ?? { records: [], deleteKeys: [], legs: new Set(), guard: null };
    bucket.legs.add(leg.name);
    bucket.guard = bucket.guard ?? writeGuard(leg) ?? null;
    const k = storeKey(leg, key);
    if (value === null || value === undefined) {
      bucket.deleteKeys.push(k);
    } else bucket.records.push({ key: k, value });
    byStore.set(leg.store, bucket);
  }

  // A DELETE THE FEED APPLIES LOWERS WHAT THE LEG CLAIMS TO HOLD, in the same
  // transaction as the delete — see health.claimLoweredBy for the leg that
  // stopped being served without it.
  for (const bucket of byStore.values()) {
    bucket.healthEntries = {};
    for (const legName of bucket.legs) {
      const net = netByLeg.get(legName);
      if (!net || net.removed === 0) continue;
      const lowered = claimLoweredBy(await getLegHealth(db, legName), {
        held: await heldRows(db, legName), removed: net.removed, added: net.added,
      });
      if (lowered) bucket.healthEntries[healthKey(legName)] = lowered;
    }
  }

  let applied = 0;
  let deleted = 0;
  const stores = [...byStore.entries()];
  for (let i = 0; i < stores.length; i += 1) {
    const [store, bucket] = stores[i];
    // THE CURSOR RIDES THE LAST STORE'S TRANSACTION, not the first. If a later
    // store's write fails, the cursor has not moved and the whole page is
    // retried; if it rode the first, everything after a mid-page failure would
    // be skipped for ever.
    const isLast = i === stores.length - 1;
    try {
      await db.putPage(store, bucket.records, {
        deleteKeys: bucket.deleteKeys,
        metaEntries: bucket.healthEntries,
        guard: bucket.guard,
        ...(isLast ? {
          cursorKey: FEED_CURSOR_META, cursorValue: lastKey,
          isAfter: (next, prev) => prev === null || prev === undefined || compareKeys(next, prev) > 0,
        } : {}),
      });
    } catch (err) {
      // The copy stopped being the one these rows were read for. Nothing of
      // this store was written and the cursor (which rides the last store)
      // has not moved: the page is read again, for whoever is signed in then.
      if (err instanceof MirrorWriteFencedError) {
        const done = new Set(stores.slice(0, i).map(([name]) => name));
        throw new FeedPageAbandonedError({
          applied, deleted,
          paths: appliedRows.filter(({ leg }) => done.has(leg.store)).map(({ leg, key }) => rowPath(leg, key)),
        });
      }
      throw err;
    }
    applied += bucket.records.length;
    deleted += bucket.deleteKeys.length;
  }
  // A page of records that ALL got skipped touches no store, so nothing above
  // moved the cursor and the next pass would read the same page for ever.
  if (stores.length === 0) {
    await db.setMeta(FEED_CURSOR_META, lastKey);
  }

  return {
    applied, deleted, cursor: lastKey, done: changeKeys.length < pageSize, skipped,
    // The RTDB paths this page brought up to date. The pending-write echo is
    // dropped for them (pendingWrites.confirmPending): the feed has now
    // carried the same fact, so keeping the echo past this point is how it
    // would start hiding somebody else's later change.
    paths: appliedRows.map(({ leg, key }) => rowPath(leg, key)),
  };
}

/**
 * The cursor a device that has just finished its setup download should start
 * from: the newest change record at the moment the download began.
 *
 * WHY THE MOMENT IT BEGAN AND NOT THE MOMENT IT FINISHED. A 104 MB download
 * takes minutes, and anything written during it may or may not be in what was
 * read. Starting from the newest record at the START means those writes are
 * replayed — an upsert of a value already correct, which costs one read — and
 * starting from the end means they are skipped, which is silent and permanent.
 * Re-read what you might already have; never skip what you might not.
 */
export async function changeCursorAtSetupStart({ adapter }) {
  // An EMPTY log is a real state — a fresh database, or a quiet thirty days —
  // and the honest cursor for it is null, meaning "consume everything from the
  // beginning". It is NOT a reason to fail.
  return (await adapter.lastKey(CHANGES_ROOT)) ?? null;
}

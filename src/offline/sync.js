// ─── OFFLINE MIRROR — the sync engine ────────────────────────────────────────
//
// Keeps the IndexedDB mirror (db.js) current from RTDB. Framework-free and
// fully injected — `adapter` is the transport (rtdbAdapter.js in production,
// a fake tree in tests), timers and clock likewise. That is the insightsLogStore
// precedent in this repo and the sync.js precedent on the tills.
//
// ── THE ONE RULE ────────────────────────────────────────────────────────────
//
// A node is read WHOLE exactly once per device, during setup. After that it is
// never read whole again. Everything below exists to make that true and to
// make it SAFE, which are different problems.
//
// ── TWO KINDS OF LEG ────────────────────────────────────────────────────────
//
// SNAPSHOT legs (eighteen of them) are read whole at setup, staged page by
// page so an interruption costs the pages not yet fetched rather than the ones
// already in hand, validated, and swapped over the live copy in ONE
// transaction. Afterwards they are maintained entirely by /mirror_changes.
//
// APPEND-ONLY legs (/stock_movements, /insights_log — 68 MB of the 104 MB
// between them) have no snapshot at all. Their setup download and their steady
// state are THE SAME forward walk from a stored cursor; setup is that walk
// starting from nothing. A part-finished download of an append-only node is a
// correct prefix of it, so there is nothing to stage and nothing to swap.
//
// ── EMPTY IS NOT SUCCESS ────────────────────────────────────────────────────
//
// This is the failure that cost the POS mirror a shop's worth of tills. A leg
// that reads zero rows from a node that cannot legitimately be empty records a
// FAILURE — no lastSyncAt, no swap, an explicit mirror.health.<leg> naming the
// path it asked for, and a throw. /products, /stock, /locations and /users are
// such nodes. /returns_log and /restock_log genuinely can be empty and are
// exempt, by name, in CAN_BE_EMPTY below — not by accident and not by
// inference from a row count.
//
// ── A SNAPSHOT MAY NEVER SHRINK QUIETLY ─────────────────────────────────────
//
// A live till held 799 of 4,665 products and reported ok with a row count that
// matched what was on disk. Every number agreed; the SET was a truncated
// prefix. So a snapshot swap asks health.js whether the incoming count is
// smaller than what is held by more than a rounding, and REFUSES if it is —
// keeping the last good copy readable while it does.
//
// ── AND A LEG THAT SAYS IT IS FINE MUST BE CHECKED AGAINST THE SERVER ───────
//
// Every guard above is local: it compares a read against what the device
// already had. None of them can see a change record that was never written,
// which is the one way this design can drift silently. The daily census
// (/mirror_counts, written by functions/mirrorChanges) is the outside opinion.
// A leg whose local count disagrees with it beyond the leg's tolerance records
// `count-drift` and downloads again. That is the completeness check, and it is
// the reason the census is computed from the database rather than from the
// trigger stream it is checking.

//
// ── …AND NOTHING MAY DOWNLOAD A LEG AGAIN AND AGAIN ─────────────────────────
//
// The paragraph above used to end the story, and it is how the fleet read
// 23 GB on 30 Oct 2026 and 7 GB on 10 Nov. The census is a day old; the device
// is not. On a day when a node legitimately moves further than the tolerance,
// EVERY device was told its healthy copy was wrong, downloaded it again, was
// told again by the same census, and downloaded it again — every few minutes,
// until the next census at 04:15. Nothing bounded it, because every bound in
// this file counted FAILURES and each of those downloads SUCCEEDED.
//
// Four things now stand between a disagreement and a download, in this order:
//
//   1. The comparison is made FAIR. The allowance is widened by the rows the
//      change feed has carried since the census was taken (censusJournal.js),
//      and nothing is compared until the feed has caught up.
//   2. A census is acted on ONCE per leg. The census taken at 04:15 can send a
//      leg for repair one time; a copy that still disagrees with THAT census
//      afterwards is not sent again.
//   3. A disagreement is repaired by comparing KEYS and fetching the rows that
//      differ (reconcileLegKeys), where the leg's shape allows — not by
//      reading the leg.
//   4. And whatever the reason, a leg starts from its first page at most
//      LEG_DOWNLOADS_PER_DAY times in 24 hours on one device, counted where a
//      reload — and a browser deleting the database — cannot reset it
//      (downloadLedger.js).

import {
  MIRROR_LEGS, LEG_BY_NAME, isAppendOnly, rowKey, storeKey, rowPath, DOC_ROW_KEY,
} from "./nodes";
import {
  EmptyMirrorReadError, healthyMeta, failedMeta, recordLegFailed, vouchingRecord, getLegHealth, healthKey,
  shrinkVerdict, shrankInfo, heldRows, MirrorSnapshotShrankError,
} from "./health";
import {
  readStaging, appendStagingChunk, loadStagingRecords, clearStaging, stagingKeys, stagingKey,
} from "./staging";
import {
  runChangeFeedPage, changeCursorAtSetupStart, CursorExpiredError, FeedCursorStuckError,
  FeedPageAbandonedError, rowsFromChangePage, CHANGE_PAGE_SIZE,
  isPermissionDenied, mapWithLimit, msFromPushKey, ROW_CONCURRENCY,
  FEED_CURSOR_META, COUNTS_ROOT, CHANGES_ROOT,
} from "./changeFeed";
import {
  coverSince, touchedSince, pendingTouched, pushKeyPrefixForMs, TOUCHED_META, CENSUS_ACTED_META,
  CENSUS_CLOCK_MARGIN_MS,
} from "./censusJournal";
import { createDownloadLedger, MirrorDownloadBudgetError } from "./downloadLedger";
import { MirrorWriteFencedError } from "./db";
import { SCOPABLE_LEGS, SCOPED_READ_REFUSED, scopeTag, validScopeValue } from "./legScope";
import { isCanonicalLocationId } from "./locationIds";
import {
  pageEntries, maxKey, compareKeys, compareChildOrder, compareChildValues,
} from "./rtdbOrder";

export const SETUP_META_PREFIX = "setup.";
// leg -> { field, value } the rows in its store were read under (legScope.js).
export const LEG_SCOPE_META_PREFIX = "legScope.";
export const SETUP_DONE_META = "setup.done";
export const CURSOR_META = (leg) => `feedCursor.${leg}`;
export const LAST_SYNC_META = (leg) => `lastSyncAt.${leg}`;
export const CENSUS_CHECKED_META = "setup.censusCheckedAt";

// How often the census is consulted. It is written once a day; reading it more
// often than that costs a small read and answers the same question.
export const CENSUS_CHECK_MS = 6 * 60 * 60 * 1000;
// A census older than this is not evidence about today's rows. Stale counts
// must never be the reason an estate re-downloads 104 MB.
export const CENSUS_MAX_AGE_MS = 48 * 60 * 60 * 1000;

// Change-feed pages per steady-state pass. A burst clears over a few passes
// rather than monopolising one; nothing here is urgent enough to be worth
// holding the tab.
export const FEED_PAGES_PER_PASS = 4;
// After a page timed out, pages this size until the end of the log is reached:
// on a slow line a small page gets through and is kept, a big one is lost whole.
export const FEED_SMALL_PAGE = 100;
// …and this size when that timed out as well: every further timeout asks for
// less, down to a page the weakest line can carry.
export const FEED_TINY_PAGE = 25;
// After the second way in failed for any reason but time, it is not tried
// again for this long (feedRest.js).
export const FEED_REST_OFF_MS = 60 * 1000;
// Append-only pages per leg per pass, in the steady state. Setup ignores this
// and walks to the end.
export const RANGE_PAGES_PER_PASS = 2;

// Nodes where zero rows is a REAL state rather than a broken read. Named, not
// inferred: the whole point of the guard is that an empty store and a broken
// leg are indistinguishable from the outside, so the exemption has to be a
// decision someone took about a specific node.
//
//   returnsLog / restockLog / restockRequests / clothingOos — all genuinely
//     empty on a quiet day, and /clothing_sold_refills is empty right now.
//   displaySlots / displayRows / displayRegister — a shop with no displays up.
//   insights / movements — a device syncing an empty window.
//   stockHoldConfig / stockHoldHeld / hiddenProducts / transitConfig /
//     taxonomy — absent means "off"/"none", which is the default these
//     features are written around. `held` is empty on the live database today.
const CAN_BE_EMPTY = new Set([
  "returnsLog", "restockLog", "restockRequests", "clothingOos",
  "displaySlots", "displayRows", "displayRegister",
  "insights", "movements",
  "stockHoldConfig", "stockHoldHeld", "hiddenProducts", "transitConfig", "taxonomy",
]);

// The legs where an empty read is a FAILED read. /products with no products,
// /stock with no cells, /locations with no locations and /users with no users
// are all impossible states of this business, so reading one means the read
// was wrong — a permission change, a renamed path, a truncated response.
export const MUST_NOT_BE_EMPTY = Object.freeze(
  MIRROR_LEGS.filter((l) => !CAN_BE_EMPTY.has(l.name)).map((l) => l.name),
);

// ─── A LEG THAT KEEPS FAILING IS BENCHED, NOT RETRIED FOR EVER ──────────────
//
// The #624 incident was not only a wrong cursor. It was a wrong cursor with
// nothing to stop it: setup retried every five minutes, each retry read the
// same page, and the fleet spent 214 MB in a morning on one row. A failing leg
// now backs off (LEG_RETRY_BASE_MS, doubling, capped at LEG_RETRY_MAX_MS) and
// after LEG_MAX_ATTEMPTS failures in one session it is BENCHED — not attempted
// again until the app is next opened, recorded as `gave-up` in its health and
// therefore named in /mirror_devices.
//
// THE BYTE BOUND. A range leg writes its cursor with every page, and a stuck
// page throws BEFORE it is written, so a failed attempt costs the pages it
// read and a retry resumes where the walk stood — never from the start. A
// stuck snapshot walk KEEPS its staged pages for the same reason. A stuck
// walk therefore costs at most LEG_MAX_ATTEMPTS pages a session. A snapshot
// leg that fails VALIDATION (empty, shrank, did-not-land) clears its staging —
// those pages are the thing in doubt — so it costs at most LEG_MAX_ATTEMPTS ×
// the leg. The change feed is benched the same way (FEED_LEDGER below).
export const LEG_MAX_ATTEMPTS = 3;
export const LEG_RETRY_BASE_MS = 5 * 60 * 1000;
export const LEG_RETRY_MAX_MS = 60 * 60 * 1000;
// The change feed's place in the same ledger. It is not a leg, so a stuck feed
// is not recorded against one: once benched, every change-fed leg stops being
// SERVED (its rows would go stale) and screens read live until the next open.
export const FEED_LEDGER = "changeFeed";

// ─── A COPY TAKEN BY THE OLD PAGER IS NOT TRUSTED ───────────────────────────
//
// Before this version, a paged snapshot leg ended its walk on a page the
// server had sent one row short (see rtdbAdapter.keyPageConstraints), so a
// device could hold a truncated leg whose shortfall was inside the census
// tolerance and was therefore served. A setup marker now records the pager
// that wrote it, and a paged snapshot leg whose marker predates this one is
// downloaded again and stops being served until it is.
export const PAGER_VERSION = 2;
// A copy held for ONE SHOP carries a pager stamp no earlier build recognises
// (legScope.js). A build from before 3 Dec 2026 knows nothing of scopes and
// would serve such a copy as the whole node to whoever signed in next; with
// this stamp it sees "taken by another pager", retires the copy and downloads
// its own. Belt and braces for a stale bundle, not something a current build
// depends on.
const pagerStamp = (scope) => (scope ? `${PAGER_VERSION}@${scope}` : PAGER_VERSION);
const pagerIsCurrent = (marker) => marker?.pager === pagerStamp(marker?.scope ?? null);

// ── A COPY HELD FOR ONE SHOP IS WALKED AGAIN ONCE A DAY ─────────────────────
//
// Every other change-fed leg has two outside opinions: the nightly census and
// the key comparison. A shop's part of /orders has neither — both describe the
// WHOLE node, which that account may not read — so a change record that never
// arrived (a trigger that failed, a record pruned early) would leave a ghost
// or a missing order on that tablet until someone noticed. The live query it
// replaced was always right.
//
// So the part is its own outside opinion: once its last full walk is older
// than SCOPED_REWALK_MS (plus a per-device jitter, so a fleet that updated
// together does not walk together), the same paged scoped read is done again
// and the copy REPLACED in one transaction — the screen goes from the old rows
// to the new ones and never sees an empty store. A walk that fails, or comes
// back implausibly short, changes nothing: the old copy goes on being served
// and the walk is tried again after SCOPED_REWALK_RETRY_MS.
//
// THE COST, stated: one shop's orders per tablet per day — about 4.9 MB for
// the largest shop on 2 Dec 2026, against the ~335 MB a day one such tablet
// spent re-reading the same rows through the live query. It counts against
// the same daily download bound as any whole download (downloadLedger.js).
export const SCOPED_REWALK_MS = 24 * 60 * 60 * 1000;
export const SCOPED_REWALK_JITTER_MS = 6 * 60 * 60 * 1000;
export const SCOPED_REWALK_RETRY_MS = 60 * 60 * 1000;
// After a second failure in a row the re-walk waits a day, not an hour.
export const SCOPED_REWALK_LONG_RETRY_MS = 24 * 60 * 60 * 1000;
// A scoped copy whose reads really are refused is asked about again this
// often, with ONE row, and comes back by itself when that row is answered.
export const SCOPED_REFUSED_RETRY_MS = 6 * 60 * 60 * 1000;
// What the re-walk remembers between passes AND between reloads, per leg:
//   notBefore   no re-walk before this time (the back-off, persisted — a
//               reload must not turn a 24 h wait into "now")
//   fails       failed re-walks in a row
//   failSlotAt  when a FAILED re-walk last spent a download slot; within a
//               day of it a retry spends none (see rewalkScopedLegs)
//   strikes     re-walks in a row that were refused AND whose one-row probe
//               was refused too
//   shrinkRows  the row count of the last re-walk the shrink guard refused
//   dirty       a change-feed row was refused: walk again when allowed
//   probeAt     when a really-refused copy was last asked about
export const SCOPED_STATE_META_PREFIX = "scopedState.";
// Health reasons a re-walk can leave (the copy stays vouched and served).
// A short count is only allowed to confirm the next one for this long.
export const SCOPED_SHRINK_CONFIRM_MS = 48 * 60 * 60 * 1000;
// The most a re-walk may drop on ONE walk's word: this many rows, or this
// share of the copy, whichever is larger.
export const SCOPED_DROP_ROWS = 2;
export const SCOPED_DROP_SHARE = 0.10;
// How much of the change log a re-walk reads again after its swap.
export const REWALK_REPLAY_PAGES = 4;
// How much of the change log a download reads again before its swap: a day of
// it (the longest a part-finished download is kept) at twice today's rate.
export const DOWNLOAD_REPLAY_PAGES = 120;
export const REWALK_FAILED = "rewalk-failed";
// "The same count twice" for a shrink, give or take what a busy shop adds or
// ships between two walks: within 3 rows or 2%, whichever is larger.
export const SHRINK_CONFIRM_TOLERANCE_ROWS = 3;
export const SHRINK_CONFIRM_TOLERANCE_SHARE = 0.02;
// The 3-row floor applies from 50 rows up. Below that, two DIFFERENT short
// reads (a 20-row copy, walks of 2 then 4) would confirm each other and swap a
// good copy for a bad one; a small shop is held to 2% (one row at most).
export const SHRINK_CONFIRM_FLOOR_FROM = 50;
export const sameShrinkCount = (a, b) => {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const top = Math.max(a, b);
  const floor = top >= SHRINK_CONFIRM_FLOOR_FROM ? SHRINK_CONFIRM_TOLERANCE_ROWS : 0;
  return Math.abs(a - b) <= Math.max(floor, Math.ceil(top * SHRINK_CONFIRM_TOLERANCE_SHARE));
};
// A genuinely empty shop: zero is believed from a recovery download that
// reads it twice, ONLINE and complete both times, this far apart.
export const SCOPED_ZERO_CONFIRM_MIN_MS = 10 * 60 * 1000;
export const FOREIGN_ROW = "foreign-row";

// A scoped walk met a dead line. Nothing is published; what was staged is
// kept, and the walk carries on from there when the line is back. Not a
// failure of the leg: it is not counted toward benching.
export class MirrorOfflineError extends Error {
  constructor(leg) {
    super(`offline mirror: the "${leg}" walk stopped — the connection is down. It resumes when it is back.`);
    this.name = "MirrorOfflineError";
    this.leg = leg;
  }
}

// A walk whose account changed under it, or which read a row that is not its
// scope's. Nothing was written.
export class MirrorScopeChangedError extends Error {
  constructor(leg, detail) {
    super(`offline mirror: the "${leg}" download was abandoned — ${detail}`);
    this.name = "MirrorScopeChangedError";
    this.leg = leg;
  }
}
// What a refused SCOPED read is recorded as (health detail, and the reason
// the device reports in /mirror_devices `guard`). See markNotPermitted.
export { SCOPED_READ_REFUSED } from "./legScope";
const isPagedSnapshot = (leg) => !isAppendOnly(leg) && leg.depth > 0;

// ─── REPAIRING A COUNT BY ITS KEYS ──────────────────────────────────────────
//
// How many key reads one repair may make (a depth-2 leg costs one per
// top-level child, plus one), and how many ROWS it may then fetch. Past either
// the leg is too wide or too different for a diff to be the cheap way, and the
// repair falls back to the walk — which is budgeted like any other.
export const KEYDIFF_MAX_REQUESTS = 60;
export const KEYDIFF_MAX_ROW_READS = 2000;
export const KEYDIFF_MAX_FRACTION = 0.25;
// A leg holding more keys than this is not diffed: its key list alone is a
// megabyte or more, read by every device that asks. It keeps the walk.
export const KEYDIFF_MAX_LOCAL_KEYS = 20000;
// A KEY comparison cannot see a row whose VALUE is stale (a lost change record
// for an edit). So each one also re-reads a few rows both sides hold, picked
// at random, and compares them. More than KEYDIFF_SAMPLE_TOLERATED stale in
// the sample says the leg's values cannot be trusted, and it is downloaded.
export const KEYDIFF_SAMPLE = 20;
export const KEYDIFF_SAMPLE_TOLERATED = 2;

// However much the feed says a leg has churned, the census allowance is never
// widened by more than this share of the census's own count. The census is
// there to catch LOST rows; an allowance that can grow to half a leg catches
// nothing.
export const CENSUS_CHURN_CAP = 0.10;
// A copy downloaded this recently is "just downloaded" for a forced census.
export const JUST_DOWNLOADED_MS = 30 * 60 * 1000;
// A device with a census-parked leg forces a census on every open. Not more
// often than this.
export const PARKED_CENSUS_EVERY_MS = 30 * 60 * 1000;
// On a pass asked for by the live signal, the two histories are walked only
// if this long has passed since they last were. See runPass.
export const SIGNAL_RANGE_EVERY_MS = 5 * 60 * 1000;
// …but never this long, on a signal pass, once the feed has applied ANYTHING
// since they were last walked. While signals keep arriving the 60-second
// floor pass never gets its turn (each signal reschedules it), so this is the
// floor's promise kept on its behalf.
export const SIGNAL_RANGE_FLOOR_MS = 60 * 1000;

// Structural equality over what RTDB stores, blind to key order.
function sameValue(a, b) {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!sameValue(a[k], b[k])) return false;
  }
  return true;
}

class KeyDiffNotPossible extends Error {}

export class MirrorCursorStuckError extends Error {
  constructor(leg, at) {
    super(`offline mirror: the "${leg}" walk cannot advance past "${at}"`);
    this.name = "MirrorCursorStuckError";
    this.leg = leg;
  }
}

export class MirrorSetupIncompleteError extends Error {
  constructor(failed) {
    super(`offline mirror: setup did not finish — ${failed.map((f) => `${f.leg} (${f.reason})`).join(", ")}`);
    this.name = "MirrorSetupIncompleteError";
    this.failed = failed;
  }
}

// ─── FLATTENING A PAGE INTO ROWS ────────────────────────────────────────────

/**
 * One key page of `leg.node`, turned into the rows its object store holds.
 *
 * A page carries each top-level child's WHOLE subtree, so a depth-2 or depth-3
 * leg is flattened here in memory rather than by further reads.
 *
 * `skipped` carries what could not be represented — a /stock location this app
 * does not know, a key containing the row-key separator. Both are refused
 * rather than stored under a key that means something else, and both are
 * surfaced so a pass can record them instead of losing them.
 */
export function flattenPage(leg, page) {
  const rows = [];
  const skipped = [];
  const walk = (value, segments, remaining) => {
    if (remaining === 0) {
      try {
        const key = segments.length ? rowKey(segments) : DOC_ROW_KEY;
        rows.push({ key: storeKey(leg, key), value });
      } catch (err) {
        skipped.push({ segments, why: "unrepresentable-key", detail: err.message });
      }
      return;
    }
    if (value === null || typeof value !== "object") {
      // A node shallower than its declared depth. Not an error — a store with
      // no display rows yet has `{}` where a map of products would be — but it
      // contributes no rows.
      return;
    }
    for (const [k, child] of Object.entries(value)) {
      // RTDB coerces dense integer keys to an ARRAY with null holes; 560 of
      // 5,793 /stock rows are array-coerced today. A hole is `null` and must
      // be skipped, not walked and not stored.
      if (child === null || child === undefined) continue;
      walk(child, [...segments, k], remaining - 1);
    }
  };

  if (leg.depth === 0) {
    if (page !== null && page !== undefined) rows.push({ key: storeKey(leg, DOC_ROW_KEY), value: page });
    return { rows, skipped };
  }

  // pageEntries, not Object.entries: a page from the adapter is a Map, and
  // Object.entries of a Map is [] — every row silently gone.
  for (const [top, subtree] of pageEntries(page)) {
    if (leg.name === "stock" && !isCanonicalLocationId(top)) {
      // See changeFeed.js: /stock's keys ARE the canonical ids, so anything
      // else means a path was written that nothing reads. Storing it under a
      // translated id would file those cells over the real ones.
      skipped.push({ segments: [top], why: "unknown-location" });
      continue;
    }
    walk(subtree, [top], leg.depth - 1);
  }
  return { rows, skipped };
}

// ─── THE ENGINE ─────────────────────────────────────────────────────────────

export function createSyncEngine({
  db,
  adapter,
  now = Date.now,
  buildVersion = null,
  // Called with { phase, leg, done, total, rows, bytes } as setup progresses,
  // so the blocking screen can show something honest rather than a spinner.
  onProgress = () => {},
  // "Is the app doing something a person is waiting on?" The engine defers to
  // it, but never indefinitely — see runPass.
  isBusy = () => false,
  // "May this device re-download a leg that has lost its setup marker?"
  // FALSE on a device whose staff have never agreed to hold a copy, because
  // on such a device EVERY leg is missing its marker and the repair step is
  // therefore a complete, unasked, unverified download of the whole shop.
  // (Fable-vs-spec review, PR #624.)
  mayRepair = () => true,
  // How many times a leg may be downloaded whole in a day, counted where a
  // reload cannot reset it. See downloadLedger.js.
  downloadLedger = createDownloadLedger({ now }),
  // Picks the rows a key-diff re-reads to check VALUES. Injected for tests.
  random = Math.random,
  // "Which child value is THIS account bound to, for this leg?" — a string
  // for a shop-bound account asked about /orders, null for everything else.
  // The adapter handed in is expected to scope its reads the same way
  // (legScope.createScopedAdapter); this is how the engine knows the copy it
  // is building is a part of the node and not the node. See legScope.js.
  scopeValueFor = () => null,
  // This device's share of SCOPED_REWALK_JITTER_MS, fixed per device.
  rewalkJitterMs = 0,
  // "Is somebody using the app right now?" The daily re-walk of a scoped copy
  // waits for a yes: a tablet asleep on a shelf is not charged for it.
  inUse = () => true,
  // "Is the database connection up?" An EMPTY answer to a scoped read is only
  // believed while it is: the SDK answers a get() from nothing when offline.
  isOnline = () => true,
  // "Was this device behind when it was last open?" Then its screens are about
  // to read live, on the socket the feed would wait behind: start off it.
  startOffSocket = () => false,
  // Told (true/false) when the feed leaves the socket and when it is level with it again.
  onBesideSocket = () => {},
} = {}) {
  let setupRunning = null;

  // ── the per-session retry ledger (see LEG_MAX_ATTEMPTS) ───────────────────
  // In memory ON PURPOSE: "per session" is the promise, and a reload is the
  // one thing that should give a benched leg another go.
  const failures = new Map();   // leg -> { attempts, nextAt, reason }
  // ONE WALK OF A LEG AT A TIME. The setup download and the pass loop's repair
  // can both reach the same leg; two concurrent walks of a snapshot leg stage
  // over each other (StagingIncompleteError on the fleet) and two range walks
  // read the same pages twice. The second caller waits for the first.
  const inFlight = new Map();
  // append-only leg -> when its forward walk last reached the end of the node.
  const rangeEndAt = new Map();
  // When the two histories were last walked by a pass (SIGNAL_RANGE_EVERY_MS).
  let rangeWalkedAt = null;
  // Has the feed applied a row since then? (SIGNAL_RANGE_FLOOR_MS)
  let appliedSinceRangeWalk = false;
  // leg -> key reads that THREW in a row this session. See repairByKeys.
  const keyReadFailures = new Map();

  function legGate(legName) {
    const f = failures.get(legName);
    if (!f) return { ok: true };
    // Out of whole downloads for today: benched until the ledger frees a slot.
    // Asked of the ledger each time (it is a synchronous read), so the leg
    // comes back by itself when the window moves on — no reload needed.
    if (f.budget) {
      if (downloadLedger.remaining(legName) > 0) { failures.delete(legName); return { ok: true }; }
      return { ok: false, benched: true, reason: f.reason };
    }
    if (f.attempts >= LEG_MAX_ATTEMPTS) return { ok: false, benched: true, reason: f.reason };
    if (now() < f.nextAt) return { ok: false, benched: false, reason: f.reason, nextAt: f.nextAt };
    return { ok: true };
  }

  async function noteLegFailure(leg, err) {
    const prev = failures.get(leg.name);
    const attempts = (prev?.attempts ?? 0) + 1;
    const wait = Math.min(LEG_RETRY_MAX_MS, LEG_RETRY_BASE_MS * 2 ** (attempts - 1));
    const reason = err?.name ?? "Error";
    failures.set(leg.name, { attempts, nextAt: now() + wait, reason, message: err?.message ?? String(err) });
    if (attempts >= LEG_MAX_ATTEMPTS && !leg.pseudo) {
      await recordLegFailed(db, leg.name, {
        path: leg.node, reason: "gave-up", at: now(), state: "failed", retryable: false,
        // An append-only leg has no change feed behind it: benched, its copy
        // stops growing, so it stops being SERVED (screens read live) rather
        // than answer from a history that is missing today. A snapshot leg
        // keeps its last good copy — the change feed keeps that current.
        keepVouched: !isAppendOnly(leg),
        detail: `failed ${attempts} times this session (last: ${reason}: ${err?.message ?? err}). `
          + "Not attempted again until the app is next opened.",
      }).catch(() => {});
    }
  }

  // Every walk of a leg goes through here: the gate, the one-at-a-time rule,
  // and the ledger. `null` means "not attempted" (backing off, or benched).
  async function attemptLeg(leg, run) {
    if (!legGate(leg.name).ok) return null;
    if (inFlight.has(leg.name)) return inFlight.get(leg.name);
    // The scope this attempt is made under, for the refusal check below.
    const attemptScope = sessionScope(leg);
    // NO await between the in-flight check above and inFlight.set below: two
    // callers in the same tick (the setup panel's download and a background
    // pass's repair) would otherwise both pass the check and both download.
    // The fence is captured INSIDE the attempt, so a failure to capture it is
    // an ordinary failed attempt and leaves no in-flight entry behind.
    const p = (async () => {
      let attemptFence = null;
      try {
        attemptFence = await captureFence(leg);
        const res = await run();
        failures.delete(leg.name);
        return res;
      } catch (err) {
        // A SCOPED download that is refused gets the same second look as the
        // re-walk: is it still the same account, and is ONE row refused too?
        // If not, this was a request made mid sign-out or with a dead token —
        // an ordinary failed attempt, backed off and tried again.
        // A dead line is not a failure of the leg: nothing was read, nothing
        // is counted, and the walk resumes from its staging.
        if (err instanceof MirrorOfflineError) throw err;
        // …and a refusal is only recorded against the account the walk was
        // FOR. If that changed at any point — before the refusal, or while it
        // was being confirmed — this is an ordinary failed attempt.
        if (isPermissionDenied(err) && SCOPABLE_LEGS[leg.name]
          && (sessionScope(leg) !== attemptScope
            || (attemptScope && (await probeScoped(leg, attemptScope)) !== "refused")
            || sessionScope(leg) !== attemptScope)) {
          await noteLegFailure(leg, err);
          throw err;
        }
        // NOT A FAILURE: this account may not read this node (see
        // markNotPermitted). Nothing to retry, nothing to bench.
        if (isPermissionDenied(err)) {
          await markNotPermitted(leg, err, attemptFence);
          return { rows: 0, added: 0, caughtUp: true, notPermitted: true };
        }
        // NOT A FAILURE EITHER, and not retried on a timer: the leg has had
        // its whole downloads for today. Named in its health record (and so on
        // the fleet screen); whatever it still vouches for, it keeps.
        if (err instanceof MirrorDownloadBudgetError) {
          failures.set(leg.name, {
            attempts: LEG_MAX_ATTEMPTS, nextAt: err.nextAt, reason: err.name,
            message: err.message, budget: true,
          });
          await recordLegFailed(db, leg.name, {
            path: leg.node, reason: "download-budget", at: now(), state: "failed",
            retryable: false, detail: err.message,
          }).catch(() => {});
          throw err;
        }
        await noteLegFailure(leg, err);
        throw err;
      }
    })().finally(() => { inFlight.delete(leg.name); });
    inFlight.set(leg.name, p);
    return p;
  }

  // ── A LEG THIS ACCOUNT MAY NOT READ ─────────────────────────────────────
  // A shop-bound account (users/{uid}/destShop) may read /orders only through
  // its own destShop query, so the whole-node download is refused — on every
  // Marathon PE and Pine tablet, every time. That is a RULE, not a fault: the
  // leg is recorded as not mirrored for this account, is never served (the
  // screens read it live, exactly as they always have), is not censused and
  // does not hold the rest of the setup back. The marker is dropped at every
  // start (clearNotPermitted), so a different account on the same device is
  // asked again — one refused request, no bytes.
  //
  // ONE TRANSACTION, fenced on the copy that was refused: the health record,
  // the setup marker and anything the caller adds (`extraMeta`: the recovery
  // probe's state) land together or not at all. A refusal of shop A's copy
  // whose store became shop B's meanwhile writes NOTHING to B's — it would
  // otherwise leave a notPermitted marker on a copy that was never refused.
  // Returns whether it was written.
  async function markNotPermitted(leg, err, fence = null, extraMeta = {}) {
    const info = {
      path: leg.node, reason: "not-permitted", at: now(), state: "skipped",
      retryable: false,
      // A SCOPED read refused is not the ordinary case and must not look like
      // it. The whole design of a shop's copy rests on the live rule answering
      // the shop's own query (docs/store-offline-mirror.md §4.5); if a rules
      // change ever stops that, every shop tablet quietly goes back to the
      // 4.9 MB live query and the saving is gone. The detail starts with a
      // fixed word so the device's report can name it (bootstrap.reportHealth
      // → /mirror_devices `guard.reason`), where the cost watch counts it.
      detail: (fence ? fence.value : sessionScope(leg))
        ? `${SCOPED_READ_REFUSED}: this account is bound to ${SCOPABLE_LEGS[leg.name]}=${fence ? fence.value : sessionScope(leg)} and the `
          + `scoped read of /${leg.node} was refused (${err?.message ?? err}). Read live instead.`
        : `this account may not read /${leg.node} whole (${err?.message ?? err}). Read live instead.`,
    };
    const entries = {
      [healthKey(leg.name)]: failedMeta(leg.name, info)[healthKey(leg.name)],
      [`${SETUP_META_PREFIX}${leg.name}`]: { at: now(), rows: 0, notPermitted: true, pager: PAGER_VERSION },
      ...extraMeta,
    };
    try {
      if (fence?.guard && leg.store !== "docs") await db.putPage(leg.store, [], { metaEntries: entries, guard: fence.guard });
      else await db.setMetaMany(entries);
    } catch (e) {
      if (e instanceof MirrorWriteFencedError) return false;
      throw e;
    }
    return true;
  }
  const notPermitted = async (leg) =>
    !!(await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`))?.notPermitted;

  // ── A LEG THE CENSUS STILL REFUSES AFTER ITS ONE REPAIR ─────────────────
  // It keeps its marker — with `censusRefused` on it, naming the census — so
  // that NOTHING downloads it again for that census: not the pass's repair
  // step, not the setup download on the next open. It is not "set up" (the
  // device is not complete, and the leg is not served); it simply waits for a
  // census that agrees with it or a newer one that sends it for repair again.
  const censusParked = (marker) => Number.isFinite(marker?.censusRefused);
  // ── A COPY HELD FOR ONE SHOP (legScope.js) ───────────────────────────────
  //
  // WHAT THE STORE HOLDS is recorded beside it (LEG_SCOPE_META), in the same
  // transaction as the swap that filled it: the child value its rows were
  // read under, or nothing for the whole node. Two things are decided from
  // that record and never from who happens to be signed in:
  //   · what the copy may be SERVED as (bootstrap.refreshServing), and
  //   · whether the census — a count of the WHOLE node — has anything to say
  //     about it (it has not).
  const sessionScope = (leg) => {
    if (!SCOPABLE_LEGS[leg.name]) return null;
    const v = scopeValueFor(leg.name);
    return validScopeValue(v) ? v : null;
  };
  async function heldScopeValue(legName) {
    if (!SCOPABLE_LEGS[legName]) return null;
    const rec = await db.getMeta(`${LEG_SCOPE_META_PREFIX}${legName}`);
    return validScopeValue(rec?.value) ? rec.value : null;
  }

  const scopedStateKey = (leg) => `${SCOPED_STATE_META_PREFIX}${leg.name}`;
  const getScopedState = async (leg) => ({ ...((await db.getMeta(scopedStateKey(leg))) ?? {}) });
  const patchScopedState = async (leg, patch) => {
    const next = { ...(await getScopedState(leg)), ...patch };
    await db.setMeta(scopedStateKey(leg), next);
    return next;
  };
  // A change-feed row (or the access check) was refused: the copy may have
  // missed a change. It gets ONE re-walk attempt whatever back-off is running
  // (rewalkScopedLegs) — `dirtyTried` is only reset by a NEW miss, so a row
  // refused on every pass does not buy a walk on every pass.
  // A miss while the flag is ALREADY up still moves `dirtyAt`: a walk that is
  // running for the first miss must be able to tell that a second one came in
  // behind it (rewalkOneScopedLeg keeps the flag for any miss at or after its
  // start). `dirtyTried` is left alone, so it buys no extra owed walk.
  const markDirty = async (leg) => {
    const st = await getScopedState(leg);
    if (st.dirty === true) { await patchScopedState(leg, { dirtyAt: now() }); return; }
    await patchScopedState(leg, { dirty: true, dirtyAt: now(), dirtyTried: false });
  };
  // The first row a scoped walk read that is NOT its scope's, or null. Asked
  // of every set of rows before it is committed: whatever the rules, the
  // adapter or the account did, another shop's order is never written into
  // one shop's copy.
  const foreignRow = (leg, scopeValue, records) => {
    const field = SCOPABLE_LEGS[leg.name];
    return records.find((r) => !r?.value || typeof r.value !== "object" || r.value[field] !== scopeValue) ?? null;
  };
  // ONE row through the scoped query: is this account still answered at all?
  async function probeScoped(leg, scopeValue) {
    try {
      await adapter.readKeyPage(leg.node, { limit: 1, scope: scopeValue });
      return "answered";
    } catch (err) {
      return isPermissionDenied(err) ? "refused" : "unknown";
    }
  }

  // ── THE COPY'S IDENTITY, AND THE FENCE EVERY WRITE TO IT GOES THROUGH ─────
  //
  // LEG_SCOPE_META holds { value, gen }: which part of the node the store
  // holds, and a generation that applyLegScopes changes — in the transaction
  // that empties the store — every time that part changes. It is written
  // NOWHERE ELSE. A walk or a feed page captures it before its first read and
  // hands it back as the guard on its write (db.js `fenced`): the write lands
  // only if the identity it reads inside its own transaction is the one it
  // captured. Checks of the signed-in account before that are early exits;
  // this is the lock.
  async function captureFence(leg) {
    if (!SCOPABLE_LEGS[leg.name] || leg.store === "docs") return null;
    const key = `${LEG_SCOPE_META_PREFIX}${leg.name}`;
    const identity = (rec) => ({
      value: validScopeValue(rec?.value) ? rec.value : null,
      gen: rec?.gen ?? null,
    });
    const held = identity(await db.getMeta(key));
    return {
      ...held,
      guard: {
        key,
        test: (stored) => { const now_ = identity(stored); return now_.value === held.value && now_.gen === held.gen; },
      },
    };
  }

  // THE ACCOUNT ON THIS DEVICE READS A DIFFERENT PART OF THE NODE THAN THE
  // COPY HOLDS — a shop login after an admin's, an admin after a shop's, one
  // shop after another on a shared tablet. The copy is emptied and its marker
  // dropped, so the ordinary download puts back what THIS account may read.
  // Emptied, not kept: the shrink guard would (rightly) refuse to replace
  // 5,000 rows with one shop's 3,900, and rows read under another account's
  // rights are not this account's to be shown. Local only; called by the
  // runtime once it knows the account's scope, before any pass or download.
  async function applyLegScopes() {
    const changed = [];
    for (const leg of MIRROR_LEGS) {
      if (!SCOPABLE_LEGS[leg.name] || leg.store === "docs") continue;
      const want = sessionScope(leg);
      const held = await heldScopeValue(leg.name);
      const marker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
      // The marker says what the last DOWNLOAD was. If it disagrees with the
      // account too — an older build replaced the copy without recording its
      // scope — the copy is not known to be this account's part either.
      const wantTag = want ? scopeTag(SCOPABLE_LEGS[leg.name], want) : null;
      const markerAgrees = !marker || marker.notPermitted || (marker.scope ?? null) === wantTag;
      if (want === held && markerAgrees) continue;
      const rows = (await heldRows(db, leg.name)) ?? 0;
      const failed = failedMeta(leg.name, {
        path: leg.node, reason: "re-scoping", at: now(), state: "failed", retryable: true,
        detail: want
          ? `this account reads /${leg.node} for ${SCOPABLE_LEGS[leg.name]}=${want} only. Downloading that part.`
          : `this account reads the whole of /${leg.node}. Downloading it.`,
      });
      const meta = {
        // A NEW IDENTITY, with a new generation, in the same transaction that
        // empties the store: any write still in flight for the old one reads
        // this and aborts (captureFence).
        [`${LEG_SCOPE_META_PREFIX}${leg.name}`]: {
          field: SCOPABLE_LEGS[leg.name], value: want ?? null, at: now(),
          gen: `${now()}:${Math.floor(random() * 1e9)}`,
        },
        // Only a copy that was there has a failure to record; a leg that was
        // never downloaded (or was refused) just gets its scope noted.
        ...(marker && !marker.notPermitted || rows > 0 ? failed : {}),
      };
      const deleteMetaKeys = [
        ...(marker ? [`${SETUP_META_PREFIX}${leg.name}`, SETUP_DONE_META] : []),
      ];
      await db.replaceAll(leg.store, [], meta, { deleteMetaKeys: [...deleteMetaKeys, scopedStateKey(leg)] });
      // Pages a walk staged under the OTHER scope go too (readStaging would
      // discard them by their scope name; they are not left to that).
      const staged = await db.getMeta(stagingKey(leg.name));
      if (staged) await clearStaging(db, leg.name, staged);
      changed.push(leg.name);
    }
    return changed;
  }

  async function parkedLegs() {
    const out = [];
    for (const leg of MIRROR_LEGS) {
      if (censusParked(await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`))) out.push(leg.name);
    }
    return out;
  }

  // ── WHO IS SIGNED IN DECIDES WHAT MAY BE SERVED ─────────────────────────
  // A tablet is shared. If an admin's account downloaded /orders whole and a
  // shop account signs in next, the local copy holds every shop's orders — more
  // than the rules would ever hand that account — and the feed, re-reading
  // /orders rows as the shop account, is refused on every one, so the copy
  // would also stop updating. (Sonnet review, PR #629.)
  //
  // So, for the account now signed in, every leg this device HOLDS is asked
  // once: one limitToFirst(1) read — a few hundred bytes — and a refusal marks
  // the leg not mirrored for this account, which stops it being served.
  async function checkAccess() {
    const refused = [];
    const unchecked = [];
    for (const leg of MIRROR_LEGS) {
      const marker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
      if (!marker || marker.notPermitted) continue;
      const accessFence = await captureFence(leg);
      try {
        if (leg.depth === 0) await adapter.readPath(leg.node);
        else if (sessionScope(leg)) await adapter.readKeyPage(leg.node, { limit: 1, scope: sessionScope(leg) });
        else await adapter.firstKey(leg.node);
      } catch (err) {
        // ONE refused read of a scoped copy is not a verdict (a token that
        // expired, a sign-out in the air): the copy is this account's own
        // shop's, it stays, and the re-walk asks properly — see
        // rewalkScopedLegs for what it takes to call a refusal real.
        if (isPermissionDenied(err) && sessionScope(leg)) {
          await markDirty(leg);
          continue;
        }
        // A slow line is not a refusal — but it is not an answer either, so
        // the caller must not treat this account as checked.
        if (!isPermissionDenied(err)) { unchecked.push(leg.name); continue; }
        if (await markNotPermitted(leg, err, accessFence)) refused.push(leg.name);
      }
    }
    return { refused, unchecked };
  }

  async function clearNotPermitted() {
    const cleared = [];
    for (const leg of MIRROR_LEGS) {
      if (await notPermitted(leg)) cleared.push(`${SETUP_META_PREFIX}${leg.name}`);
    }
    if (cleared.length) await db.deleteMetaMany([...cleared, SETUP_DONE_META]);
    return cleared.length;
  }

  // What the device reports: every leg that is failing this session.
  function legFailures() {
    return [...failures.entries()].map(([leg, f]) => ({
      leg, attempts: f.attempts, reason: f.reason, message: f.message ?? null,
      benched: f.attempts >= LEG_MAX_ATTEMPTS, nextAt: f.nextAt,
    }));
  }

  // ── THE DAILY BOUND ON WHOLE DOWNLOADS (downloadLedger.js) ────────────────
  //
  // Asked in two halves around a leg's FIRST page. Before it: is there a slot
  // at all? If not, nothing is read. After it has arrived: take the slot. The
  // slot is taken only once bytes have actually come back, so a read the rules
  // refuse (a shop account asking for /orders, on every start) or a line that
  // is down never spends one.
  function refuseIfOutOfDownloads(leg) {
    if (downloadLedger.remaining(leg.name) > 0) return;
    throw new MirrorDownloadBudgetError(leg.name, {
      max: downloadLedger.max, windowMs: downloadLedger.windowMs, nextAt: downloadLedger.nextAt(leg.name),
    });
  }
  function takeDownloadSlot(leg) {
    if (downloadLedger.consume(leg.name)) return;
    refuseIfOutOfDownloads(leg);
  }

  // ── one leg's snapshot download ───────────────────────────────────────────
  // ROWS THE FEED CHANGED WHILE THE DOWNLOAD WAS UNDER WAY. A download is kept
  // part-finished for up to a day, and the feed runs on meanwhile: swapping the
  // early pages in as they were read would put an old row back over the newer
  // one, with the cursor already past the change. So every row of this leg the
  // log names between the cursor the walk began at and the cursor now is read
  // again and laid over the pages. A cursor that has not moved reads nothing.
  // null: the gap cannot be covered, and the pages are not to be used.
  async function withChangesSince(leg, records, from, scopeValue) {
    const rows = new Map(records.map((r) => [String(r.key), r]));
    let after = from;
    let pages = 0;
    for (;;) {
      const to = await db.getMeta(FEED_CURSOR_META);
      if (to === after || to === undefined || to === null) return [...rows.values()];
      if (after === undefined) return null;
      const named = new Set();
      while (after === null || compareKeys(after, to) < 0) {
        if (pages >= DOWNLOAD_REPLAY_PAGES) return null;
        pages += 1;
        const page = await adapter.readKeyPage(CHANGES_ROOT, { after, limit: CHANGE_PAGE_SIZE, big: true });
        const keys = pageEntries(page).map(([k]) => k);
        if (keys.length === 0) break;
        for (const row of rowsFromChangePage(page).rows) if (row.leg.name === leg.name) named.add(row.key);
        const last = maxKey(keys);
        if (after !== null && compareKeys(last, after) <= 0) return null;
        after = last;
      }
      const list = [...named];
      const read = (key) => adapter.readPath(rowPath(leg, key),
        { big: true, ...(SCOPABLE_LEGS[leg.name] ? { scope: scopeValue } : {}) });
      // One slow row is asked for again before it costs the whole download.
      const values = await mapWithLimit(list, ROW_CONCURRENCY, (key) => read(key).catch(() => read(key)));
      list.forEach((key, i) => {
        const k = storeKey(leg, key);
        if (values[i] === null || values[i] === undefined) rows.delete(String(k));
        else rows.set(String(k), { key: k, value: values[i] });
      });
      after = to;          // …and once more, if the feed moved while these were read
    }
  }

  async function downloadSnapshotLeg(leg, { onPage = () => {} } = {}) {
    await socketLevel(leg.name);
    const at = now();
    // Pages staged under one account's scope are not a part-finished
    // download for another's: the staging scope names both.
    const scopeValue = sessionScope(leg);
    // The copy's identity as this walk begins — the guard on its swap. If the
    // store is still labelled as another account's part, it is made this
    // account's first (which empties it, and its staging), by the one
    // function that may.
    let fence = await captureFence(leg);
    if (fence && fence.value !== scopeValue) {
      await applyLegScopes();
      fence = await captureFence(leg);
      if (fence.value !== scopeValue) {
        throw new MirrorScopeChangedError(leg.name, "the signed-in account's scope changed as it began");
      }
    }
    let manifest = await readStaging(db, leg.name, {
      scope: scopeValue ? `${leg.node}?${scopeTag(SCOPABLE_LEGS[leg.name], scopeValue)}` : leg.node,
      buildVersion, now,
    });
    // A walk with nothing staged starts from page one: that is a whole
    // download. A walk with pages staged is the same download carrying on.
    let fromPageOne = (manifest.chunks ?? 0) === 0
      && (manifest.afterKey === null || manifest.afterKey === undefined);
    // Where the feed stood before the first page was read (withChangesSince).
    if (fromPageOne) manifest = { ...manifest, feedCursor: await db.getMeta(FEED_CURSOR_META) };
    // A SCOPED WALK NEEDS THE LINE UP FOR EVERY PAGE (the re-walk's rule, and
    // for its reason): offline, the SDK answers a get() with nothing, and an
    // empty page ENDS a walk — so a line that dropped after page one would
    // publish page one as the shop's whole order book. Asked before the first
    // page and after every page; offline → the page just read is not staged,
    // what was staged before is KEPT, and the walk resumes from it.
    const lineUp = () => { if (scopeValue && !isOnline()) throw new MirrorOfflineError(leg.name); };
    lineUp();
    if (fromPageOne) refuseIfOutOfDownloads(leg);

    // Resume from the last page that actually landed, not from page one.
    for (;;) {
      const page = leg.depth === 0
        ? await adapter.readPath(leg.node, { big: true })
        : await adapter.readKeyPage(leg.node, {
          after: manifest.afterKey, limit: leg.pageSize, big: true,
          // The scope captured when this walk began, named on EVERY page —
          // never whoever is signed in by the time page two is asked for.
          ...(SCOPABLE_LEGS[leg.name] ? { scope: scopeValue } : {}),
        });
      lineUp();
      if (fromPageOne) { takeDownloadSlot(leg); fromPageOne = false; }

      if (leg.depth === 0) {
        const { rows } = flattenPage(leg, page);
        manifest = await appendStagingChunk(db, leg.name, {
          manifest, rows, afterKey: leg.node, now,
        });
        break;
      }

      const keys = pageEntries(page).map(([k]) => k);
      if (keys.length === 0) break;
      const { rows, skipped } = flattenPage(leg, page);
      // The page's LARGEST key by RTDB key order — never its last entry, and
      // never a JS string comparison, which puts "99" after "123" and walked
      // /customers backwards into pages it had already staged.
      const lastKey = maxKey(keys);
      if (manifest.afterKey !== null && manifest.afterKey !== undefined
        && compareKeys(lastKey, manifest.afterKey) <= 0) {
        // Staging is KEPT: every chunk in it ended before this page, so a
        // retry resumes from the last good one rather than from page one.
        await recordLegFailed(db, leg.name, {
          path: leg.node, reason: "cursor-stuck", at: now(), state: "failed", retryable: false,
          detail: `a page after "${manifest.afterKey}" ended on "${lastKey}", which is not past it.`,
        });
        throw new MirrorCursorStuckError(leg.name, manifest.afterKey);
      }
      manifest = await appendStagingChunk(db, leg.name, {
        manifest, rows, afterKey: lastKey, now,
      });
      // `staged`, NOT `rows`. The setup screen counts a leg DONE when it sees
      // `rows`, and emitting it per page marked /products complete after page
      // one of thirteen — the bar sprinting and then sitting still, which is
      // the exact thing MirrorSetupScreen's header says it was built to
      // avoid. (Fable-vs-spec review, PR #618.)
      onPage({ leg: leg.name, staged: manifest.rows, skipped });
      if (keys.length < leg.pageSize) break;
    }

    const staged = await loadStagingRecords(db, leg.name, manifest);
    const records = leg.depth === 0 ? staged : await withChangesSince(leg, staged, manifest.feedCursor, scopeValue);
    if (records === null) {
      await clearStaging(db, leg.name, manifest);
      throw new Error(`offline mirror: the part-finished "${leg.name}" download is too old to finish. It starts again.`);
    }

    // EMPTY IS NOT SUCCESS. Checked before anything is written, so a leg that
    // reads nothing from a node that cannot be empty never touches the copy
    // that is already there.
    // …except a SHOP'S part of a node: a shop can have no orders at all, and
    // a part that is honestly empty is a finished download, not a failed one.
    if (records.length === 0 && !CAN_BE_EMPTY.has(leg.name) && !scopeValue) {
      await clearStaging(db, leg.name, manifest);
      await recordLegFailed(db, leg.name, {
        path: leg.node, reason: "empty", at: now(), state: "failed", retryable: true,
        detail: "This node cannot legitimately be empty. Treating the read as failed, "
          + "not the mirror as empty.",
      });
      throw new EmptyMirrorReadError(leg.name, leg.node);
    }

    lineUp();

    // THE ACCOUNT CAN CHANGE WHILE THE PAGES ABOVE ARE READ, and rows read for
    // one scope must never be committed for another. Two locks: the scope is
    // asked again here, and every row is looked at.
    if (SCOPABLE_LEGS[leg.name]) {
      if (sessionScope(leg) !== scopeValue) {
        await clearStaging(db, leg.name, manifest);
        throw new MirrorScopeChangedError(leg.name, "the signed-in account's scope changed during it");
      }
      const stray = scopeValue ? foreignRow(leg, scopeValue, records) : null;
      if (stray) {
        await clearStaging(db, leg.name, manifest);
        await recordLegFailed(db, leg.name, {
          path: leg.node, reason: FOREIGN_ROW, at: now(), state: "failed", retryable: true,
          detail: `a row that is not ${SCOPABLE_LEGS[leg.name]}=${scopeValue} came back in the scoped walk. Nothing was written.`,
        });
        throw new MirrorScopeChangedError(leg.name, "a row outside this account's scope was read");
      }
    }

    // A SNAPSHOT MAY NEVER SHRINK QUIETLY.
    const held = (await heldRows(db, leg.name)) ?? 0;
    // ZERO OVER A HELD COPY never rides the ordinary allowance (a small copy's
    // whole length is under it): it is decided below, for an unvouched copy,
    // by two online reads apart; a vouched copy is kept.
    const zeroOverHeld = !!scopeValue && records.length === 0 && held > 0;
    const verdict = zeroOverHeld ? { accept: false, drop: held } : shrinkVerdict({ held, incoming: records.length });
    // A SHOP THAT NOW HAS FEWER ORDERS, met by a download rather than by the
    // daily re-walk (a copy being recovered after a refusal still holds what
    // it held): the same answer as the re-walk gives — a second complete walk,
    // within 48 hours, that reads the very same count is believed. Never for
    // an empty answer over a copy that holds rows.
    let shrinkConfirmed = false;
    // A shop whose orders were ALL archived while a refusal kept the feed's
    // deletions away reads zero on recovery. Zero is believed only for a copy
    // nothing vouches for (never over a served one), from an online, complete
    // walk — the offline and errored reads never get here — and only the
    // second time, this far apart from the first.
    if (!verdict.accept && scopeValue && records.length === 0 && !vouchingRecord(await getLegHealth(db, leg.name))) {
      const st = await getScopedState(leg);
      const gap = Number.isFinite(st.zeroAt) ? now() - st.zeroAt : null;
      shrinkConfirmed = gap !== null && gap >= SCOPED_ZERO_CONFIRM_MIN_MS && gap < SCOPED_SHRINK_CONFIRM_MS;
      if (!shrinkConfirmed && (gap === null || gap >= SCOPED_SHRINK_CONFIRM_MS)) await patchScopedState(leg, { zeroAt: now() });
    }
    if (!verdict.accept && scopeValue && records.length > 0) {
      const st = await getScopedState(leg);
      shrinkConfirmed = Number.isFinite(st.shrinkRows) && Number.isFinite(st.shrinkAt)
        && now() - st.shrinkAt < SCOPED_SHRINK_CONFIRM_MS && sameShrinkCount(st.shrinkRows, records.length);
      if (!shrinkConfirmed) await patchScopedState(leg, { shrinkRows: records.length, shrinkAt: now() });
    }
    if (!verdict.accept && !shrinkConfirmed) {
      await clearStaging(db, leg.name, manifest);
      // A shrink refusal says "the copy held is the good one, keep using it"
      // (health.js vouchingRecord). That is only true of a copy something
      // already vouched for. One being RECOVERED after a refusal is not
      // served, and this must not be what puts it back in service.
      const wasVouched = !!vouchingRecord(await getLegHealth(db, leg.name));
      if (scopeValue && !wasVouched) {
        await recordLegFailed(db, leg.name, {
          path: leg.node, reason: "recovering", at: now(), state: "failed", retryable: true, keepVouched: false,
          detail: `read ${records.length} rows where ${held} were held before this copy stopped being served. `
            + "Not served yet; a second download that reads the same count will be believed.",
        });
        throw new MirrorSnapshotShrankError(leg.name, held, records.length);
      }
      await recordLegFailed(db, leg.name,
        shrankInfo({ path: leg.node, held, incoming: records.length, at: now() }));
      throw new MirrorSnapshotShrankError(leg.name, held, records.length);
    }

    // The swap, the health record and the staging drop, in ONE transaction.
    // The health record is stamped from the records being written because it
    // has to ride this very transaction; the count that comes back is
    // established independently, inside it.
    const meta = {
      ...healthyMeta(leg.name, { path: leg.node, rows: records.length, at }),
      [LAST_SYNC_META(leg.name)]: at,
      [`${SETUP_META_PREFIX}${leg.name}`]: {
        at, rows: records.length,
        pager: pagerStamp(scopeValue ? scopeTag(SCOPABLE_LEGS[leg.name], scopeValue) : null),
        ...(scopeValue ? { scope: scopeTag(SCOPABLE_LEGS[leg.name], scopeValue) } : {}),
      },
      // (What these rows ARE is not written here: the copy's identity is
      // applyLegScopes' alone, and this swap is fenced on it — captureFence.)
      ...(scopeValue ? { [scopedStateKey(leg)]: {} } : {}),
    };
    const deleteMetaKeys = stagingKeys(leg.name, manifest);
    let landed;
    try {
      landed = leg.store === "docs"
        ? await db.replacePrefixed("docs", leg.node, records, meta, { deleteMetaKeys })
        : await db.replaceAll(leg.store, records, meta, { deleteMetaKeys, guard: fence?.guard ?? null });
    } catch (err) {
      if (!(err instanceof MirrorWriteFencedError)) throw err;
      // The copy became another account's while this walk was finishing.
      // Nothing was written; these pages are nobody's now.
      await clearStaging(db, leg.name, manifest);
      throw new MirrorScopeChangedError(leg.name, "the copy's scope changed as it was being written");
    }

    // "The record says N" and "the store holds N" are two facts, and this is
    // where they are compared. A leg whose rows did not land as counted has
    // nothing trustworthy on disk and must not stay vouched for.
    if (landed !== records.length) {
      await recordLegFailed(db, leg.name, {
        path: leg.node, reason: "did-not-land", at: now(), state: "failed",
        retryable: true, keepVouched: false,
        detail: `wrote ${records.length} rows and the store holds ${landed}`,
      });
      throw new Error(
        `offline mirror: the "${leg.name}" swap wrote ${records.length} rows but the store holds ${landed}`,
      );
    }
    return { rows: landed };
  }

  // ── one leg's forward walk (the append-only legs) ─────────────────────────
  //
  // The SAME code for setup and for steady state. `maxPages` is the only
  // difference: setup walks to the end, a pass takes a couple.
  async function runRangeLeg(leg, { maxPages = Infinity } = {}) {
    const cursorMeta = CURSOR_META(leg.name);
    // Was this leg already vouched for before this walk? See the end.
    const wasSetUp = !!(await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`));
    // A keyRange cursor is a key. A tsRange cursor is a PAIR — { ts, key } —
    // because `ts` is not unique and a bare ts cursor makes every pass re-read
    // every row sharing the newest timestamp, for ever. See rtdbAdapter's
    // childPageConstraints. A cursor stored by an older build is a bare
    // string, which reads as { ts, key: null } and heals on the first page.
    let cursor = (await db.getMeta(cursorMeta)) ?? null;
    if (leg.feed === "tsRange" && typeof cursor === "string") cursor = { ts: cursor, key: null };
    let total = 0;
    let pages = 0;
    // Did the walk SEE the end (an empty or short page)? Not "did it stop
    // before maxPages": a short final page on the last allowed read is the
    // end too. (CodeRabbit, PR #631.)
    let reachedEnd = false;
    let startsFromNothing = cursor === null
      || (leg.feed === "tsRange" && (cursor.ts === null || cursor.ts === undefined) && !cursor.key);
    // Out of whole downloads for today: nothing is read at all.
    if (startsFromNothing) refuseIfOutOfDownloads(leg);

    for (; pages < maxPages; pages += 1) {
      const page = leg.feed === "keyRange"
        ? await adapter.readKeyPage(leg.node, { after: cursor, limit: leg.pageSize, big: true })
        : await adapter.readChildPage(leg.node, leg.tsField, {
          from: cursor?.ts ?? null, fromKey: cursor?.key ?? null,
          limit: leg.pageSize, big: true,
        });
      const entries = pageEntries(page);
      if (entries.length === 0) { reachedEnd = true; break; }
      // A history read from NO cursor is this leg's whole download (35 MB of
      // it), and it is counted like one — once rows have actually come back,
      // so an empty node asked every pass spends nothing. A walk from a stored
      // cursor is the same download carrying on.
      if (startsFromNothing) { takeDownloadSlot(leg); startsFromNothing = false; }

      const records = entries.map(([key, value]) => ({ key, value }));
      // THE NEXT CURSOR IS THE PAGE'S MAXIMUM IN THE QUERY'S OWN ORDER, found by
      // comparing, never by position. Taking "the last entry" is the #624
      // fleet download loop: the page arrived in key order, its last entry was
      // the row it had started from, and fifteen devices read the same 670 KB
      // page 319 times. See rtdbOrder.js.
      let nextCursor;
      let isAfter;
      if (leg.feed === "keyRange") {
        nextCursor = maxKey(records.map((r) => r.key));
        isAfter = (next, prev) => prev === null || prev === undefined || compareKeys(next, prev) > 0;
      } else {
        const pos = (r) => ({ value: r.value ? r.value[leg.tsField] : null, key: r.key });
        const top = records.map(pos).reduce((a, b) => (compareChildOrder(b, a) > 0 ? b : a));
        if (top.value !== null && typeof top.value === "object") {
          // RTDB orders objects last and startAt cannot name one. Refused
          // rather than turned into a cursor that re-reads from the start.
          throw new Error(`offline mirror: the "${leg.name}" row ${top.key} has an object for "${leg.tsField}" and cannot be a cursor`);
        }
        nextCursor = { ts: top.value ?? null, key: top.key };
        isAfter = (next, prev) => {
          const p = typeof prev === "string" ? { ts: prev, key: null } : prev;
          if (!p || !p.key && (p.ts === null || p.ts === undefined)) return true;
          // A cursor stored by an older build has no key: it means "from this
          // ts, inclusive", so anything at or after the ts is progress.
          if (!p.key) return compareChildValues(next.ts, p.ts) >= 0;
          return compareChildOrder({ value: next.ts, key: next.key }, { value: p.ts, key: p.key }) > 0;
        };
      }

      // A CAUGHT-UP LEG DOES NOT ADVANCE, AND THAT IS NORMAL. The ts bound is
      // inclusive, so a leg with nothing new gets back exactly the one row the
      // cursor names and the cursor legitimately stands still. That is the
      // steady state, not a fault.
      //
      // What IS a fault is a FULL page that does not advance: there is more to
      // read and the walk cannot reach it, so it would either loop for ever or
      // skip. With the cursor taken as the page's maximum that can only happen
      // if the server is not honouring the bound. Named, rather than hung —
      // and it throws BEFORE the page is written, so the next attempt resumes
      // from the same stored cursor rather than from the start.
      if (cursor && entries.length >= leg.pageSize && !isAfter(nextCursor, cursor)) {
        const where = leg.feed === "keyRange" ? `"${cursor}"` : `"${cursor.ts}"/"${cursor.key}"`;
        await recordLegFailed(db, leg.name, {
          path: leg.node, reason: "cursor-stuck", at: now(), state: "failed", retryable: false,
          detail: `a page from ${where} came back without advancing `
            + "the cursor. The walk cannot continue without either looping or skipping rows.",
        });
        throw new MirrorCursorStuckError(leg.name, leg.feed === "keyRange" ? cursor : cursor.ts);
      }

      const at = now();
      await db.putPage(leg.store, records, {
        cursorKey: cursorMeta,
        cursorValue: nextCursor,
        isAfter,
        metaEntries: { [LAST_SYNC_META(leg.name)]: at },
      });
      // Rows that were already held are not NEW. Counting them would make
      // every pass look like it found work and wake every reader for nothing.
      //
      // ONLY THE tsRange LEG HAS AN OVERLAP. Its bound is inclusive, so a
      // resumed page re-reads exactly the one row the cursor names. The
      // keyRange leg's bound is EXCLUSIVE (startAfter), so it has none — and
      // subtracting one there made a page of exactly ONE new row report zero,
      // which is the commonest case /insights_log has (one row per sale). The
      // reader signal then never fired and a screen sat on yesterday's total
      // until some later pass happened to bring two rows at once.
      // (Sonnet verification review, PR #618.)
      const overlap = leg.feed === "tsRange" && cursor?.key
        ? records.filter((r) => r.key === cursor.key).length : 0;
      total += records.length - overlap;
      cursor = nextCursor;
      onProgress({ phase: "range", leg: leg.name, rows: total });
      if (entries.length < leg.pageSize) { pages += 1; reachedEnd = true; break; }
    }

    const rowsNow = (await heldRows(db, leg.name)) ?? 0;
    if (rowsNow === 0 && !CAN_BE_EMPTY.has(leg.name)) {
      await recordLegFailed(db, leg.name, {
        path: leg.node, reason: "empty", at: now(), state: "failed", retryable: true,
      });
      throw new EmptyMirrorReadError(leg.name, leg.node);
    }
    const caughtUp = reachedEnd;
    // When this leg's walk last SAW the end of its node — what lets the census
    // check tell a history that has kept up from one still walking forward.
    if (caughtUp) rangeEndAt.set(leg.name, now()); else rangeEndAt.delete(leg.name);
    // A PARTIAL WALK NEVER VOUCHES FOR A LEG THAT WAS NOT SET UP. The pass
    // loop walks two pages at a time; it used to stamp the leg healthy and set
    // up after those two pages, so a history that had never been completely
    // downloaded was SERVED, the census then called it drift, and the repair
    // step never ran because the leg claimed to be set up. (Rashid and Asanda,
    // Pine, 21 Sep: "stock movements do not match" that never cleared.) Only a
    // walk that reached the end may set a leg up; a leg already set up keeps
    // its stamp as it moves forward.
    if (!caughtUp && !wasSetUp) return { rows: rowsNow, added: total, caughtUp };
    await db.setMetaMany({
      ...healthyMeta(leg.name, { path: leg.node, rows: rowsNow, at: now() }),
      [`${SETUP_META_PREFIX}${leg.name}`]: { at: now(), rows: rowsNow },
    });
    return { rows: rowsNow, added: total, caughtUp };
  }

  // ── THE SETUP DOWNLOAD ────────────────────────────────────────────────────
  //
  // One forced full download per device, blocking, automatic. No toggle, no
  // manual step.
  //
  // THE CHANGE CURSOR IS TAKEN FIRST, before any leg is read. A 104 MB
  // download takes minutes and anything written during it may or may not be in
  // what was read; starting the feed from the log's head AT THE START means
  // those writes are replayed afterwards — an upsert of a value that may
  // already be correct — where starting from the end would skip them silently
  // and for ever. Re-read what you might already have; never skip what you
  // might not.
  // `keepGoing` is asked BETWEEN LEGS, and it is what makes a 104 MB download
  // abandonable. The fleet kill switch can arrive in the middle of one, and a
  // device that has been told to stop mirroring must stop DOWNLOADING too —
  // otherwise the one control that is supposed to end an incident goes on
  // spending money on it for several minutes. Between legs rather than
  // mid-leg, so a leg is never half-swapped: the worst overrun is one leg.
  async function runSetup({ force = false, keepGoing = () => true } = {}) {
    if (setupRunning) return setupRunning;
    setupRunning = (async () => {
      const startedAt = now();
      const todo = [];
      // Parked by the census (censusParked): not complete, and not downloaded
      // again by a setup run either — that would be the storm with a reload in
      // the loop instead of a pass.
      const parked = force ? [] : await parkedLegs();
      for (const leg of MIRROR_LEGS) {
        if (parked.includes(leg.name)) continue;
        if (!force && await legIsSetUp(leg)) continue;
        todo.push(leg);
      }
      if (todo.length === 0 && parked.length) {
        throw new MirrorSetupIncompleteError(parked.map((leg) => ({ leg, reason: "count-drift" })));
      }
      if (todo.length === 0) {
        await db.setMeta(SETUP_DONE_META, { at: startedAt, legs: MIRROR_LEGS.length });
        return { alreadyDone: true, legs: [] };
      }

      // Only when the change feed has never run: re-taking it would rewind a
      // working cursor to the head of the log and skip everything between.
      if ((await db.getMeta(FEED_CURSOR_META)) === undefined) {
        await db.setMeta(FEED_CURSOR_META, await changeCursorAtSetupStart({ adapter }));
      }

      await retireOldPagerCopies();

      // ONE LEG FAILING NO LONGER STOPS THE OTHERS. A failed leg is recorded
      // and the download moves on; the setup is not done until every leg is,
      // and the error names every leg that is not.
      const done = [];
      const failed = [];
      for (let i = 0; i < todo.length; i += 1) {
        const leg = todo[i];
        if (!keepGoing()) return { alreadyDone: false, abandoned: true, legs: done, failed };
        onProgress({ phase: "setup", leg: leg.name, done: i, total: todo.length });
        let res;
        try {
          res = await attemptLeg(leg, () => (isAppendOnly(leg)
            ? runRangeLeg(leg)
            : downloadSnapshotLeg(leg, {
              // `staged`, never `rows` — see downloadSnapshotLeg. A page in
              // flight must not be reported in the field that means "finished".
              onPage: ({ staged }) => onProgress({
                phase: "setup", leg: leg.name, done: i, total: todo.length, staged,
              }),
            })));
        } catch (err) {
          failed.push({ leg: leg.name, reason: err?.name ?? "Error", message: err?.message ?? String(err), err });
          continue;
        }
        if (res === null) {
          const gate = legGate(leg.name);
          failed.push({ leg: leg.name, reason: gate.benched ? "gave-up" : "backing-off" });
          continue;
        }
        done.push({ leg: leg.name, rows: res.rows });
        onProgress({ phase: "setup", leg: leg.name, done: i + 1, total: todo.length, rows: res.rows });
      }
      // The FIRST real error is what is thrown — it is the one a caller (and
      // a test) can act on — carrying the full list of every leg that failed.
      for (const leg of parked) failed.push({ leg, reason: "count-drift" });
      if (failed.length) {
        const first = failed.find((f) => f.err)?.err ?? new MirrorSetupIncompleteError(failed);
        try { first.failedLegs = failed.map(({ err, ...f }) => f); } catch { /* frozen */ }
        // What this run DID download, for a caller that must verify it.
        try { first.downloadedLegs = done.map((d) => d.leg); } catch { /* frozen */ }
        throw first;
      }

      await db.setMeta(SETUP_DONE_META, { at: now(), legs: MIRROR_LEGS.length });
      return { alreadyDone: false, legs: done };
    })().finally(() => { setupRunning = null; });
    return setupRunning;
  }

  // A copy the old pager took stops being served NOW, not when its
  // replacement lands: it may be short, and the census could not see it.
  // Local only — it reads IndexedDB and writes health records, never RTDB — so
  // bootstrap runs it at start, before the serving hint is trusted.
  async function retireOldPagerCopies() {
    const retired = [];
    for (const leg of MIRROR_LEGS) {
      if (!isPagedSnapshot(leg)) continue;
      const marker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
      if (!marker || pagerIsCurrent(marker)) continue;
      await recordLegFailed(db, leg.name, {
        path: leg.node, reason: "re-paging", at: now(), state: "failed",
        retryable: true, keepVouched: false,
        detail: "this copy was taken by a pager that could stop one page early. Downloading it again.",
      });
      await db.deleteMetaMany([`${SETUP_META_PREFIX}${leg.name}`, SETUP_DONE_META]);
      retired.push(leg.name);
    }
    return retired;
  }

  // A leg counts as set up only if BOTH its setup marker and its health record
  // stand, and the health record is backed by rows actually in the store. A
  // marker alone is how a device walks past the setup screen into a blank app.
  async function legIsSetUp(leg) {
    const marker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
    if (!marker) return false;
    // Decided, not missing: see markNotPermitted.
    if (marker.notPermitted) return true;
    // Held, repaired once, and still short of the census: not set up, and not
    // to be downloaded again for it either. See censusParked.
    if (censusParked(marker)) return false;
    if (isPagedSnapshot(leg) && !pagerIsCurrent(marker)) return false;
    const health = await getLegHealth(db, leg.name);
    if (!health) return false;
    const rows = (await heldRows(db, leg.name)) ?? 0;
    // A shop's part (marker.scope) may be empty — see downloadSnapshotLeg.
    if (rows === 0 && !CAN_BE_EMPTY.has(leg.name) && !marker.scope) return false;
    return true;
  }

  async function setupState() {
    const marker = await db.getMeta(SETUP_DONE_META);
    const legs = [];
    for (const leg of MIRROR_LEGS) legs.push({ leg: leg.name, ready: await legIsSetUp(leg) });
    const ready = legs.every((l) => l.ready);
    return { done: !!marker && ready, ready, legs };
  }

  // ── THE STEADY-STATE PASS ─────────────────────────────────────────────────
  //
  // `signal` — was this pass asked for by the live change signal? Then it is
  // here for the CHANGE FEED: something was just written to a mutable node.
  // The two histories have their own forward cursors and nothing in a signal
  // says they moved — EXCEPT WHEN IT DOES. A sale writes a /stock row, an
  // /insights_log row and a /stock_movements row together, and the screens
  // that show it ("sold, refill it", Movement History, Insights) read the
  // histories. So a signal pass walks them:
  //   · at once, if this pass's feed applied a /stock row — that is a sale, or
  //     a transfer, and its movement is waiting;
  //   · within SIGNAL_RANGE_FLOOR_MS, if the feed has applied anything at all
  //     since they were last walked (the 60-second floor, which signals would
  //     otherwise starve);
  //   · and every SIGNAL_RANGE_EVERY_MS regardless.
  // What is left to skip is the signal pass whose records were other nodes'
  // edits — a display re-check, a refill run, an order status — thousands of
  // them on a busy afternoon, each of which used to pay two range reads that
  // came back with the one row the cursor already named. The floor-cadence
  // pass (no signal) walks them every time, as before.
  let feedPageSize = CHANGE_PAGE_SIZE;
  // ── WHICH WAY THE FEED IS READ (feedRest.js has the measurements) ─────────
  // On the socket, always, until the socket fails to answer in time. Then over
  // its own request, from that same moment, until the feed is level AND the
  // socket has answered one small question again (socketAnswers).
  let offSocket = false;
  // ── AHEAD OF THE SOCKET ───────────────────────────────────────────────────
  // The SDK answers a get() from MEMORY when a live listener covers the path.
  // On the socket that is safe: a change always arrives before its log record.
  // Off it, the feed can apply a change the socket has not delivered yet, and
  // a download answered from that memory would put the older row back, with
  // the cursor already past the change: wrong for good. So from the first page
  // read beside the socket until the socket itself has answered a real read
  // (a log page, which no listener covers), nothing is downloaded or repaired.
  let ahead = false;
  let restPage = null;        // a page being read beside the socket right now
  const tellBeside = () => { try { onBesideSocket(offSocket || ahead); } catch { /* the listener's bug */ } };
  const downloading = () => MIRROR_LEGS.some((l) => !isAppendOnly(l) && inFlight.has(l.name));
  async function socketLevel(legName) {
    if (restPage) await restPage.catch(() => {});
    if (!offSocket && !ahead) return;
    if (!(await socketAnswers())) throw new MirrorOfflineError(legName);
    backOnSocket();
  }
  const backOnSocket = () => { offSocket = false; ahead = false; tellBeside(); };
  let restOffUntil = 0;
  let startAsked = false;
  // Never beside a download under way (the setup loop's): its pages come from
  // the socket, and would be swapped in over what the feed had just written.
  const restReady = () => !!adapter.feedRest && now() >= restOffUntil && !downloading();
  const leaveSocket = () => { offSocket = true; tellBeside(); };
  async function socketAnswers() {
    // Something asked earlier is still in the queue: so would this be.
    if ((adapter.socketWaitingSince?.() ?? null) !== null) return false;
    try {
      await adapter.readKeyPage(CHANGES_ROOT, { after: (await db.getMeta(FEED_CURSOR_META)) ?? null, limit: 1 });
      return true;
    } catch { return false; }
  }
  const shrinkFeedPage = () => { feedPageSize = feedPageSize > FEED_SMALL_PAGE ? FEED_SMALL_PAGE : FEED_TINY_PAGE; };

  // One page of the feed, whichever way it is being read. A page is applied by
  // the same code either way, so the cursor, the order and the "all of it or
  // none of it" rule are the same.
  async function feedPage(opts, scopeOf) {
    const socketRow = (leg, key, more = {}) => adapter.readPath(rowPath(leg, key), { ...scopeOf(leg), ...more });
    if (!offSocket || !restReady()) {
      try {
        const res = await runChangeFeedPage({ ...opts, pageSize: feedPageSize, readRow: (leg, key) => {
          const o = scopeOf(leg);
          return o ? adapter.readPath(rowPath(leg, key), o) : adapter.readPath(rowPath(leg, key));
        } });
        if (ahead) { ahead = false; tellBeside(); }     // the socket answered for this page
        return res;
      } catch (err) {
        if (err?.name !== "OfflineTimeoutError") throw err;
        shrinkFeedPage();
        if (!restReady()) throw err;
        leaveSocket();        // …and the same page is asked for again, now
      }
    }
    ahead = true;
    tellBeside();
    try {
      restPage = runChangeFeedPage({
        ...opts, pageSize: feedPageSize,
        readPage: (path, o) => adapter.feedRest.readKeyPage(path, o),
        readRow: async (leg, key) => {
          // A shop's own part of a node can only be asked for on the socket:
          // waited for as long as it takes to reach the front of the queue.
          if (scopeOf(leg)?.scope) return socketRow(leg, key, { big: true });
          // Refused here is not refused (every account may read every other
          // leg; an expired token is told the same): the page is given up, not
          // the row, and all of it is read again on the socket.
          return adapter.feedRest.readPath(rowPath(leg, key));
        },
      });
      return await restPage;
    } catch (err) {
      if (err?.name === "OfflineTimeoutError") {
        shrinkFeedPage();
        // Neither way answered: the next pass starts with the socket again, so
        // a phone is never left on a way in that does not work for it.
        if (/key page/.test(err.message ?? "")) { offSocket = false; tellBeside(); }
      } else if (err?.name === "FeedRestError") {
        // Back to the socket, and not only for the minute: passes come a minute
        // apart, so by the next one the minute is over and it would be HTTPS
        // again, failing, for as long as the socket was not asked.
        restOffUntil = now() + FEED_REST_OFF_MS;
        offSocket = false;
        tellBeside();
      }
      throw err;
    } finally { restPage = null; }
  }
  async function runPass({ signal = false, onFeed = null } = {}) {
    const report = { feed: null, range: [], census: null, errors: [] };
    // Counted outside the try: pages already applied when a later one fails
    // are on disk, and their screens must hear of them.
    let applied = 0;
    let deleted = 0;
    const paths = [];

    // 1. The change feed, which is what keeps eighteen legs true — unless it
    // is backing off or benched after stuck pages (FEED_LEDGER).
    // Has the feed read to the END of the log in this pass? The census is only
    // comparable with a copy that has (checkCensus).
    let feedCaughtUp = false;
    let lineDown = false;
    const feedGate = legGate(FEED_LEDGER);
    if (!feedGate.ok) {
      report.feed = { applied: 0, deleted: 0, paths: [], skipped: feedGate.benched ? "benched" : "backing-off" };
    } else try {
      if (!startAsked) {
        startAsked = true;
        try { if (startOffSocket()) leaveSocket(); } catch { /* on the socket, as ever */ }
      }
      // NO CURSOR AT ALL is not "start from the beginning". It means the
      // cursor was lost (an older build dropped it on expiry; a browser emptied
      // the database under a running tab), and reading the log from its first
      // record would replay thirty days of changes row by row — and then find
      // that first page's own cursor already past retention. See
      // resetFeedCursor.
      if ((await db.getMeta(FEED_CURSOR_META)) === undefined) {
        const marked = await resetFeedCursor("cursor-lost",
          "this device had no change cursor, so changes may have been missed.");
        if (marked.length) report.errors.push({ where: "feed", reason: "cursor-lost" });
      }
      let caughtUp = false;
      const refusedLegs = [];
      const lastFences = new Map();
      for (let i = 0; i < FEED_PAGES_PER_PASS; i += 1) {
        // The scope of every scopable leg, captured ONCE for this page and
        // named on each row read; a row that is not that scope's is "not
        // there"; and if the account changed meanwhile nothing is applied.
        const pageScopes = new Map(MIRROR_LEGS.filter((l) => SCOPABLE_LEGS[l.name]).map((l) => [l.name, sessionScope(l)]));
        // …and each such copy's identity, the guard its rows are written under.
        const pageFences = new Map();
        for (const name of pageScopes.keys()) pageFences.set(name, await captureFence(LEG_BY_NAME[name]));
        for (const [name, f] of pageFences) lastFences.set(name, f);
        const res = await feedPage({
          db, adapter, now,
          screenRow: (leg, value) => {
            const sc = pageScopes.get(leg.name);
            if (!sc || value === null || value === undefined) return value;
            return typeof value === "object" && value[SCOPABLE_LEGS[leg.name]] === sc ? value : null;
          },
          mayCommit: () => [...pageScopes].every(([name, v]) => sessionScope(LEG_BY_NAME[name]) === v),
          // A copy still labelled as another account's part takes no rows
          // read for this one: its guard can never pass.
          writeGuard: (leg) => {
            const f = pageFences.get(leg.name);
            if (!f) return null;
            return f.value === pageScopes.get(leg.name) ? f.guard : { key: f.guard.key, test: () => false };
          },
        }, (leg) => (pageScopes.has(leg.name) ? { scope: pageScopes.get(leg.name) } : null));
        applied += res.applied;
        deleted += res.deleted;
        paths.push(...res.paths);
        // A refused row's repair obligation is recorded NOW, with this page
        // (whose cursor has just moved past it) — not after the loop, where a
        // later page's failure would never reach it. A crash between the
        // page's commit and this line is the one window left, and costs the
        // next daily re-walk, not a wrong order for good.
        const refusedNow = new Set();
        for (const sk of res.skipped ?? []) {
          if (sk.why === "not-permitted" && sk.leg) { refusedLegs.push(sk.leg); refusedNow.add(sk.leg); }
        }
        for (const name of refusedNow) {
          const refusedLeg = LEG_BY_NAME[name];
          if (refusedLeg && sessionScope(refusedLeg) && !(await notPermitted(refusedLeg))) await markDirty(refusedLeg);
        }
        caughtUp = res.done;
        if (res.done) break;
      }
      // `caughtUp`: read to the END of the log, not merely "this pass worked".
      report.feed = { applied, deleted, paths, caughtUp };
      if (offSocket || ahead) {
        report.feed.offSocket = true;
      }
      feedPageSize = CHANGE_PAGE_SIZE; // a whole pass got through: full pages again
      failures.delete(FEED_LEDGER);
      // A row this account was refused means the leg's copy can no longer be
      // kept current FOR THIS ACCOUNT: it stops being served, never deleted.
      for (const name of new Set(refusedLegs)) {
        const refusedLeg = LEG_BY_NAME[name];
        // A SCOPED copy is not torn down for one refused row: a request made
        // as the account signs out, or with a token that has just expired, is
        // refused exactly like a rule that says no. The row is noted as
        // missed and the re-walk (step 5) both repairs it and decides, by
        // asking again, whether the refusal is real.
        if (sessionScope(refusedLeg) && !(await notPermitted(refusedLeg))) continue;   // recorded per page, above
        await markNotPermitted(refusedLeg, new Error("permission_denied (change feed)"), lastFences.get(name) ?? null);
      }
      // A feed that works again has replayed everything since the cursor it
      // was stuck on (the cursor never moved while it was stuck), so the legs
      // it had to stop serving are current again and are vouched for again —
      // once it has read to the END, not after four pages of a longer backlog.
      if (caughtUp) await reserveChangeFedLegs();
      feedCaughtUp = caughtUp;
    } catch (err) {
      if (err instanceof CursorExpiredError) {
        // The honest wall. Every change-fed leg this device holds is marked
        // for a fresh download, and the feed starts again from the head of the
        // log — taken NOW, before any of those legs is read.
        try {
          await resetFeedCursor("cursor-expired", err.message);
          report.errors.push({ where: "feed", reason: "cursor-expired" });
        } catch (resetErr) {
          // Could not reach the log to take a new cursor: nothing has been
          // changed, and the next pass meets the same wall and tries again.
          report.errors.push({ where: "feed", reason: resetErr.name, message: resetErr.message });
        }
      } else if (err instanceof FeedPageAbandonedError) {
        // The account (or the copy's scope) changed under the page. Nothing
        // was written and the cursor has not moved; not a failure of the feed.
        // Stores the page had already written before a later one was fenced
        // are on disk: say so, so their readers are woken (the cursor, and the
        // feed's freshness, are not touched).
        const c = err.committed ?? {};
        report.feed = { applied: applied + (c.applied ?? 0), deleted: deleted + (c.deleted ?? 0), paths: [...paths, ...(c.paths ?? [])], skipped: "scope-changed", ...(ahead ? { offSocket: true } : {}) };
      } else if (err instanceof FeedCursorStuckError) {
        // Counted like a leg; a timeout is not (it costs no page, and the
        // pass backoff already spaces it).
        await noteLegFailure({ name: FEED_LEDGER, node: CHANGES_ROOT, pseudo: true }, err);
        if (!legGate(FEED_LEDGER).ok && legGate(FEED_LEDGER).benched) await unserveChangeFedLegs(err);
        report.errors.push({ where: "feed", reason: err.name, message: err.message });
      } else {
        // (feedPage has already made the next page smaller.)
        if (err?.name === "OfflineTimeoutError" || err?.name === "FeedRestError") lineDown = true;
        if (applied + deleted > 0) report.feed = { applied, deleted, paths, skipped: "failed", ...(ahead ? { offSocket: true } : {}) };
        report.errors.push({ where: "feed", reason: err.name, message: err.message });
      }
    }

    // The feed step is done: say so NOW, not after the range walks — a range
    // leg can take its full 90 s timeout, and the "Updating…" pill must not
    // wait on a leg that has nothing to do with it (resumeFreshness.js).
    if (onFeed) {
      try { onFeed(report.feed, report.errors.some((e) => e.where === "feed")); } catch { /* the pass goes on */ }
    }

    // MORE OF THE LOG IS WAITING: the next pass reads on at once (bootstrap),
    // and nothing else stands in its way. The histories, the census and any
    // repair are done by the pass that reaches the end.
    if (report.feed && !report.feed.skipped && !feedCaughtUp) {
      report.census = { skipped: "feed-behind" };
      report.repaired = null;
      return report;
    }

    // Level, but beside the socket. The histories, the census and the repairs
    // are all read ON it: behind a queue each would wait out its 90 s, count as
    // a failure and be benched. They wait until the socket answers again, and
    // the feed goes on being read every minute meanwhile.
    // Whatever ended the feed step (an account change, an expired cursor), and
    // for a second reason: see AHEAD OF THE SOCKET.
    if (!lineDown && (offSocket || ahead)) {
      if (!(await socketAnswers())) return report;
      backOnSocket();
    }

    // The log timed out: the histories would each wait on the same line (up to
    // 90 s), and reopening it comes after this pass. The retry walks them.
    if (lineDown) return report;

    // 2. The two forward walks.
    const feedPaths = report.feed?.paths ?? [];
    if ((report.feed?.applied ?? 0) + (report.feed?.deleted ?? 0) > 0) appliedSinceRangeWalk = true;
    const stockPrefix = `${LEG_BY_NAME.stock.node}/`;
    const sinceWalk = rangeWalkedAt === null ? Infinity : now() - rangeWalkedAt;
    const walkRanges = !signal
      || feedPaths.some((path) => path.startsWith(stockPrefix))
      || (appliedSinceRangeWalk && sinceWalk >= SIGNAL_RANGE_FLOOR_MS)
      || sinceWalk >= SIGNAL_RANGE_EVERY_MS;
    if (walkRanges) { rangeWalkedAt = now(); appliedSinceRangeWalk = false; }
    else report.rangeSkipped = "signal";
    for (const leg of (walkRanges ? MIRROR_LEGS.filter(isAppendOnly) : [])) {
      if (await notPermitted(leg)) continue;
      try {
        const res = await attemptLeg(leg, () => runRangeLeg(leg, { maxPages: RANGE_PAGES_PER_PASS }));
        if (res === null) continue;            // backing off, or benched this session
        report.range.push({ leg: leg.name, added: res.added });
      } catch (err) {
        report.errors.push({ where: leg.name, reason: err.name, message: err.message });
      }
    }

    // 3. The outside opinion.
    const fresh = { feedCaughtUp };
    try { report.census = await checkCensus(fresh); }
    catch (err) { report.errors.push({ where: "census", reason: err.name, message: err.message }); }

    // 4. ANYTHING THAT NEEDS DOWNLOADING AGAIN, DOWNLOADED AGAIN.
    //
    // A census drift and an expired cursor both drop a leg's setup marker and
    // say "downloading this leg again" — and nothing did. runSetup was only
    // ever called by the setup screen at gate time, so a drifted leg fell back
    // to whole-node LIVE reads (the expensive path this work exists to remove)
    // and stayed there until the next reload, which would then block the whole
    // app behind a 35 MB download, possibly mid-trade.
    // (Fable-vs-spec review, PR #618.)
    //
    // Repairing inside the pass fixes both halves: the leg comes back without
    // anyone pressing anything, and it never becomes a blocking screen in the
    // middle of a trading day. ONE leg per pass, smallest first, so a repair
    // cannot monopolise a device.
    try {
      report.repaired = mayRepair() ? await repairOneLeg(fresh) : null;
    } catch (err) {
      report.errors.push({ where: "repair", reason: err.name, message: err.message });
    }

    // 5. A SHOP'S PART OF A NODE, WALKED AGAIN IF IT IS A DAY OLD.
    // (SCOPED_REWALK_MS.) Not on a pass that repaired something, and only
    // where repairs are allowed at all.
    if (!report.repaired && mayRepair()) {
      try {
        const rewalked = await rewalkScopedLegs();
        if (rewalked.length) report.rewalked = rewalked;
      } catch (err) {
        report.errors.push({ where: "rewalk", reason: err.name, message: err.message });
      }
    }

    return report;
  }

  // ── WHEN A RE-WALK DOES NOT GO THROUGH ─────────────────────────────────────
  //
  // Every failure leaves the copy, its marker and its serving exactly as they
  // were, and is remembered where a reload cannot forget it (scopedState):
  //
  //   · the first failure waits SCOPED_REWALK_RETRY_MS, a second in a row
  //     waits SCOPED_REWALK_LONG_RETRY_MS;
  //   · a failed walk that spent a download slot is the only one that does
  //     for a day — the retry inside that day spends none, so a re-walk that
  //     keeps failing costs the shared bound (setup and repairs use it too)
  //     ONE slot a day, and at most two walks;
  //   · a walk the SHRINK guard refuses is recorded in the leg's health
  //     (REWALK_FAILED — vouched for and served, but visible in the device's
  //     `guard`), and if the NEXT walk comes back with the very same count it
  //     is believed: a shop whose orders really did drop is not held to the
  //     old number for ever. Two walks that disagree wait a day.
  //   · a walk that is REFUSED is, the first time, an ordinary failure. RTDB
  //     says permission_denied to a request made while signing out, with an
  //     expired token, or rejected by App Check, exactly as it does for a
  //     rule that says no. It is called real only when the account is still
  //     the one the walk began for, a ONE-ROW probe is refused as well, and
  //     the next re-walk (an hour later) meets the same two refusals. Then
  //     the copy stops being served and the device says so
  //     (SCOPED_READ_REFUSED) — and every SCOPED_REFUSED_RETRY_MS it asks
  //     for one row again, and comes back by itself when that is answered.
  async function rewalkScopedLegs() {
    const out = [];
    for (const leg of MIRROR_LEGS) {
      if (!SCOPABLE_LEGS[leg.name] || leg.store === "docs" || !isPagedSnapshot(leg)) continue;
      const scopeValue = sessionScope(leg);
      if (!scopeValue) continue;
      if (!inUse() || isBusy()) continue;
      if (inFlight.has(leg.name) || !legGate(leg.name).ok) continue;
      // RESERVED at once, before any await: the checks below read the meta
      // store, and another caller (attemptLeg for this leg) must not slip in
      // between them and the walk. Replaced by the walk's own promise, and
      // removed on EVERY way out of this iteration, a `continue` included.
      let release;
      const reservation = new Promise((r) => { release = r; });
      inFlight.set(leg.name, reservation);
      try {
        const marker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
        const tag = scopeTag(SCOPABLE_LEGS[leg.name], scopeValue);
        const st = await getScopedState(leg);
        const health = await getLegHealth(db, leg.name);

        // REALLY REFUSED: one row, every six hours. Answered → the marker goes
        // and the ordinary repair downloads the copy on the next pass.
        if (marker?.notPermitted) {
          if (!(typeof health?.detail === "string" && health.detail.startsWith(SCOPED_READ_REFUSED))) continue;
          if (now() - (st.probeAt ?? health.at ?? 0) < SCOPED_REFUSED_RETRY_MS) continue;
          const answer = await probeScoped(leg, scopeValue);
          if (answer === "answered" && sessionScope(leg) === scopeValue) {
            await db.setMetaMany({ [scopedStateKey(leg)]: {} }, {
              deleteKeys: [`${SETUP_META_PREFIX}${leg.name}`, SETUP_DONE_META],
            });
            out.push({ leg: leg.name, ok: true, restored: true });
          } else {
            await patchScopedState(leg, { probeAt: now() });
          }
          continue;
        }

        // Only a copy that is set up, for THIS scope, and vouched for. Anything
        // else is the ordinary download's business (repairOneLeg).
        if (!marker || marker.scope !== tag || !Number.isFinite(marker.at)) continue;
        if (!vouchingRecord(health)) continue;
        const due = st.dirty === true || now() - marker.at >= SCOPED_REWALK_MS + rewalkJitterMs;
        if (!due) continue;
        // A missed change is owed ONE attempt whatever back-off is running: a
        // day's wait after two short walks must not also be a day in which an
        // order's change is not shown.
        const owedForMiss = st.dirty === true && st.dirtyTried !== true;
        if ((st.notBefore ?? 0) > now() && !owedForMiss) continue;
        // Within a day of a failed walk that spent a slot, the retry spends none.
        const needSlot = !(Number.isFinite(st.failSlotAt) && now() - st.failSlotAt < SCOPED_REWALK_LONG_RETRY_MS);
        // Out of downloads for today: not an error, simply not today.
        if (needSlot && downloadLedger.remaining(leg.name) <= 0) {
          await patchScopedState(leg, { notBefore: now() + SCOPED_REWALK_RETRY_MS });
          continue;
        }
        // The owed walk is spent only now that a walk is really going to start.
        if (owedForMiss) await patchScopedState(leg, { dirtyTried: true });

        const p = rewalkOneScopedLeg(leg, scopeValue, tag, st, needSlot).finally(() => { inFlight.delete(leg.name); });
        inFlight.set(leg.name, p);
        out.push({ leg: leg.name, ...(await p) });
      } finally {
        if (inFlight.get(leg.name) === reservation) inFlight.delete(leg.name);
        release(null); // callers read null as "not attempted this time"; undefined would throw on res.rows
      }
    }
    return out;
  }

  // The walk itself. Held in memory, not staged: it is one shop's rows, and a
  // walk interrupted by a closed tab is simply done again next time — nothing
  // is written until every page is in.
  async function rewalkOneScopedLeg(leg, scopeValue, tag, st, needSlot) {
    const at = now();
    const records = [];
    let after = null;
    let first = true;
    let tookSlot = false;
    // Remember the failure; change nothing else. `visible` also records it in
    // the leg's health, over the record that vouches for the copy.
    //
    // THE WAIT IS AN HOUR, unless the walk reached a VERDICT about the data
    // (`verdict`: shrank, foreign-row) for the second time running — then a
    // day. A timeout or a dropped line is not a verdict and never lengthens
    // it: a tablet on a bad line would otherwise go a day between tries.
    const failed = async (why, extra = {}, { backoff = null, visible = null, patch = {}, verdict = false } = {}) => {
      // The copy is somebody else's now: this walk leaves no mark on it.
      if (why === "scope-changed") return { ok: false, why, ...extra };
      const verdictFails = verdict ? (st.verdictFails ?? 0) + 1 : (st.verdictFails ?? 0);
      await patchScopedState(leg, {
        verdictFails,
        // A refusal counts toward "real" only if the NEXT attempt confirms it.
        // Anything else in between — a timeout, a probe that could not be
        // put, a walk that went wrong some other way — starts the count again.
        strikes: 0,
        notBefore: now() + (backoff ?? (verdict && verdictFails >= 2 ? SCOPED_REWALK_LONG_RETRY_MS : SCOPED_REWALK_RETRY_MS)),
        ...(tookSlot ? { failSlotAt: now() } : {}),
        ...patch,
      });
      if (visible) {
        await recordLegFailed(db, leg.name, {
          path: leg.node, reason: visible.reason ?? REWALK_FAILED, at: now(), state: "failed",
          retryable: true, detail: visible.detail,
        });
      }
      return { ok: false, why, ...extra };
    };

    // THE CONNECTION MUST BE UP FOR THE WHOLE WALK. Offline, the SDK answers a
    // get() with nothing — and "nothing" from a walk is an empty shop, or a
    // shop that ends at whichever page the line dropped on. Asked before the
    // first page and after every page; one "no" and nothing is written.
    if (!isOnline()) return failed("offline");
    // The copy's identity as this walk begins (the guard on its swap), and
    // where the change feed stood (what is replayed after the swap).
    const fence = await captureFence(leg);
    if (!fence || fence.value !== scopeValue) return failed("scope-changed");
    const feedCursorAtStart = await db.getMeta(FEED_CURSOR_META);
    try {
      for (;;) {
        // The scope this walk began for, named on every page.
        const page = await adapter.readKeyPage(leg.node, {
          after, limit: leg.pageSize, big: true, scope: scopeValue,
        });
        if (!isOnline()) return failed("offline");
        if (first) {
          if (needSlot) { takeDownloadSlot(leg); tookSlot = true; }
          first = false;
        }
        const keys = pageEntries(page).map(([k]) => k);
        if (keys.length === 0) break;
        const lastKey = maxKey(keys);
        if (after !== null && compareKeys(lastKey, after) <= 0) return failed("cursor-stuck");
        records.push(...flattenPage(leg, page).rows);
        after = lastKey;
        if (keys.length < leg.pageSize) break;
      }
    } catch (err) {
      if (!isPermissionDenied(err)) return failed(err?.name ?? "Error", { message: err?.message ?? String(err) });
      // REFUSED. Is it this account, still? And is ONE row refused too?
      if (sessionScope(leg) !== scopeValue) return failed("scope-changed", {}, { backoff: SCOPED_REWALK_RETRY_MS });
      const probe = await probeScoped(leg, scopeValue);
      // …and again after the probe's own wait: a refusal is never recorded
      // against a walk whose account has gone.
      if (sessionScope(leg) !== scopeValue) return failed("scope-changed");
      if (probe !== "refused") {
        return failed("refused-unconfirmed", {}, {
          backoff: SCOPED_REWALK_RETRY_MS, patch: probe === "answered" ? { strikes: 0 } : {},
        });
      }
      const strikes = (st.strikes ?? 0) + 1;
      if (strikes < 2) {
        return failed("refused-unconfirmed", {}, { backoff: SCOPED_REWALK_RETRY_MS, patch: { strikes } });
      }
      // Twice, an hour apart, walk and probe both: the rule no longer answers
      // this account's own query. Unserved, and reported.
      const written = await markNotPermitted(leg, err, fence, { [scopedStateKey(leg)]: { probeAt: now() } });
      if (!written) return failed("scope-changed");
      return { ok: false, why: "not-permitted" };
    }

    // Everything from here is LOCAL work and the swap. A rejection in any of
    // it (IndexedDB, quota) is a failed walk like any other — remembered, with
    // the slot it spent, so the next pass does not simply download again.
    try {
      // The account changed under the walk: these rows are not for whoever is
      // signed in now.
      if (sessionScope(leg) !== scopeValue) return failed("scope-changed", {}, { backoff: SCOPED_REWALK_RETRY_MS });
      // Every row is this scope's, or none of them is written.
      if (foreignRow(leg, scopeValue, records)) {
        return failed("foreign-row", {}, {
          verdict: true,
          visible: {
            reason: FOREIGN_ROW,
            detail: `a row that is not ${SCOPABLE_LEGS[leg.name]}=${scopeValue} came back in the daily re-walk. Nothing was written.`,
          },
        });
      }

      const held = (await heldRows(db, leg.name)) ?? 0;
      // A COPY THAT HOLDS ROWS IS NEVER REPLACED BY NOTHING. The shrink guard
      // allows a small absolute drop, so for a shop with twenty orders "zero"
      // is inside its allowance — and zero is exactly what a dead line reads.
      // So it is not put to that guard at all, and it never "confirms" the next
      // zero either: however many walks say so, an empty answer does not swap
      // out a copy. (A shop whose orders really go has each one removed by the
      // change feed; a copy that is already empty stays empty.)
      if (records.length === 0 && held > 0) {
        return failed("empty", { held, incoming: 0 }, {
          visible: { detail: `the daily re-walk read no rows where ${held} are held. Kept the copy.` },
        });
      }
      // A SNAPSHOT MAY NEVER SHRINK QUIETLY — the same guard as a download. A
      // walk that comes back far shorter than the copy is more likely a short
      // read than a shop that lost a third of its orders overnight… unless the
      // walk before it, recently, said exactly the same thing.
      //
      // AND A SMALL SHOP GETS THE SAME CARE AS A BIG ONE. That guard's allowance
      // has an absolute floor, so a copy of twenty rows would accept a walk of
      // three at once. Here, a drop of more than SCOPED_DROP_ROWS rows AND more
      // than SCOPED_DROP_SHARE of what is held is never taken on one walk's
      // word, whatever the size. (Orders that go through the change feed have
      // already left the copy and are not a drop at all.)
      const drop = held - records.length;
      const bigDrop = drop > SCOPED_DROP_ROWS && drop > held * SCOPED_DROP_SHARE;
      if (bigDrop || !shrinkVerdict({ held, incoming: records.length }).accept) {
        const recent = Number.isFinite(st.shrinkRows) && Number.isFinite(st.shrinkAt)
          && now() - st.shrinkAt < SCOPED_SHRINK_CONFIRM_MS;
        if (!(recent && sameShrinkCount(st.shrinkRows, records.length))) {
          return failed("shrank", { held, incoming: records.length }, {
            verdict: true,
            patch: { shrinkRows: records.length, shrinkAt: now() },
            visible: {
              detail: `the daily re-walk read ${records.length} rows where ${held} are held. Kept the copy; `
                + "a second walk that reads the same count will be believed.",
            },
          });
        }
      }
      // A change missed WHILE this walk ran (another tab's feed, the access
      // check) may sit on a page already read: the flag outlives the swap.
      const before = new Set((await db.getAllKeys(leg.store)).map(String));
      const incoming = new Set(records.map((r) => String(r.key)));
      let added = 0;
      let removed = 0;
      for (const k of incoming) if (!before.has(k)) added += 1;
      for (const k of before) if (!incoming.has(k)) removed += 1;

      const meta = {
        ...healthyMeta(leg.name, { path: leg.node, rows: records.length, at }),
        [LAST_SYNC_META(leg.name)]: at,
        [`${SETUP_META_PREFIX}${leg.name}`]: {
          at, rows: records.length, pager: pagerStamp(tag), scope: tag, rewalkedAt: at,
        },
        // A walk that went through owes nothing: no back-off, no strikes —
        // except a miss that happened during it (above): the next pass walks.
        // …and, DURABLY IN THIS TRANSACTION, that the copy still owes a replay
        // of what the feed carried while the walk read: an interruption
        // between this swap and the replay leaves a walk owed, not a copy
        // quietly holding rows the feed had already corrected. Cleared only
        // after the replay lands (clearReplayOwed).

      };
      // ONE transaction: clear, write, stamp. A reader sees the old rows or the
      // new ones.
      // FENCED on the copy's identity: if applyLegScopes made this store another
      // account's during any await above, this writes nothing (db.js `fenced`).
      // The scoped state is MERGED inside the swap's transaction, from what is
      // stored THEN: a miss another tab recorded while this walk was reading
      // (at or after it began — a miss in the very millisecond it started
      // costs one more walk; losing it would cost a wrong order on a screen)
      // is kept, and only the replay obligation this swap creates is added.
      const landed = await db.replaceAll(leg.store, records, meta, {
        guard: fence.guard,
        mergeMeta: [{
          key: scopedStateKey(leg),
          fn: (prev) => {
            const p = prev ?? {};
            const missed = p.dirty === true && Number.isFinite(p.dirtyAt) && p.dirtyAt >= at;
            return {
              ...carryOverflow(p),
              ...(missed
                ? { dirty: true, dirtyAt: p.dirtyAt, dirtyTried: false }
                : { dirty: true, dirtyAt: at, dirtyTried: false, ownDirtyAt: at }),
              replayOwed: true,
            };
          },
        }],
      });
      if (landed !== records.length) {
        await recordLegFailed(db, leg.name, {
          path: leg.node, reason: "did-not-land", at: now(), state: "failed",
          retryable: true, keepVouched: false,
          detail: `the daily re-walk wrote ${records.length} rows and the store holds ${landed}`,
        });
        return { ok: false, why: "did-not-land" };
      }
      // WHAT THE FEED CARRIED WHILE THIS WALK WAS READING. Another tab's feed
      // may have applied an order's change after this walk read that order's
      // page — and moved the shared cursor past the record, so no later pass
      // would bring it back. There is no cross-tab lock to take, so the window
      // is replayed: every change record since the cursor this walk started at
      // is read again and its row applied over the swap.
      const walkValues = new Map(records.map((r) => [String(r.key), r.value]));
      const replay = await replayLegSince(leg, feedCursorAtStart, scopeValue, fence.guard, {
        at, tag, walkValues,
      });
      if (replay.complete) await clearReplayOwed(leg);
      return { ok: true, rows: replay.rows ?? landed, added, removed, ...(replay.replayed ? { replayed: replay.replayed } : {}) };
    } catch (err) {
      if (err instanceof MirrorWriteFencedError) return failed("scope-changed");
      return failed(err?.name ?? "Error", { message: err?.message ?? String(err) });
    }
  }

  // The rows of ONE leg named by change records after `cursor`, read again
  // and written over the copy (see rewalkOneScopedLeg). Bounded: a backlog
  // longer than REWALK_REPLAY_PAGES, or any read that fails, is not chased —
  // the copy is flagged as having missed something and walked again.
  // A replay that could not cover its WINDOW (a log longer than the pages it
  // reads) leaves the walk the swap already owes (see the swap's scoped state)
  // standing — but ONCE per day, not once per overflowing walk: the mark is
  // remembered in the leg's scoped state, which the next commit carries
  // forward (carryOverflow), so a shop whose changes outrun every walk is not
  // walked again and again up to the day's download slots. Returns true when
  // this is the first overflow in the day (the owed walk stands), false when
  // it is not (the owed mark is let go). A replay that merely FAILED to read
  // never comes through here: it leaves the owed walk standing and costs the
  // once-a-day allowance nothing.
  const markOverflow = async (leg) => {
    const st = await getScopedState(leg);
    if (Number.isFinite(st.replayOverflowAt) && now() - st.replayOverflowAt < SCOPED_REWALK_MS) return false;
    await patchScopedState(leg, { replayOverflowAt: now() });
    return true;
  };
  const carryOverflow = (st) => (Number.isFinite(st.replayOverflowAt) && now() - st.replayOverflowAt < SCOPED_REWALK_MS
    ? { replayOverflowAt: st.replayOverflowAt } : {});
  // The replay landed: the walk its swap owed is no longer owed — unless a
  // miss was recorded since (its own dirtyAt), which stays.
  const clearReplayOwed = (leg) => db.rewriteMeta(scopedStateKey(leg), (prev) => {
    if (!prev || prev.replayOwed !== true) return undefined;
    const { replayOwed, ownDirtyAt, ...rest } = prev;
    // The dirty flag is let go only if it is still the one THIS swap set: a
    // miss since then moves dirtyAt (markDirty), and stays.
    if (ownDirtyAt !== undefined && rest.dirty === true && rest.dirtyAt === ownDirtyAt) {
      const { dirty, dirtyAt, dirtyTried, ...others } = rest;
      return others;
    }
    return rest;
  });

  // Returns { complete, rows?, replayed? }. `complete` false: the replay did
  // not land (a read failed, or the log outran its pages for the first time
  // today), and the walk the swap owes stands.
  async function replayLegSince(leg, cursor, scopeValue, guard, { at, tag, walkValues }) {
    // (null is a real cursor: "the log was empty" — everything in it is after.)
    if (cursor === undefined) return { complete: true };
    try {
      const named = new Set();
      let after = cursor;
      let reachedEnd = false;
      for (let i = 0; i < REWALK_REPLAY_PAGES; i += 1) {
        const page = await adapter.readKeyPage(CHANGES_ROOT, { after, limit: CHANGE_PAGE_SIZE });
        const pageKeys = pageEntries(page).map(([k]) => k);
        if (pageKeys.length === 0) { reachedEnd = true; break; }
        for (const row of rowsFromChangePage(page).rows) if (row.leg.name === leg.name) named.add(row.key);
        const last = maxKey(pageKeys);
        if (after !== null && compareKeys(last, after) <= 0) break;
        after = last;
        if (pageKeys.length < CHANGE_PAGE_SIZE) { reachedEnd = true; break; }
      }
      const overflowStands = !reachedEnd ? await markOverflow(leg) : false;
      if (named.size === 0) return { complete: !overflowStands };
      const field = SCOPABLE_LEGS[leg.name];
      const list = [...named];
      // Where the shared feed cursor stands as the rows are read: if it has
      // moved by the time they are written, another tab's feed ran between,
      // and a row absent from the swap cannot be told from one created and
      // then DELETED by that feed (see db.putRowsIfUnchanged).
      const cursorBeforeRows = await db.getMeta(FEED_CURSOR_META);
      const values = await mapWithLimit(list, ROW_CONCURRENCY, (key) =>
        adapter.readPath(rowPath(leg, key), { scope: scopeValue }));
      // Each row is applied only if the store still holds what the SWAP wrote
      // there: another tab's feed that changed it since — and moved the shared
      // cursor — has the newer word, and this replay's older read must not
      // overwrite it. Judged inside the writing transaction.
      const items = list.map((key, i) => {
        const v = values[i];
        const k = storeKey(leg, key);
        const mine = v && typeof v === "object" && v[field] === scopeValue;
        return { key: k, expected: walkValues.get(String(k)), value: mine ? v : undefined };
      });
      const { count, applied, cursorSkipped } = await db.putRowsIfUnchanged(leg.store, items, {
        guard,
        absentOnlyIf: { key: FEED_CURSOR_META, value: cursorBeforeRows },
        same: (stored, expected) => sameValue(stored ?? null, expected ?? null),
        metaFor: (rows) => ({
          ...healthyMeta(leg.name, { path: leg.node, rows, at }),
          [`${SETUP_META_PREFIX}${leg.name}`]: { at, rows, pager: pagerStamp(tag), scope: tag, rewalkedAt: at },
        }),
      });
      // A row left alone only because the cursor moved leaves the walk owed —
      // and spends the once-a-day allowance exactly as an overflow does, so a
      // shop whose other tab keeps winning is not walked again and again.
      const skippedStands = cursorSkipped > 0 && !overflowStands ? await markOverflow(leg) : false;
      return { complete: !overflowStands && !skippedStands, rows: count, replayed: applied };
    } catch (err) {
      // A fenced write: the copy is another account's now and its state was
      // cleared with it. Any other failure leaves the owed walk standing.
      return { complete: err instanceof MirrorWriteFencedError };
    }
  }

  // The legs that have lost their setup marker, in the order that gets a
  // device working again soonest: the catalogue and the shelf before the
  // history. Returns what it repaired, or null.
  async function repairOneLeg(fresh = {}) {
    for (const leg of MIRROR_LEGS) {
      if (await legIsSetUp(leg)) continue;
      // A leg that is backing off or benched is passed over, so one broken leg
      // cannot hold every other repair behind it.
      if (!legGate(leg.name).ok) continue;
      // Already repaired once for the census it disagrees with: not again —
      // EXCEPT by its keys, once. A key comparison is stricter than a count:
      // if the copy's keys match the server's, the census is what is wrong,
      // and the leg is served again (reconcileLegKeys stamps `keysAt` and the
      // parking goes with the old marker). Tried once per parking, so a leg
      // that cannot be diffed does not cost a key list on every pass.
      const parkedMarker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
      if (censusParked(parkedMarker)) {
        if (parkedMarker.keysTried === parkedMarker.censusRefused || inFlight.has(leg.name)) continue;
        // No key read on this device at all: nothing was tried, nothing is spent.
        if (typeof adapter.shallowKeys !== "function") continue;
        const attempt = await repairByKeys(leg, fresh);
        if (attempt.deferred) continue;                        // not asked yet: asked on a later pass
        const unparked = attempt.res;
        if (unparked === null) {
          // Asked, and not possible: that was this parking's one try.
          // Only if the marker is STILL the one read above: if staff signed in
          // during the key read, applyLegScopes emptied the store and deleted
          // it, and writing the old one back would park a copy that is no
          // longer this account's (a write the scope fence never sees).
          const parkedJson = JSON.stringify(parkedMarker);
          await db.rewriteMeta(`${SETUP_META_PREFIX}${leg.name}`, (prev) =>
            (prev !== undefined && JSON.stringify(prev) === parkedJson
              ? { ...parkedMarker, keysTried: parkedMarker.censusRefused } : undefined));
          continue;
        }
        await stampDeviceCompleteIfWhole(fresh);
        return { leg: leg.name, rows: unparked.rows, via: unparked.via, added: unparked.added, removed: unparked.removed };
      }
      // A COUNT THAT DISAGREES IS REPAIRED BY ITS KEYS FIRST. The census said
      // "you hold the wrong NUMBER of rows", and the cheap answer to that is
      // to compare key sets and fetch the rows that differ. Only when the leg
      // cannot be repaired that way (too deep, too different, no key read on
      // this device) is it downloaded — and that is the budgeted path.
      let res = null;
      if (!inFlight.has(leg.name)
        && (await getLegHealth(db, leg.name))?.reason === "count-drift") {
        const attempt = await repairByKeys(leg, fresh);
        // Deferred — the feed is still catching up, or the key read failed and
        // will be asked again. The leg waits for the next pass; it does NOT
        // fall through to the walk.
        if (attempt.deferred) continue;
        res = attempt.res;
      }
      if (res === null) {
        res = await attemptLeg(leg, () => (isAppendOnly(leg)
          ? runRangeLeg(leg)
          : downloadSnapshotLeg(leg)));
      }
      if (res === null) continue;
      // NOT censused here, one leg at a time, and deliberately so. A repaired
      // leg is served on its own vouch (and the shrink guard, which compares
      // it to what was held) until the device is whole again — censused just
      // below — or the next scheduled census. Forcing the census after EVERY
      // repair was tried (Fable-vs-spec review, PR #639) and is a byte bomb:
      // a leg that still disagrees with /mirror_counts loses its marker again
      // and is re-downloaded on the next pass, every minute, instead of once
      // per CENSUS_CHECK_MS.
      // Re-stamp the whole-device marker only when every leg is back — and
      // ask the census FIRST. A device that becomes complete through repairs
      // reaches exactly the state the download path forces a census for, and
      // it would otherwise not be asked again for six hours.
      await stampDeviceCompleteIfWhole(fresh);
      return {
        leg: leg.name, rows: res.rows,
        ...(res.via ? { via: res.via, added: res.added, removed: res.removed } : {}),
      };
    }
    // NOTHING LEFT TO REPAIR, AND THE DEVICE MARKER STILL MISSING. A history
    // leg that lost its marker is put back by its own forward walk (step 2 of
    // the pass), not by this step — so this step found nothing to do, never
    // re-stamped the device, and it reported "not complete" for ever with
    // every leg in place.
    if ((await db.getMeta(SETUP_DONE_META)) === undefined) await stampDeviceCompleteIfWhole(fresh);
    return null;
  }

  // Can this leg be repaired by its keys AT ALL? Asked without reading
  // anything, so that a leg which cannot is never made to wait for one.
  // Never a copy held for one shop: the server's key list is the WHOLE node's,
  // which that account may not read and the copy does not claim to match.
  const keyDiffShape = (leg) => typeof adapter.shallowKeys === "function"
    && leg.store !== "docs" && leg.depth >= 1 && !isAppendOnly(leg) && !sessionScope(leg);

  // One attempt at a key repair, and what the caller should do about it:
  //   { res }             repaired — or, with res null, NOT POSSIBLE for this
  //                       leg (too deep, too big, too different, refused by
  //                       the rules): the budgeted walk is next.
  //   { deferred: true }  not now. Either the feed has not caught up — a row
  //                       still in the backlog would read as "stale" in the
  //                       value sample, or as "missing", and neither is true —
  //                       or the key read THREW (a timeout, a dropped line).
  //                       A fault on the line is a reason to ask again, not a
  //                       reason to download 6 MB over the same line.
  // A read that keeps throwing is not asked for ever: after LEG_MAX_ATTEMPTS
  // in a row this session the leg goes to the walk, which has its own bound.
  async function repairByKeys(leg, fresh = {}) {
    if (!keyDiffShape(leg)) return { res: null };
    if (!fresh.feedCaughtUp) return { deferred: true };
    try {
      const res = await reconcileLegKeys(leg);
      keyReadFailures.delete(leg.name);
      return { res };
    } catch (err) {
      if (isPermissionDenied(err)) return { res: null };       // refused: that is an answer
      const failures = (keyReadFailures.get(leg.name) ?? 0) + 1;
      keyReadFailures.set(leg.name, failures);
      if (failures >= LEG_MAX_ATTEMPTS) { keyReadFailures.delete(leg.name); return { res: null }; }
      return { deferred: true };
    }
  }

  async function stampDeviceCompleteIfWhole(fresh = {}) {
    if (!(await setupState()).ready) return;
    await checkCensus({ force: true, ...fresh }).catch(() => {});
    if ((await setupState()).ready) {
      await db.setMeta(SETUP_DONE_META, { at: now(), legs: MIRROR_LEGS.length });
    }
  }

  // ── A COUNT REPAIRED BY ITS KEYS ──────────────────────────────────────────
  //
  // Returns what it did, or null when this leg cannot be repaired this way —
  // never a half-repair: the one write is a single transaction at the end.
  //
  // WHAT MAKES IT SAFE TO DELETE A ROW HERE. Nothing is deleted because a key
  // list came back without it. A row the server's key list does not name is
  // READ, by its own path, and deleted only if that read answers null — the
  // same rule, and the same evidence, the change feed deletes on. A key list
  // that was somehow short would cost reads, never rows.
  async function reconcileLegKeys(leg) {
    if (typeof adapter.shallowKeys !== "function") return null;
    if (leg.store === "docs" || leg.depth < 1) return null;      // small shared-store legs: the walk is a few KB
    // NOT THE TWO HISTORIES, and not any leg too big for its key list to be
    // cheap. /insights_log is ~160,000 keys — 4–5 MB of keys alone, a
    // whole-node read in all but name — and a history is repaired by its own
    // forward walk anyway. Decided BEFORE anything is read.
    if (isAppendOnly(leg)) return null;
    const heldCount = (await heldRows(db, leg.name)) ?? 0;
    if (heldCount === 0) return null;                            // nothing to repair: that is a download
    if (heldCount > KEYDIFF_MAX_LOCAL_KEYS) return null;
    // THE COPY THIS REPAIR IS FOR. Its rows are read under the rights the
    // session has NOW, and written over a store that may become another
    // account's before they land (an admin's repair in flight when a shop's
    // staff sign in): the write is fenced on the identity seen here, and the
    // reads name the scope they began with rather than whichever is current.
    const fence = await captureFence(leg);
    const scopeAtStart = sessionScope(leg);
    if (fence && fence.value !== scopeAtStart) return null;
    const localKeys = await db.getAllKeys(leg.store);

    let requests = 0;
    const serverKeys = [];
    const walk = async (path, segments, remaining) => {
      requests += 1;
      if (requests > KEYDIFF_MAX_REQUESTS) throw new KeyDiffNotPossible();
      const keys = await adapter.shallowKeys(path);
      for (const k of keys) {
        // The same refusals flattenPage makes, so the two agree on what a row is.
        if (leg.name === "stock" && segments.length === 0 && !isCanonicalLocationId(k)) continue;
        if (remaining === 1) {
          try { serverKeys.push(rowKey([...segments, k])); } catch { /* unrepresentable: not a row here either */ }
        } else {
          await walk(`${path}/${k}`, [...segments, k], remaining - 1);
        }
      }
    };
    try { await walk(leg.node, [], leg.depth); }
    catch (err) {
      if (err instanceof KeyDiffNotPossible) return null;
      throw err;
    }

    const onServer = new Set(serverKeys);
    const held = new Set(localKeys.map(String));
    const missing = serverKeys.filter((k) => !held.has(k));
    const extra = [...held].filter((k) => !onServer.has(k));
    const differing = missing.length + extra.length;
    const most = Math.min(KEYDIFF_MAX_ROW_READS,
      Math.max(50, Math.floor(serverKeys.length * KEYDIFF_MAX_FRACTION)));
    if (differing > most) return null;                           // too different: the walk is cheaper

    const NOT_READABLE = Symbol("not-readable");
    const readRow = (key) => adapter.readPath(rowPath(leg, key), { scope: scopeAtStart ?? null }).catch((err) => {
      if (isPermissionDenied(err)) return NOT_READABLE;
      throw err;
    });

    // ── ARE THE VALUES STILL TRUE? ──────────────────────────────────────────
    // A few rows both sides hold, picked at random, re-read and compared. See
    // KEYDIFF_SAMPLE: this is the only thing left that can notice a lost EDIT.
    const both = serverKeys.filter((k) => held.has(k));
    const sample = [];
    for (let i = 0; i < KEYDIFF_SAMPLE && both.length > 0; i += 1) {
      const at = Math.min(both.length - 1, Math.floor(random() * both.length));
      sample.push(both.splice(at, 1)[0]);
    }
    const sampleValues = await mapWithLimit(sample, ROW_CONCURRENCY, readRow);
    const stale = [];
    for (let i = 0; i < sample.length; i += 1) {
      if (sampleValues[i] === NOT_READABLE) continue;
      const local = await db.get(leg.store, storeKey(leg, sample[i]));
      if (!sameValue(local ?? null, sampleValues[i] ?? null)) stale.push({ key: sample[i], value: sampleValues[i] });
    }
    // Too many: the copy's VALUES are in doubt, and no key list can fix that.
    if (stale.length > KEYDIFF_SAMPLE_TOLERATED) return null;

    const keys = [...missing, ...extra];
    const values = await mapWithLimit(keys, ROW_CONCURRENCY, readRow);
    const records = [];
    const deleteKeys = [];
    // The stale rows the sample did find are put right while we are here.
    for (const { key, value } of stale) {
      if (value === null || value === undefined) deleteKeys.push(storeKey(leg, key));
      else records.push({ key: storeKey(leg, key), value });
    }
    for (let i = 0; i < keys.length; i += 1) {
      const value = values[i];
      if (value === NOT_READABLE) continue;
      if (value === null || value === undefined) deleteKeys.push(storeKey(leg, keys[i]));
      else records.push({ key: storeKey(leg, keys[i]), value });
    }

    const at = now();
    const rowsAfter = held.size
      + records.filter((r) => !held.has(r.key)).length
      - deleteKeys.filter((k) => held.has(k)).length;
    // An empty result for a node that cannot be empty is a broken read, here
    // as everywhere else. Nothing has been written; the walk decides.
    if (rowsAfter === 0 && !CAN_BE_EMPTY.has(leg.name)) return null;
    try {
      await db.putPage(leg.store, records, {
        deleteKeys,
        guard: fence?.guard ?? null,
        metaEntries: {
          ...healthyMeta(leg.name, { path: leg.node, rows: rowsAfter, at }),
          [LAST_SYNC_META(leg.name)]: at,
          // `keysAt`: this copy's key set was compared with the server's at this
          // moment. A census taken BEFORE it has nothing to add (checkCensus).
          [`${SETUP_META_PREFIX}${leg.name}`]: { at, rows: rowsAfter, pager: PAGER_VERSION, keysAt: at },
        },
      });
    } catch (err) {
      // The store became another account's during the repair: nothing was
      // written, and the setup marker is the new account's own.
      if (err instanceof MirrorWriteFencedError) return null;
      throw err;
    }
    const landed = (await heldRows(db, leg.name)) ?? 0;
    if (landed !== rowsAfter) {
      await db.setMetaMany(healthyMeta(leg.name, { path: leg.node, rows: landed, at }));
    }
    return {
      rows: landed, via: "key-diff",
      added: records.filter((r) => !held.has(r.key)).length,
      removed: deleteKeys.length,
      ...(stale.length ? { refreshed: stale.length } : {}),
    };
  }

  // A benched feed: the change-fed legs keep their rows and their setup
  // markers (nothing re-downloads) but stop VOUCHING, so no screen is served a
  // copy nobody is keeping current. The next open tries the feed again.
  async function unserveChangeFedLegs(err) {
    for (const leg of MIRROR_LEGS.filter((l) => !isAppendOnly(l))) {
      // A leg already failing for its own reason keeps that reason — it is
      // the more useful one on the fleet screen — but it may still be vouched
      // for (a refused shrink keeps its last good copy), so the vouch goes.
      // The vouch is PARKED on the record, not thrown away, so the feed coming
      // back can restore exactly what was there (reserveChangeFedLegs).
      const prior = await getLegHealth(db, leg.name);
      if (prior?.ok === false) {
        if (prior.feedParked) continue;
        // `heldRows` vouches too, on a refused-shrink record (health.js
        // isRefusedRead), so it is parked with the vouch.
        const { vouched, heldRows: held, ...rest } = prior;
        await db.setMetaMany({
          [healthKey(leg.name)]: {
            ...rest, feedParked: true, parkedVouch: vouched ?? null, parkedHeldRows: held ?? null,
          },
        });
        continue;
      }
      await recordLegFailed(db, leg.name, {
        path: leg.node, reason: "feed-stuck", at: now(), state: "failed",
        retryable: false, keepVouched: false, detail: err.message,
      });
    }
  }

  async function reserveChangeFedLegs() {
    for (const leg of MIRROR_LEGS.filter((l) => !isAppendOnly(l))) {
      const health = await getLegHealth(db, leg.name);
      if (health?.feedParked) {
        // Its own failure stands; only the vouch the feed took away comes back.
        const { feedParked, parkedVouch, parkedHeldRows, ...rest } = health;
        await db.setMetaMany({
          [healthKey(leg.name)]: {
            ...rest,
            ...(parkedVouch ? { vouched: parkedVouch } : {}),
            ...(parkedHeldRows !== null && parkedHeldRows !== undefined ? { heldRows: parkedHeldRows } : {}),
          },
        });
        continue;
      }
      if (health?.reason !== "feed-stuck") continue;
      const rows = (await heldRows(db, leg.name)) ?? 0;
      if (rows === 0 && !CAN_BE_EMPTY.has(leg.name) && !(await heldScopeValue(leg.name))) continue;
      await db.setMetaMany(healthyMeta(leg.name, { path: leg.node, rows, at: now() }));
    }
  }

  // ── THE FEED STARTS AGAIN FROM THE HEAD OF THE LOG ────────────────────────
  //
  // A cursor that has fallen off the back of retention, or is simply not
  // there, cannot be resumed: changes may have been swept that this device
  // never saw. Every change-fed leg it holds is marked for a fresh download.
  //
  // AND THE NEW CURSOR IS TAKEN HERE, FIRST — not left for "the next setup
  // run". It used to be dropped, and that was a trap with no way out (fleet,
  // 19 Oct – 11 Nov 2026, one handset for two weeks): the pass loop repairs
  // legs itself and never runs the setup that would have taken a cursor, so
  // the next pass read the log from its FIRST record, stored that page's last
  // key as the cursor — a key thirty days old, inside the one-day safety
  // margin by construction — and the pass after that found the cursor
  // "expired" again and marked every leg again. Each lap re-read the same 500
  // records and their rows and repaired one leg (always the first), for ever;
  // and with no cursor the live signal subscribed to the whole log.
  //
  // Taken BEFORE the legs are re-read, for the reason runSetup takes it first:
  // whatever is written while they download is replayed afterwards rather
  // than skipped. If the log cannot be reached, this throws having changed
  // nothing, and the next pass meets the same wall.
  async function resetFeedCursor(reason, detail) {
    const head = await changeCursorAtSetupStart({ adapter });
    const marked = [];
    for (const leg of MIRROR_LEGS.filter((l) => !isAppendOnly(l))) {
      const marker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
      // Decided (not readable by this account): nothing to redo.
      if (marker?.notPermitted) continue;
      // EVERY LEG THAT HOLDS ROWS, marker or not. A leg waiting for a
      // count-drift repair has already lost its marker, and if it were passed
      // over here it would keep that reason and be repaired by its KEYS — which
      // puts back missing rows and leaves every value that changed in the gap
      // stale, then stamps the leg healthy. With its reason replaced it takes
      // the walk like the rest.
      if (!marker && ((await heldRows(db, leg.name)) ?? 0) === 0) continue;
      await recordLegFailed(db, leg.name, {
        path: leg.node, reason, at: now(), state: "failed",
        retryable: false, keepVouched: false, detail,
      });
      marked.push(leg.name);
    }
    // One transaction: the new cursor, and the markers it invalidates. The
    // journal of what the feed has carried describes the old cursor's run and
    // goes with it (censusJournal.js starts a new one from the new cursor).
    await db.setMetaMany({ [FEED_CURSOR_META]: head }, {
      deleteKeys: [
        ...marked.map((name) => `${SETUP_META_PREFIX}${name}`),
        ...(marked.length ? [SETUP_DONE_META] : []),
        TOUCHED_META,
      ],
    });
    return marked;
  }

  // How many of an append-only leg's rows were written at or after `ms`. The
  // key (a push key) or the indexed `ts` IS the write time, so this is a count
  // over the tail of the store. Zero when it cannot be asked: the allowance is
  // then the leg's plain tolerance, as it was before.
  // Has an append-only leg's forward walk got as far as `ms`? Its cursor is
  // the newest row it holds, and that row's key (or `ts`) is a time.
  async function walkedPast(leg, ms) {
    const cursor = await db.getMeta(CURSOR_META(leg.name));
    if (cursor === null || cursor === undefined) return false;
    const at = leg.feed === "keyRange"
      ? msFromPushKey(cursor)
      : Date.parse(typeof cursor === "string" ? cursor : cursor.ts);
    return Number.isFinite(at) && at >= ms;
  }

  async function rowsNewerThan(leg, ms) {
    try {
      if (leg.feed === "keyRange") return await db.countFrom(leg.store, pushKeyPrefixForMs(ms));
      return await db.countFrom(leg.store, new Date(ms).toISOString(), { index: leg.tsField });
    } catch { return 0; }
  }

  // ── THE CENSUS CHECK ──────────────────────────────────────────────────────
  //
  // The only check in this file that is not local. See the header — both
  // halves of it: what the census is for, and what it did to the fleet when a
  // day-old count was compared with a live one.
  //
  // `feedCaughtUp` — did this pass read the change feed to its end? A device
  // opened after a night has a backlog, and until it has applied it the copy
  // is YESTERDAY's being compared with this morning's count.
  //   · A SCHEDULED check simply waits for a pass that has caught up. It costs
  //     nothing to wait: nothing is read.
  //   · A FORCED check — straight after a download, so that a first copy is
  //     verified before it is served — cannot wait. It reads what the feed
  //     has not applied yet (pointer records only) and allows for it.
  //
  // The two histories answer the same question for themselves: one whose walk
  // has not reached the end in the last few minutes (`rangeEndAt`), and has
  // not yet walked past the moment the census was taken, is behind by
  // construction and is not judged.
  //
  // `afterDownload` — this is THE forced census that verifies a download that
  // has just finished. It always runs; no rate limit applies to it.
  async function checkCensus({ force = false, feedCaughtUp = false, afterDownload = false } = {}) {
    const lastChecked = (await db.getMeta(CENSUS_CHECKED_META)) ?? 0;
    const at = now();
    if (!force && at - lastChecked < CENSUS_CHECK_MS) return { skipped: "not-due" };
    if (!force && !feedCaughtUp) return { skipped: "feed-behind" };
    // A device with a parked leg is never "complete", so every open forces a
    // census. The census is written once a day; it is not asked more than
    // twice an hour on that account.
    if (force && !afterDownload && at - lastChecked >= 0 && at - lastChecked < PARKED_CENSUS_EVERY_MS
      && (await parkedLegs()).length > 0) return { skipped: "parked-checked-recently" };

    const counts = await adapter.readPath(COUNTS_ROOT);
    // NO CENSUS IS NOT A VERDICT. Before the functions are deployed, or if the
    // census failed last night, this node is absent — and treating that as
    // "every leg is wrong" would send the whole estate back to a 104 MB
    // download at once, which is the opposite of the point.
    if (!counts || typeof counts !== "object") return { skipped: "no-census" };

    const usable = (leg) => {
      const entry = counts[leg.name];
      if (!entry || !Number.isFinite(entry.rows) || !Number.isFinite(entry.at)) return null;
      if (at - entry.at > CENSUS_MAX_AGE_MS) return null;      // stale: not evidence
      return entry;
    };

    // What the change feed has carried since the census — and, when the feed
    // has not caught up, what it has yet to carry — asked for once, and only
    // if a change-fed leg is actually going to be judged.
    let journal;
    let pending = {};
    const journalFor = async () => {
      if (journal !== undefined) return journal;
      const ats = MIRROR_LEGS.filter((l) => !isAppendOnly(l)).map((l) => usable(l)?.at)
        .filter((t) => Number.isFinite(t));
      journal = null;
      if (ats.length) {
        const feedCursor = await db.getMeta(FEED_CURSOR_META);
        journal = await coverSince(db, adapter, {
          censusAt: Math.min(...ats), feedCursor, changesRoot: CHANGES_ROOT, now,
        }).catch(() => null);
        if (journal && !feedCaughtUp) {
          pending = await pendingTouched(adapter, { feedCursor, changesRoot: CHANGES_ROOT }).catch(() => null);
          // A backlog too long to count: the copy is too far behind to judge.
          if (!pending) journal = null;
        }
      }
      return journal;
    };

    const acted = { ...((await db.getMeta(CENSUS_ACTED_META)) ?? {}) };
    const drifted = [];
    const checked = [];
    // Disagrees with a census this leg has ALREADY been repaired for.
    const unresolved = [];
    // A change-fed leg with no journal behind it: the census is not evidence.
    const unjudged = [];
    const agreed = [];
    const censusAtOf = new Map();
    for (const leg of MIRROR_LEGS) {
      const entry = usable(leg);
      if (!entry) continue;
      // A benched leg is already failed and named; a census verdict over the
      // top would hide WHY (it is short because it was benched).
      if (legGate(leg.name).benched) continue;
      // Not mirrored for this account: there is nothing local to count.
      if (await notPermitted(leg)) continue;
      // Held for one shop: the census counts the whole node, and a part of it
      // is not short for being a part. (Kept true by the change feed and the
      // shrink guard, like any leg between censuses.)
      if (sessionScope(leg) || await heldScopeValue(leg.name)) continue;
      // NOT DOWNLOADED YET is not DRIFT. A download that gave up part-way used
      // to census every leg, found 0 rows where the server has 38 users, and
      // painted "does not match the server's count" on legs it had simply not
      // reached. Only a leg this device claims to hold is judged.
      const marker = await db.getMeta(`${SETUP_META_PREFIX}${leg.name}`);
      if (!marker) continue;
      // A COPY WHOSE KEYS WERE COMPARED WITH THE SERVER'S AFTER THIS CENSUS
      // WAS TAKEN has been checked against something newer and stricter than
      // the census. An older count has nothing to add about it.
      if (Number.isFinite(marker.keysAt) && marker.keysAt > entry.at) continue;

      let churn = 0;
      let newer = 0;
      let band = 0;
      if (!isAppendOnly(leg)) {
        const j = await journalFor();
        if (j) {
          // Never more than a tenth of the leg, whatever the feed says.
          churn = Math.min(
            touchedSince(j, leg.name, entry.at) + (pending[leg.name] ?? 0),
            Math.floor(entry.rows * CENSUS_CHURN_CAP),
          );
        } else if (!(force && Number.isFinite(marker.at) && at - marker.at >= 0 && at - marker.at <= JUST_DOWNLOADED_MS)) {
          // No journal, and not a copy that has just been downloaded: the
          // census is not evidence about it.
          unjudged.push(leg.name);
          continue;
        }
        // …but A COPY JUST DOWNLOADED IS ALWAYS CHECKED, journal or no. On a
        // day too busy to rebuild a journal for, "not judged" would serve a
        // first download nobody had verified — the one moment the census is
        // the only guard there is. It is held to the plain tolerance: a false
        // alarm costs one repair (by keys, where the leg allows), and a
        // truncated catalogue is not served.
      } else {
        // A history still walking forward is behind by construction — unless
        // its walk has already passed the moment the census was taken.
        const endedAt = rangeEndAt.get(leg.name);
        const justCaughtUp = Number.isFinite(endedAt) && at - endedAt <= CENSUS_CLOCK_MARGIN_MS;
        if (!justCaughtUp && !(await walkedPast(leg, entry.at - CENSUS_CLOCK_MARGIN_MS))) {
          unjudged.push(leg.name);
          continue;
        }
        // An append-only leg needs no journal: every row it holds that is
        // NEWER than the census is, exactly, what has been added since. It is
        // counted off the tail of the store without loading a row — and TAKEN
        // OFF what is held, not added to the allowance: 1,400 held against a
        // census of 1,300 looks close, and is 300 short if 400 of them are
        // today's.
        //
        // A row's time here is the clock of the till that wrote it, so rows
        // stamped within the margin either side of the census may or may not
        // have been counted. Those SURELY newer are taken off; the ones in
        // the band are allowed for, in the one direction they can err.
        newer = await rowsNewerThan(leg, entry.at + CENSUS_CLOCK_MARGIN_MS);
        band = Math.max(0, (await rowsNewerThan(leg, entry.at - CENSUS_CLOCK_MARGIN_MS)) - newer);
      }
      const held = ((await heldRows(db, leg.name)) ?? 0) - newer;
      checked.push(leg.name);
      // The leg's own tolerance, PLUS every row the feed has carried since the
      // census was taken: the most the count can honestly have moved.
      const base = Math.max(25, Math.floor(entry.rows * leg.censusTolerance)) + churn;
      const allowed = held > entry.rows ? base + band : base;
      if (Math.abs(held - entry.rows) <= allowed) { agreed.push({ leg: leg.name, marker }); continue; }
      censusAtOf.set(leg.name, { censusAt: entry.at, marker });
      const verdict = { leg: leg.name, held, census: entry.rows, allowed };
      // ONE REPAIR PER LEG PER CENSUS. This census has already sent this leg
      // for repair once. A copy that still disagrees with the SAME census will
      // disagree after a third download too, and a fourth — that is the storm.
      if (acted[leg.name] === entry.at) { unresolved.push(verdict); continue; }
      acted[leg.name] = entry.at;
      drifted.push(verdict);
    }

    for (const d of drifted) {
      const leg = LEG_BY_NAME[d.leg];
      await recordLegFailed(db, d.leg, {
        path: leg.node, reason: "count-drift", at, state: "failed",
        retryable: false, keepVouched: false,
        detail: `this device holds ${d.held} rows where the server counted ${d.census} `
          + `(allowance ${d.allowed}). A change record was probably never written. `
          + "Repairing this leg.",
      });
      // Dropping the setup marker is what makes the pass repair just this leg.
      // The rows stay on disk until the repair lands.
      await db.deleteMetaMany([`${SETUP_META_PREFIX}${d.leg}`, SETUP_DONE_META]);
    }

    // STILL DISAGREEING AFTER ITS ONE REPAIR. Not downloaded again. What it
    // may still do depends on which way it disagrees:
    //   · it holds MORE than the census counted — it cannot be a truncated
    //     copy, and it is what the server sent: it goes on being served;
    //   · it holds FEWER — that is the shape of a download that stopped short
    //     (the POS mirror's 799 of 4,665), so it is NOT served: the screens
    //     read live until the next census can judge it again. Its marker
    //     stays, so nothing re-downloads it meanwhile.
    for (const u of unresolved) {
      if (u.held >= u.census) continue;
      // A history is never downloaded again by its repair (the walk carries
      // on from its cursor), so there is no storm to park it against; it is
      // served as it was, and named in `unresolved`.
      if (isAppendOnly(LEG_BY_NAME[u.leg])) continue;
      const { censusAt, marker } = censusAtOf.get(u.leg);
      if (marker.censusRefused === censusAt) continue;         // already parked for this census
      await recordLegFailed(db, u.leg, {
        path: LEG_BY_NAME[u.leg].node, reason: "count-drift", at, state: "failed",
        retryable: false, keepVouched: false,
        detail: `still ${u.held} rows where the server counted ${u.census} after one repair `
          + "for this census. Not downloaded again; read live until the next census.",
      });
      await db.setMetaMany(
        { [`${SETUP_META_PREFIX}${u.leg}`]: { ...marker, censusRefused: censusAt } },
        { deleteKeys: [SETUP_DONE_META] },
      );
    }
    // …and a leg parked that way comes back the moment a census agrees.
    let unparked = 0;
    for (const { leg: name, marker } of agreed) {
      if (!censusParked(marker)) continue;
      unparked += 1;
      const { censusRefused, ...rest } = marker;
      const rows = (await heldRows(db, name)) ?? 0;
      await db.setMetaMany({
        ...healthyMeta(name, { path: LEG_BY_NAME[name].node, rows, at }),
        [`${SETUP_META_PREFIX}${name}`]: rest,
      });
    }

    await db.setMetaMany({ [CENSUS_CHECKED_META]: at, [CENSUS_ACTED_META]: acted });
    // The leg that was holding the device back from "complete" is back.
    if (unparked && (await setupState()).ready) {
      await db.setMeta(SETUP_DONE_META, { at, legs: MIRROR_LEGS.length });
    }
    return { checked, drifted, unresolved, unjudged };
  }

  return {
    runSetup, setupState, legIsSetUp, runPass, runRangeLeg,
    downloadSnapshotLeg, checkCensus, repairOneLeg, legFailures, retireOldPagerCopies,
    clearNotPermitted, checkAccess, reconcileLegKeys, resetFeedCursor, parkedLegs,
    applyLegScopes, heldScopeValue, rewalkScopedLegs,
  };
}

// ─── OFFLINE MIRROR — starting it ────────────────────────────────────────────
//
// Dynamically imported from main.jsx so that with the flag off this module —
// and the IndexedDB and firebase code behind it — is never fetched or parsed.
// With the flag off the app's behaviour is byte-for-byte what it was.
//
// ── WHAT STARTING MEANS ─────────────────────────────────────────────────────
//
//   1. open IndexedDB and check the record-shape version. A mismatch purges
//      the data stores and every cursor, which turns the next step into a
//      first run.
//   2. ask for persistent storage. A browser that may evict the origin's
//      storage under pressure could drop 104 MB of download; asking costs
//      nothing and is usually granted for an installed PWA.
//   3. run the SETUP DOWNLOAD if this device has not finished one. This is the
//      blocking part, and SetupScreen renders its progress.
//   4. then loop: a pass every PASS_INTERVAL_MS, plus a pass the moment the
//      connection returns.
//
// ── THE PASS LOOP IS SCHEDULED IN `finally` ─────────────────────────────────
//
// …which is exactly why every read in this mirror is bounded (bounded.js). A
// pass that hangs would stop the loop for ever, and the whole mirror with it,
// because the next pass is only scheduled once this one settles. That is not a
// theory: it is the third of the three hangs the POS mirror found in its first
// real offline test.
//
// ── AUTH ────────────────────────────────────────────────────────────────────
//
// Every mirrored node is rules-gated on a signed-in, non-anonymous user. A
// listener or read registered before sign-in is REJECTED and does not retry,
// so nothing starts until auth says there is a user, and everything stops when
// it says there is not.

import { markMirrorFeedOk, markMirrorFeedFailed, markMirrorFeedProgress, autoRetryUpdate, resetMirrorFreshness, setMirrorSuspended } from "./resumeFreshness";
import { openMirrorDb, isLostTransaction } from "./db";
import { createRtdbAdapter } from "./rtdbAdapter";
import { createConnectionTracker } from "./connection";
import { createSyncEngine, SCOPED_REWALK_JITTER_MS } from "./sync";
import { offlineMirrorEnabled } from "./killSwitch";
import { bumpLegs } from "./mirrorSignal";
import { MIRROR_LEGS } from "./nodes";
import { confirmPending } from "./pendingWrites";
import { FEED_CURSOR_META, CHANGES_ROOT, msFromPushKey } from "./changeFeed";
import { primePhotoCachePass, isPhotoCacheApiAvailable, openPhotoCache, heldPhotoCount } from "./photoCache";
import { readWholeLeg, MISS } from "./localReads";
import { setServingLegs, notifyServingChanged, isLegServing } from "./serving";
import { legVerdict, getLegHealth, vouchingRecord } from "./health";
import { decideServing, feedIsStale, withoutBehindLegs, readBehindFlag, writeBehindFlag, SETTLED_PASSES, LIVE_HOLD_MS, BEHIND_GRACE_MS } from "./servingDecision";
import { lastBounceTime } from "./resumeReconnect";
import { createScopedAdapter, servingName, validScopeValue, SCOPED_READ_REFUSED } from "./legScope";
import { setForcedUpdateMode, setUpdateBusy } from "../update/updateChecker";
import {
  addBytes, bytesToday, deviceRecord, reportDeviceHealth, thisDevice,
} from "./deviceHealth";
import { pendingCount } from "./pendingWrites";
import { noteMirrorOpened, requestPersistence, storageSnapshot } from "./storageHealth";

// The FLOOR, not the latency. A live signal on the change log (see below)
// runs a pass as soon as anything is written; this is the backstop for a
// signal that never arrives — a dropped socket, a tab the browser throttled.
export const PASS_INTERVAL_MS = 60 * 1000;
// A burst of writes is one pass, not one per record. Long enough to coalesce
// a refill run, short enough that nobody notices.
export const SIGNAL_DEBOUNCE_MS = 400;
// After a failed pass, back off rather than hammering a line that is down.
export const PASS_BACKOFF_MS = 5 * 60 * 1000;
// A change-log read that TIMED OUT is tried again sooner than that, each time
// a little later: nothing is wrong with the copy, only with the line (S89).
export const FEED_RETRY_MS = [15 * 1000, 30 * 1000, 60 * 1000];
// Closing and reopening the socket throws away whatever is half-way down it,
// and the SDK asks for all of it again. Done on EVERY timed-out page (once a
// minute) it kept a slow phone from ever finishing its live reads, and the
// feed waits behind those: on a 1 Mbps line the first page never arrived
// (S147, 23 Dec 2026). So: once when a run of timeouts starts, and after that
// only this often.
export const SOCKET_REOPEN_EVERY_MS = 5 * 60 * 1000;
// …twice as long after each, up to this, for as long as nothing on it answers:
// a line too slow for its live reads in 5 minutes must get longer, not again 5.
export const SOCKET_REOPEN_MAX_MS = 40 * 60 * 1000;
// With the feed getting through beside it, a socket that has left a read
// unanswered this long is taken for dead. (10 MB in front of a read is 80 s on
// a 1 Mbps line. A phone that was away a minute reopens it on return anyway.)
export const SOCKET_DEAD_AFTER_MS = 2 * 60 * 1000;
const PHOTO_YIELD_MS = 1000;
// The photo leg runs LAST and only once the data legs are complete: a picture
// must never be downloading while a number is missing.
export const PHOTO_PASS_EVERY = 2;
// A setup download that fails is retried, quietly, for as long as the app is
// open. Nobody is waiting on it — the app is working on live reads — so the
// retry is slow enough to be free and frequent enough to finish a download
// over a shaky afternoon.
export const SETUP_RETRY_MS = 5 * 60 * 1000;
// …doubling after each failure up to this, so a download that keeps failing
// costs less every time it is tried rather than the same again. With the
// engine's own per-leg cap (sync.js LEG_MAX_ATTEMPTS) this is what ended the
// #624 loop: a leg that fails three times in a session is benched, and once
// every leg still missing is benched the download stops and says so.
export const SETUP_RETRY_MAX_MS = 60 * 60 * 1000;

// "This device's staff have asked for the local copy." Written when the
// Download button is tapped and read on every open afterwards, so the question
// is asked ONCE per device and the download resumes by itself from then on.
//
// It lives under the `setup.` prefix deliberately: health.js purges that
// prefix whenever the snapshot is purged, so a device whose copy is thrown
// away by a schema change asks again rather than silently re-downloading
// 104 MB in the background.
export const CONSENT_META = "setup.consented";

// The account whose read rights the serving hint was last checked against.
// localStorage, not IndexedDB, because the auth listener must decide
// SYNCHRONOUSLY whether the hint still applies — a hook reads it on its very
// first render. A different account on the tablet clears the hint at once and
// it comes back only after checkAccess() has asked the database.
export const ACCESS_UID_KEY = "marathon-store.offlineMirror.accessUid";
const readAccessUid = () => {
  try { return typeof localStorage !== "undefined" ? localStorage.getItem(ACCESS_UID_KEY) : null; }
  catch { return null; }
};
const writeAccessUid = (uid) => {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(ACCESS_UID_KEY, uid ?? ""); }
  catch { /* per-tab only */ }
};

// This device's fixed share of a jitter window: the same every session, and
// different from the tablet beside it. From the device id the mirror already
// keeps (deviceHealth.thisDevice) — nothing new is stored.
export function deviceJitterMs(windowMs, deviceId = null) {
  let id = deviceId;
  if (id === null) { try { id = thisDevice().deviceId; } catch { id = ""; } }
  let h = 2166136261;
  for (const ch of String(id ?? "")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return Math.floor(((h >>> 0) / 4294967296) * windowMs);
}

export async function startOfflineMirror({
  auth,
  storage,
  buildVersion = typeof __BUILD_VERSION__ === "string" ? __BUILD_VERSION__ : null,
  onProgress = () => {},
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  now = Date.now,
  // ── INJECTED, SO THIS FUNCTION ITSELF CAN BE TESTED ───────────────────────
  //
  // Everything below used to be reachable only through a real IndexedDB and a
  // real firebase connection, so every test stopped at the engine or at a fake
  // runtime — and a spec review found that the most expensive behaviour on the
  // branch lived in exactly the gap between them: a pass loop that started
  // itself before anybody had agreed to a download. A fake adapter and a test
  // database are the difference between "we believe it does not" and a
  // counted zero. (Fable-vs-spec review, PR #624.)
  openDb = openMirrorDb,
  makeAdapter = createRtdbAdapter,
} = {}) {
  if (!offlineMirrorEnabled()) return null;

  const db = await openDb();
  // Asked BEFORE ensureSchema stamps it: a database that opens without its
  // schema stamp, on a device that has held one before, was deleted by the
  // browser (storageHealth.js). A read that fails counts as "had one", so a
  // flaky IndexedDB is never reported as an eviction.
  const hadSchema = await Promise.resolve()
    .then(() => db.getMeta("schemaVersion"))
    .then((v) => v !== undefined && v !== null, () => true);
  await db.ensureSchema({ buildVersion });
  noteMirrorOpened({ hadSchema, now });

  // Best effort, and deliberately not awaited for its answer: a device that
  // says no still mirrors, it is merely more likely to lose the copy. The
  // answer is reported to the fleet screen (storageHealth.js).
  requestPersistence().then(
    (granted) => { if (granted !== null) db.setMeta("storagePersisted", { granted, at: now() }).catch(() => {}); },
    () => {},
  );

  // Every read this device does is weighed as it happens — see
  // rtdbAdapter.measureBytes — and the running total is what the fleet screen
  // reports. A failure to record bytes must never fail a read, so addBytes is
  // fire-and-forget.
  // ── WHICH PART OF /orders THIS ACCOUNT READS (legScope.js) ───────────────
  // A shop-bound account is refused the whole node and answered its own
  // shop's rows; the adapter everything below holds asks for those. Known per
  // signed-in account, in memory, from one small read of the account's own
  // record (resolveScope, below) — until then, and for every account that is
  // not shop-bound, the adapter is exactly the plain one.
  const scope = { uid: null, values: {} };
  const scopeValueFor = (legName) => {
    const uid = auth?.currentUser?.uid ?? null;
    return scope.uid !== null && scope.uid === uid ? scope.values[legName] ?? null : null;
  };
  const rawAdapter = makeAdapter({
    onBytes: (n) => { addBytes(db, n, { now }).catch(() => {}); },
    // For the keys-only read a count repair uses (rtdbAdapter.shallowKeys).
    // Asked at the moment of the read, so it is always the account signed in
    // then; with nobody signed in it answers nothing and the repair falls
    // back to the walk.
    getIdToken: async () => {
      const u = auth?.currentUser ?? null;
      return u && typeof u.getIdToken === "function" ? u.getIdToken() : null;
    },
  });
  const adapter = createScopedAdapter(rawAdapter, scopeValueFor);
  const connection = createConnectionTracker({ subscribeConnected: adapter.subscribeConnected, now });
  connection.start();

  const state = {
    setup: null, lastPass: null, lastError: null, photos: null,
    // The download, as it happens: which leg, which legs have landed, and the
    // last failure if there was one.
    setupProgress: null, setupDone: [], setupError: null, downloading: false,
    setupCensus: null,
    feedOkAt: null,
    caughtUpAt: null,
    behind: false,
    behindSince: null,   // when this session first saw the copy behind the end of the feed
    caughtStreak: 0,     // consecutive feed passes that reached the end of the log
    liveHoldUntil: 0,    // once legs go live they stay live until then (no flapping)
  };

  // The setup screen listens here. The engine takes ONE onProgress at
  // construction, so the runtime fans it out rather than the screen reaching
  // into the engine.
  const progressListeners = new Set();
  const fanOut = (p) => {
    // Kept so the dot can show the download to somebody who is working
    // through it. `rows` is only present on a leg that has FINISHED.
    if (p.phase === "setup") {
      state.setupProgress = { leg: p.leg, done: p.done, total: p.total, at: now() };
      if (p.rows !== undefined && !state.setupDone.includes(p.leg)) state.setupDone.push(p.leg);
    }
    onProgress(p);
    for (const l of progressListeners) { try { l(p); } catch { /* a listener never breaks a pass */ } };
  };

  // `mayRepair` is the consent gate reaching into the pass loop. The loop's
  // step 4 re-downloads any leg that has lost its setup marker — which on a
  // device that has never set up is EVERY leg — so without this the pass loop
  // is a second, unasked download path that also stamps the device complete.
  const engine = createSyncEngine({
    db, adapter, now, buildVersion, onProgress: fanOut,
    mayRepair: () => consented,
    scopeValueFor,
    // The daily re-walk of a shop's part of /orders (sync.js SCOPED_REWALK_MS):
    // spread across the fleet by a share of the jitter that is fixed for this
    // device, and only while somebody has the app in front of them.
    rewalkJitterMs: deviceJitterMs(SCOPED_REWALK_JITTER_MS),
    // An empty answer to a scoped read is believed only on a live connection.
    isOnline: () => connection.isConnected(),
    startOffSocket: readBehindFlag,
    inUse: () => {
      try { return typeof document === "undefined" || document.visibilityState !== "hidden"; }
      catch { return true; }
    },
  });

  // WHICH LEGS THIS DEVICE IS ACTUALLY SERVING FROM, refreshed after setup and
  // after every pass and written to the synchronous hint every hook reads on
  // its first render (serving.js). A leg that goes unusable — a refused swap, a
  // census drift — drops out here, and the hooks reading it open their live
  // subscriptions again on the next render.
  // When the change feed last read cleanly, and since when each leg's check
  // could not be asked. In memory: a reload is a fresh start (servingDecision).
  // `let`: a resume from idle suspend is a fresh start too — the time spent
  // suspended is not time the feed failed (Fable-vs-spec review, PR #639).
  let startedAt = now();
  const unknownVerdictSince = new Map();
  let readableUnserved = MIRROR_LEGS.map((l) => l.name);   // until the first refresh says otherwise
  async function refreshServing() {
    // THE ACCESS GATE: nothing is served to a signed-in account whose read
    // rights have not been checked on this device (ensureAccess). Every pass
    // comes through here, so this is the one place it can be enforced.
    const uid = currentUser?.uid ?? auth?.currentUser?.uid ?? null;
    if (uid && readAccessUid() !== uid) {
      lastServing = [];
      setServingLegs([]);
      setForcedUpdateMode(false);
      return [];
    }
    // See servingDecision.js: complete-and-vouched AND a current feed, with
    // "could not ask" kept apart from "no".
    const verdicts = {};
    for (const leg of MIRROR_LEGS) {
      try { verdicts[leg.name] = await legVerdict(db, leg.name); }
      catch { verdicts[leg.name] = "unknown"; }
    }
    // A copy held for one shop is served under `orders@<shop>`, never as
    // `orders` — named from what the STORE holds, not from who is signed in,
    // so nothing that wants the whole node is ever handed a part of it.
    const servedAs = {};
    for (const leg of MIRROR_LEGS) {
      let held = null;
      try { held = await engine.heldScopeValue(leg.name); }
      catch { verdicts[leg.name] = "unknown"; }
      servedAs[leg.name] = servingName(leg.name, held);
    }
    const decided = decideServing({
      verdicts,
      wasServing: (name) => isLegServing(servedAs[name] ?? name),
      unknownSince: unknownVerdictSince,
      feedStale: feedIsStale({
        connected: connection.isConnected(), feedOkAt: state.feedOkAt, startedAt, now: now(),
      }),
      now: now(),
    });
    // A copy that is behind the end of the feed does not answer the product list (servingDecision.js).
    const serving = withoutBehindLegs(decided, {
      behind: state.behind, behindSince: state.behindSince, now: now(), connected: connection.isConnected(),
      sticky: readBehindFlag(), caughtUpThisSession: state.caughtStreak >= SETTLED_PASSES, holdUntil: state.liveHoldUntil,
    });
    if (serving.length < decided.length) {
      // Remembered across opens ONLY for a copy that is genuinely behind: not because the remembered flag or the hold dropped the legs
      // (that would re-write the flag every pass and keep a phone live for good).
      if (state.behind && state.behindSince != null && now() - state.behindSince > BEHIND_GRACE_MS) writeBehindFlag(true);
      if (now() >= state.liveHoldUntil) state.liveHoldUntil = now() + LIVE_HOLD_MS;
    } else if (state.caughtStreak >= SETTLED_PASSES && now() >= state.liveHoldUntil) {
      state.liveHoldUntil = 0;
    }
    lastServing = serving;
    // Legs this account COULD read that are not served locally — each one is
    // a live subscription some screen may be holding. A leg the account may
    // not read at all (not-permitted) has no live source either, so it does
    // not count against the device. idleSuspend asks this: a device parks its
    // connection only when nothing it could read is being read live.
    // (Fable-vs-spec review, PR #639: "mirrored" used to mean ANY leg served.)
    const unserved = [];
    for (const leg of MIRROR_LEGS) {
      if (serving.includes(leg.name)) continue;
      let reason = null;
      try { reason = (await getLegHealth(db, leg.name))?.reason ?? null; } catch { /* unknown: counts */ }
      if (reason !== "not-permitted") unserved.push(leg.name);
    }
    readableUnserved = unserved;
    setServingLegs(serving.map((name) => servedAs[name] ?? name));
    // A device serving locally has no whole-node subscriptions to make a stale
    // bundle obvious, so its reload becomes forced rather than advisory.
    setForcedUpdateMode(serving.length > 0);
    return serving;
  }

  let timer = null;
  let stopped = false;
  let suspended = false;
  let passes = 0;
  // ── THE TWO FACTS THAT DECIDE WHETHER ANYTHING READS RTDB ─────────────────
  //
  // `consented` — has somebody on this device tapped Download? Read once at
  // start and set by the tap. NOTHING in this engine may read the database
  // before it is true. The consent gate is not a screen with a button on it;
  // it is this variable, and the screen is how it gets set.
  //
  // `wanted` — has anything actually asked for the steady-state pass loop?
  // The auth listener used to schedule a pass by itself, which turned sign-in
  // into a download on a device nobody had asked: the pass loop repairs any
  // leg without a setup marker, one per pass, which on a fresh device is ALL
  // of them — a complete second download path, unconsented, and finishing
  // without the forced census that makes a first copy safe to serve.
  // (Fable-vs-spec review, PR #624.)
  let consented = !!(await db.getMeta(CONSENT_META));
  let wanted = false;

  // Was the pass about to run asked for by the live signal? Set by the signal,
  // cleared by the pass that answers it: the engine walks the two histories
  // on a signal pass only every few minutes (sync.js SIGNAL_RANGE_EVERY_MS).
  let signalled = false;
  async function runOnePass() {
    const signal = signalled;
    signalled = false;
    // The feed is CURRENT only if this pass actually read it. Skipped (backing
    // off, benched) or failed is not current, however recent the pass. Told
    // the moment the feed step ends (onFeed), so the "Updating…" pill comes
    // down — or turns into "Couldn't update" — without waiting for the range
    // walks behind it.
    const noteFeed = (feed, failed) => {
      // Rows a page wrote are on disk even when the page was then abandoned
      // (a later store fenced): their readers hear of it either way.
      if (feed?.skipped && (feed.applied ?? 0) + (feed.deleted ?? 0) > 0) {
        bumpLegs(MIRROR_LEGS.filter((l) => l.feed === "changes").map((l) => l.name));
        if (feed.paths?.length) confirmPending(feed.paths);
      }
      if (feed && !feed.skipped && !failed) {
        // Screens whose rows the feed moved are woken, and this device's own
        // echoed writes confirmed, BEFORE the pill comes down (CodeRabbit,
        // #1021) — not after the range walks.
        if ((feed.applied ?? 0) + (feed.deleted ?? 0) > 0) {
          bumpLegs(MIRROR_LEGS.filter((l) => l.feed === "changes").map((l) => l.name));
        }
        if (feed.paths?.length) confirmPending(feed.paths);
        // Two facts, not one. The feed ANSWERS (servingDecision: the copy is
        // being kept, do not fall back to whole-node live reads); and the copy
        // is CURRENT, which is true only at the end of the log.
        state.feedOkAt = now();
        state.behind = feed.caughtUp === false;
        state.behindSince = state.behind ? (state.behindSince ?? now()) : null;
        state.caughtStreak = state.behind ? 0 : state.caughtStreak + 1;
        if (state.behind) markMirrorFeedProgress(state.feedOkAt);
        else { state.caughtUpAt = state.feedOkAt; markMirrorFeedOk(state.feedOkAt); if (state.caughtStreak >= SETTLED_PASSES) writeBehindFlag(false); }
      } else {
        // Pages that did land before one failed are progress: the copy is still
        // being kept (servingDecision), it is just not current.
        if (feed?.skipped === "failed") { state.feedOkAt = now(); state.behind = true; state.behindSince = state.behindSince ?? now(); state.caughtStreak = 0; }
        // A feed that FAILS on its first page applied nothing, so it never said "behind"
        // (Ayob's iPhone: a key page that times out every pass, still serving its
        // stale copy as current). Failing for longer than the grace since it was
        // last at the end of the log IS behind.
        if (failed && !state.behind && now() - (state.caughtUpAt ?? startedAt) > BEHIND_GRACE_MS) {
          state.behind = true; state.behindSince = state.behindSince ?? now(); state.caughtStreak = 0;
        } else if (failed) { state.caughtStreak = 0; }
        markMirrorFeedFailed(now());
      }
    };
    const report = await engine.runPass({ signal, onFeed: noteFeed });
    state.lastPass = { at: now(), ...report };
    state.lastError = report.errors.length ? report.errors[0] : null;

    // Wake the screens whose nodes moved — and only those. (The change-fed
    // legs were woken in noteFeed, the moment the feed step ended.)
    for (const r of report.range) if (r.added > 0) bumpLegs([r.leg]);
    // A re-walk that replaced a copy may have changed values only (no row
    // added or removed), so it wakes its readers on its own account.
    const rewalkedOk = (report.rewalked ?? []).filter((r) => r.ok && !r.restored).map((r) => r.leg);
    if (rewalkedOk.length) bumpLegs(rewalkedOk);

    // The echo of this device's own writes is only worth keeping until the
    // feed brings the same fact back round. Dropping it the moment it does,
    // rather than letting it expire on a timer, is what stops it hiding
    // someone else's later change.
    // (Done in noteFeed, as soon as the feed step ended.)

    // Unsent writes are a reason not to reload, and the update checker's busy
    // registry is where that already lives.
    setUpdateBusy("offline-mirror-pending-writes", pendingCount() > 0);

    await refreshServing();
    passes += 1;
    // Behind the data, never in front of it: not while changes are waiting,
    // and not awaited (it can take 90 s, and the next read of the log waited
    // for it). It pauses by itself while a pass is running.
    if (!state.behind && passes % PHOTO_PASS_EVERY === 0) runPhotoPass();
    await reportHealth();
    return report;
  }

  let photosRunning = false;
  async function runPhotoPass() {
    if (photosRunning || !isPhotoCacheApiAvailable() || !storage) return;
    photosRunning = true;
    try {
      const products = await readWholeLeg(db, "products");
      if (products === MISS || !products) return;
      const list = Object.values(products).filter((p) => p && p.id);
      state.photos = await primePhotoCachePass({
        db, storage, cache: await openPhotoCache(), products: list, now,
        setTimeoutFn,
        isBusy: () => passRunning || stopped || suspended, busyPollMs: PHOTO_YIELD_MS,
      });
    } catch (err) {
      // A photo problem must NEVER disable the data legs. It is recorded and
      // the pass goes on.
      state.photos = { error: err.message };
    } finally { photosRunning = false; }
  }

  function schedule(ms) {
    if (stopped || suspended) return;
    clearTimeoutFn(timer);
    timer = setTimeoutFn(tick, ms);
  }

  // ONE pass at a time. A pass still resolving when the device suspended (its
  // network call parked by goOffline) must not run alongside the pass a
  // resume starts: the late one finishes, and its own `finally` schedules the
  // next. (Sonnet architect review, PR #639.)
  // A tick that arrives meanwhile (a resume's catch-up) is not dropped: it
  // runs as soon as the pass in flight has finished.
  let passRunning = false;
  let feedTimeouts = 0; // in a row
  let reopenedAt = null; // when a pass last reopened the socket
  // …by a pass, or by anything else that does it (coming back to the page).
  const mayReopen = () => now() - Math.max(reopenedAt ?? -Infinity, lastBounceTime() || -Infinity) >= reopenEvery;
  let reopenEvery = SOCKET_REOPEN_EVERY_MS;
  const reopenSocket = () => {
    if (!autoRetryUpdate(now())) return;
    if (reopenedAt !== null) reopenEvery = Math.min(SOCKET_REOPEN_MAX_MS, reopenEvery * 2);
    reopenedAt = now();
  };
  let passAgain = false;
  async function tick() {
    if (stopped) return;
    if (passRunning) { passAgain = true; return; }
    passRunning = true;
    try { await tickOnce(); } finally {
      passRunning = false;
      if (passAgain) { passAgain = false; schedule(0); }
    }
  }
  async function tickOnce() {
    // ── THE KILL SWITCH, CHECKED BY THE ENGINE ITSELF ───────────────────────
    // MirrorGate stops the runtime when the switch goes false, and that is the
    // path that runs. This is the second lock on the same door: a runtime
    // started by anything else — a future caller, a test, a gate someone
    // deletes — still cannot do a single pass against a switch that is off.
    // It costs one synchronous localStorage read a minute.
    if (!offlineMirrorEnabled() || !consented) { runtime.stop(); return; }
    let ms = PASS_INTERVAL_MS;
    try {
      const liveUid = () => (auth ? auth.currentUser?.uid ?? null : currentUser?.uid ?? null);
      const uidBefore = liveUid();
      await ensureAccess();
      // Scope resolution is abandoned when the account goes while it is being
      // asked. A pass then would run for nobody (and a refusal it met would be
      // recorded against whoever signs in next): skip it, and try again soon.
      if (liveUid() !== uidBefore) { ms = PASS_BACKOFF_MS; return; }
      const report = await runOnePass();
      const feedError = report.errors.find((e) => e.where === "feed");
      if (!feedError) feedTimeouts = 0;
      // Is the socket slow, or dead? A slow one answers in the end; one that
      // has left a read unanswered this long is reopened: for the screens
      // reading live on it, and for a shop tablet's own orders, which the feed
      // can only read there (whether or not this pass's feed failed on them).
      const waitingSince = adapter.socketWaitingSince?.() ?? null;
      if (waitingSince !== null) {
        if (now() - waitingSince >= SOCKET_DEAD_AFTER_MS && mayReopen()) reopenSocket();
      } else if (!feedError && !report.feed?.offSocket) { reopenedAt = null; reopenEvery = SOCKET_REOPEN_EVERY_MS; }
      if (report.feed && !report.feed.skipped && report.feed.caughtUp === false) {
        // READ ON AT ONCE. The cursor moved, so this always ends.
        signalled = true;
        ms = 0;
      } else if (feedError && (feedError.reason === "OfflineTimeoutError" || feedError.reason === "FeedRestError" || isLostTransaction(feedError))) {
        ms = FEED_RETRY_MS[Math.min(feedTimeouts, FEED_RETRY_MS.length - 1)];
        const first = feedTimeouts === 0;
        feedTimeouts += 1;
        signalled = true;
        // The log itself did not answer, either way: the line is dead (a phone
        // that slept). Reopen it now; the retry also asks for a pass. Not on
        // every timeout after that — see SOCKET_REOPEN_EVERY_MS.
        if (/key page/.test(feedError.message ?? "") && (first || mayReopen())) reopenSocket();
      } else {
        feedTimeouts = 0;
        if (report.errors.length) ms = PASS_BACKOFF_MS;
      }
    } catch (err) {
      state.lastError = { where: "pass", reason: err.name, message: err.message };
      ms = PASS_BACKOFF_MS;
      // A pass that could not finish still has to re-decide what is served:
      // a feed that has been failing on a live line for FEED_STALE_MS must
      // leave the hint even if no pass ever gets as far as refreshServing.
      await refreshServing().catch(() => {});
    } finally {
      // See the header: the ONLY place the next pass is scheduled.
      schedule(ms);
    }
  }

  // A reconnection is the one event worth interrupting the cadence for: a
  // device that has been off the line has a backlog and a person in front of
  // it.
  const unwatchConnection = connection.subscribe(() => {
    if (connection.isConnected() && !stopped) schedule(0);
    // Offline there is no live source: legs dropped for being behind go back to the saved copy now, not at the next pass.
    else if (!connection.isConnected() && !stopped) refreshServing().catch(() => {});
  });

  // ── THE LIVE SIGNAL ───────────────────────────────────────────────────────
  //
  // Without this the mirror is exactly as stale as PASS_INTERVAL_MS, and a
  // minute between one device's write and another's screen is not "what it
  // displays today". The subscription streams change RECORDS (~60 bytes),
  // never a node, and it only ever asks for a pass — the page is read and
  // committed by the one tested path.
  let signalUnsub = null;
  let signalTimer = null;
  async function watchChanges() {
    if (signalUnsub || stopped || suspended) return;
    const after = (await db.getMeta(FEED_CURSOR_META)) ?? null;
    if (stopped || suspended || signalUnsub) return;
    signalUnsub = adapter.subscribeNewChanges(CHANGES_ROOT, after, () => {
      // After a timeout the retry already on its way reads this too: a busy
      // shop must not turn a slow line into back-to-back attempts.
      if (stopped || feedTimeouts > 0) return;
      // Debounced: a refill run writes hundreds of records and they should
      // cost one pass, not hundreds.
      clearTimeoutFn(signalTimer);
      signalTimer = setTimeoutFn(() => { signalled = true; schedule(0); }, SIGNAL_DEBOUNCE_MS);
    });
  }

  // ── THE DOWNLOAD RUNS BEHIND THE STAFF, NOT IN FRONT OF THEM ──────────────
  //
  // The first version of this held the app behind a progress bar until 104 MB
  // had landed. That is the wrong trade on a shop floor: the app works
  // perfectly well on live reads — it is what it did for two years — and a
  // person who cannot serve a customer because a bar is at 38% is a person
  // whose till is a phone in someone else's hand.
  //
  // So: one tap on Download, the app opens THAT INSTANT, and this runs
  // underneath it. Until it finishes, nothing serves locally (refreshServing
  // only runs at the end) and every screen reads live exactly as it does
  // today. The only thing that changes at the end is where the numbers come
  // from.
  //
  // IT RESUMES. runSetup skips a leg that is already set up and staging.js
  // resumes a part-finished leg from the last page that actually landed, so a
  // download interrupted by a closed tab, a flat battery or a dropped line
  // picks up where it stopped rather than starting again. A failure retries on
  // its own every SETUP_RETRY_MS for as long as the app is open.
  // Is this device serving any leg right now (from this session or, via the
  // synchronous hint, the last one)?
  const servingAnything = () => MIRROR_LEGS.some((l) => isLegServing(l.name));

  // The legs that DID land are worth keeping current: the same forced census
  // the success path runs, then serving from what is verified, then the pass
  // loop — which keeps them current and repairs whatever is missing.
  // `afterDownload` — this run downloaded at least one leg, so the census is
  // the one that verifies a download: it always runs, whatever else on the
  // device is parked (sync.js checkCensus).
  async function handOverToPassLoop({ afterDownload = false } = {}) {
    state.downloading = false;
    try { state.setupCensus = await engine.checkCensus({ force: true, afterDownload }); }
    catch (e) { state.setupCensus = { error: e.message }; }
    await refreshServing();
    await reportHealth();
    runtime.start();
  }

  let setupLoop = null;
  function downloadInBackground() {
    if (setupLoop) return setupLoop;
    state.downloading = true;
    setupLoop = (async () => {
      let failedAttempts = 0;
      for (;;) {
        // The kill switch, and a sign-out, both end the download. Asked here
        // AND passed into runSetup, which asks it between legs.
        if (stopped || !offlineMirrorEnabled()) { state.downloading = false; return null; }
        try {
          await ensureAccess();
          state.setup = await engine.runSetup({
            keepGoing: () => !stopped && offlineMirrorEnabled() && signedInEnough(),
          });
          // ABANDONED IS NOT FINISHED. A kill switch, a sign-out or a stop
          // ends the leg loop without throwing, and treating that as a
          // completed download would census a copy that is not there, stamp
          // the serving hint from it and start the pass loop on a device that
          // has just been told to stop. It simply stands down; the next open,
          // or the switch coming back, resumes it.
          if (state.setup?.abandoned) { state.downloading = false; return null; }
          state.setupError = null;

          // ── VERIFIED BEFORE IT IS SERVED ─────────────────────────────────
          //
          // A first download has nothing to compare itself against: the shrink
          // guard protects a copy that already exists, and on a fresh device
          // `held` is 0, so a catalogue truncated to a fifth of itself is
          // "bigger than what I had" and is accepted. That is precisely the
          // POS incident — 4,654 products read as 799 because a short page was
          // taken for the end of the node — in the one state the guard cannot
          // see.
          //
          // /mirror_counts is the outside opinion, and it is asked HERE,
          // FORCED, before refreshServing decides what this device may serve.
          // A leg that disagrees with the census is marked failed and its
          // setup marker dropped, so it is not served and the ordinary pass
          // loop downloads it again. Nothing is deleted, and nothing short is
          // ever vouched for.
          try { state.setupCensus = await engine.checkCensus({ force: true, afterDownload: true }); }
          catch (err) { state.setupCensus = { error: err.message }; }

          await refreshServing();
          bumpLegs(MIRROR_LEGS.map((l) => l.name));
          state.downloading = false;
          await reportHealth();
          runtime.start();
          return state.setup;
        } catch (err) {
          // NOTHING IS LOST. Every leg that landed is on disk with its health
          // record; the next attempt starts from the first one that did not,
          // and a range leg from the cursor it last committed.
          failedAttempts += 1;
          const failedLegs = err.failedLegs ?? [];
          state.setupError = {
            at: now(), reason: err.name, message: err.message,
            legs: failedLegs.map((f) => f.leg),
          };
          // WHERE is the failing LEG, not "setup" — it is what the fleet
          // screen shows, and "movements" is what somebody can act on.
          state.lastError = {
            where: failedLegs[0]?.leg ?? err.leg ?? "setup", reason: err.name, message: err.message,
          };
          // Reported NOW. A device stuck in its download used to report
          // nothing at all, which is why the fleet screen could not see #624.
          await reportHealth();

          // Nothing left this session can try? Stop, and say so — never loop.
          let missing = [];
          try { missing = (await engine.setupState()).legs.filter((l) => !l.ready).map((l) => l.leg); }
          catch { /* treat as "unknown": keep the backoff, never a tight loop */ }
          const benched = new Set(engine.legFailures().filter((f) => f.benched).map((f) => f.leg));
          // A leg the census has parked is not going to be downloaded by a
          // retry either (sync.js censusParked): for this loop it is the same
          // as benched — nothing left to try.
          try { for (const leg of await engine.parkedLegs()) benched.add(leg); } catch { /* keep the backoff */ }
          if (missing.length > 0 && missing.every((l) => benched.has(l))) {
            state.setupError = { ...state.setupError, gaveUp: [...benched] };
            console.warn("offline mirror: the download gave up on", [...benched].join(", "),
              "for this session — it will try again the next time the app is opened.");
            await handOverToPassLoop({ afterDownload: (err.downloadedLegs ?? []).length > 0 });
            return null;
          }
          // ── A DEVICE ALREADY SERVING MUST NOT WAIT FROZEN ────────────────
          // Its screens are reading the legs it served last session, and only
          // the pass loop's change feed keeps them current. Waiting out a
          // retry here left them frozen for up to an hour at a time: on
          // 26 Sep 2026 Junid's iPhone kept showing the Air Force 1 White as
          // Clothing while every edit he made landed on the server, because
          // its stock leg kept failing to assemble. The pass loop repairs the
          // missing leg itself (one per pass, with the same per-leg backoff),
          // so the download is handed to it rather than retried beside it.
          if (servingAnything()) {
            await handOverToPassLoop({ afterDownload: (err.downloadedLegs ?? []).length > 0 });
            return null;
          }
          const wait = Math.min(SETUP_RETRY_MAX_MS, SETUP_RETRY_MS * 2 ** (failedAttempts - 1));
          console.warn("offline mirror: the download stopped —", err.message,
            `— it will try again by itself in ${Math.round(wait / 60000)} min.`);
          await new Promise((resolve) => setTimeoutFn(resolve, wait));
        }
      }
    })().finally(() => { setupLoop = null; });
    return setupLoop;
  }

  const runtime = {
    db, adapter, engine, connection, state,
    // Awaited by nothing on the staff's path. Kept as a promise for the tests
    // and for a caller that wants to know when the copy is complete.
    async setup(opts) {
      state.setup = await engine.runSetup(opts);
      await refreshServing();
      bumpLegs(MIRROR_LEGS.map((l) => l.name));
      return state.setup;
    },

    // ── THE ONE QUESTION A DEVICE IS EVER ASKED ─────────────────────────────
    //
    // "Has somebody on this device tapped Download?" Asked once per device;
    // afterwards the copy resumes by itself on every open until it is complete.
    async hasConsented() {
      return !!(await db.getMeta(CONSENT_META));
    },
    // Awaits the one small IndexedDB write that records the tap, and NOT the
    // download it starts. Returning the loop's promise would be the obvious
    // thing and is the bug: the gate awaits this call, so it would sit on the
    // screen for the whole 104 MB and the button would say "Starting…" over a
    // covered app for four minutes. The download is deliberately dropped on
    // the floor here — it reports through state and the status dot.
    async consentAndDownload() {
      await db.setMeta(CONSENT_META, { at: now(), buildVersion });
      consented = true;
      downloadInBackground();
      return true;
    },
    downloadInBackground,

    // ── WHAT THIS DEVICE SHOULD BE DOING, RIGHT NOW ─────────────────────────
    //
    // Called on a start, and again every time the fleet switch comes back on.
    // Three states and one of them is a question: a complete copy runs the
    // pass loop, an incomplete copy that has been agreed to resumes its
    // download, and a device nobody has asked yet is left alone for the gate
    // to ask. Before this existed, a switch flipped back ON called start()
    // only — so a device killed mid-download never finished it except through
    // the pass loop's repair side door, unverified.
    async resume() {
      if (!offlineMirrorEnabled()) return "off";
      if (!consented) return "needs-consent";
      const setup = await engine.setupState();
      if (setup.done) { runtime.start(); return "running"; }
      // Incomplete, but already serving legs from an earlier session, and a
      // leg really is missing: the pass loop keeps the served legs current AND
      // repairs what is missing. A download run instead would leave them
      // frozen until it finished (see handOverToPassLoop's caller in
      // downloadInBackground). Every leg ready but the device marker missing
      // (closed between the last leg and the stamp) takes the download path,
      // which finds nothing to fetch and runs the forced census + stamp.
      // (CodeRabbit, PR #651.)
      if (!setup.ready && servingAnything()) { runtime.start(); return "running"; }
      downloadInBackground();
      return "downloading";
    },
    // ── PROGRESS COMES FROM THE DISK, NOT FROM THIS SESSION'S MEMORY ────────
    //
    // `state.setupDone` only knows what THIS session downloaded, and runSetup
    // skips the legs that are already there — so a device that had 90 MB on
    // disk and was reloaded showed "0% (0 MB of 104 MB)" while it finished the
    // last leg. The legs that are set up are a fact on the device; ask it.
    // (Fable-vs-spec review, PR #624.)
    async downloadProgress() {
      let legsDone = [...state.setupDone];
      try {
        const setup = await engine.setupState();
        legsDone = setup.legs.filter((l) => l.ready).map((l) => l.leg);
      } catch { /* the session's own list is a fair fallback */ }
      return {
        downloading: state.downloading,
        legsDone,
        current: state.setupProgress?.leg ?? null,
        error: state.setupError,
      };
    },
    onSetupProgress(listener) {
      progressListeners.add(listener);
      return () => progressListeners.delete(listener);
    },
    refreshServing,
    setupState: () => engine.setupState(),
    runOnePass,
    // `stopped` is cleared here as well as on an auth transition: a public
    // start()/stop() pair whose start() silently does nothing after a stop()
    // is a trap for the next caller, even though nothing does that today.
    // (Sonnet verification review, PR #618.)
    // Refuses against a switch that is off, against a device that has not
    // agreed to hold a copy, and against a session with nobody signed in —
    // every mirrored node's read rule requires a signed-in, non-anonymous
    // user, and a listener registered before that is refused without retrying.
    start() {
      if (!offlineMirrorEnabled() || !consented) return;
      wanted = true;
      if (!signedInEnough()) return;
      stopped = false; schedule(0); watchChanges();
    },
    // ── IDLE: SUSPEND AND RESUME (idleSuspend.js decides when) ──────────────
    //
    // Suspending stops the pass loop and closes the change-feed signal; it
    // does not stop serving — the copy on disk is still the copy, and a
    // suspended device is one nobody is looking at. Nothing is dropped:
    // resuming re-opens the signal from the cursor STORED IN INDEXEDDB (not
    // the one the signal was first opened with at boot, which on a device
    // left open all day re-downloaded every change since the morning on each
    // reconnect) and runs a pass at once, which reads the feed from that same
    // cursor. A resume is a catch-up, never a fresh download.
    suspendLive() {
      if (stopped || suspended) return false;
      suspended = true;
      setMirrorSuspended(true);
      clearTimeoutFn(timer);
      clearTimeoutFn(signalTimer);
      if (signalUnsub) { signalUnsub(); signalUnsub = null; }
      return true;
    },
    resumeLive() {
      if (!suspended) return false;
      suspended = false;
      setMirrorSuspended(false);
      startedAt = now();
      if (stopped || !wanted) return true;
      schedule(0);
      watchChanges();
      return true;
    },
    isSuspended: () => suspended,
    // ── COMING BACK TO THE APP: CATCH UP NOW ───────────────────────────────
    // A pass reads the change feed from the cursor stored on the device —
    // changes only. Asked for by MirrorGate when the page becomes visible and
    // the last good feed read is older than RESUME_SAFE_MS, so the
    // "Updating…" marker comes down in seconds rather than at the next tick.
    catchUp() {
      if (stopped || suspended || !wanted) return false;
      signalled = true; // the changes only; the histories keep their own cadence
      schedule(0);
      return true;
    },
    // Every leg this account may read is served from the local copy.
    fullyMirrored: () => lastServing.length > 0 && readableUnserved.length === 0,
    stop() {
      stopped = true;
      wanted = false;
      clearTimeoutFn(timer);
      unwatchConnection();
      if (signalUnsub) { signalUnsub(); signalUnsub = null; }
      clearTimeoutFn(signalTimer);
      connection.stop();
      // Nothing may go on claiming this device serves locally once the mirror
      // has stopped: every hook reads that hint synchronously and would skip
      // the live subscription it now needs.
      setServingLegs([]);
      setForcedUpdateMode(false);
      setMirrorSuspended(false);
      resetMirrorFreshness();
    },
  };

  // ── THE DEVICE'S OWN REPORT ───────────────────────────────────────────────
  //
  // One small record per device at /mirror_devices/{deviceId}, written only
  // when something a person would act on has changed (deviceHealth.js decides,
  // and rate-limits). It is the only way to answer "is the fleet actually
  // working" without picking up twenty tablets.
  // "Is there a user whose credentials a mirrored read can actually use?"
  // With no auth object at all — the tests, and only the tests — the answer is
  // yes, because there is nothing to wait for.
  function signedInEnough() {
    if (!auth) return true;
    const u = currentUser ?? auth.currentUser ?? null;
    return !!u && u.isAnonymous !== true;
  }

  let lastReport = null;
  // The last serving list refreshServing computed. reportHealth used to
  // recompute it — 21 more IndexedDB reads on every pass — for a number the
  // pass had just worked out.
  let lastServing = [];
  // Who is signed in on this device, for the report. Read, never enforced —
  // every rule in this database is enforced by the database.
  let currentUser = auth?.currentUser ?? null;
  async function reportHealth({ user = null } = {}) {
    try {
      const legs = [];
      for (const leg of MIRROR_LEGS) {
        const health = await getLegHealth(db, leg.name).catch(() => null);
        const vouched = vouchingRecord(health);
        legs.push({
          name: leg.name,
          ok: health?.ok === true,
          // A refused SCOPED read is reported under its own word, so it shows
          // in this device's `guard` (deviceHealth.guardTripped passes over a
          // plain not-permitted, which is ordinary) and can be counted.
          reason: health?.reason === "not-permitted"
            && typeof health?.detail === "string" && health.detail.startsWith(SCOPED_READ_REFUSED)
            ? SCOPED_READ_REFUSED : health?.reason ?? null,
          rows: vouched?.rows ?? null,
          at: vouched?.at ?? null,
        });
      }
      const { deviceId, label } = thisDevice();
      const setup = await engine.setupState();
      const record = deviceRecord({
        deviceId, label, buildVersion, now,
        uid: user?.uid ?? currentUser?.uid ?? null,
        email: user?.email ?? currentUser?.email ?? null,
        legs,
        serving: lastServing,
        complete: setup.done,
        downloading: state.downloading,
        switchOn: offlineMirrorEnabled(),
        lastSyncAt: legs.reduce((m, l) => Math.max(m, l.at ?? 0), 0) || null,
        lastPassAt: state.lastPass?.at ?? null,
        lastError: state.lastError,
        bytes: await bytesToday(db, { now }),
        photos: await heldPhotoCount(db).catch(() => null),
        pending: pendingCount(),
        failing: engine.legFailures(),
        storage: await storageSnapshot({ now }).catch(() => null),
        cursorAt: msFromPushKey(await db.getMeta(FEED_CURSOR_META).catch(() => null)),
        caughtUpAt: state.caughtUpAt, behind: state.behind,
        feedOffSocket: state.lastPass?.feed?.offSocket === true,
      });
      const written = await reportDeviceHealth({
        write: (path, value) => adapter.writePath(path, value),
        record,
        last: lastReport,
      });
      if (written) lastReport = written;
    } catch (err) {
      // A device that cannot report its health goes on working perfectly well.
      console.warn("offline mirror: health report failed —", err?.message ?? err);
    }
  }
  runtime.reportHealth = reportHealth;

  // Is this account bound to one shop? Asked once per account per session:
  // the account's own destShop, a few bytes, readable by every account. A
  // failed read THROWS — the caller is a pass or a download, both of which
  // back off and ask again — because guessing "not bound" would send a shop
  // tablet back to the refused whole-node read and drop the copy it holds.
  // With no auth object (the tests) there is no account and nothing to ask.
  let scopeAsking = null;
  async function resolveScope(uid) {
    if (!auth) return;
    // A resolution still IN FLIGHT is joined before the cached uid is trusted:
    // scope.uid is set before applyLegScopes has emptied a store that belonged
    // to the previous scope, and a caller that took the cached uid as "done"
    // would start a pass over it (or go on after the reset failed).
    if (scopeAsking?.uid === uid) return scopeAsking.promise;
    if (scope.uid === uid) return;
    const promise = (async () => {
      const shop = await rawAdapter.readPath(`users/${uid}/destShop`);
      if ((auth.currentUser?.uid ?? null) !== uid) return;      // signed out meanwhile
      scope.values = validScopeValue(shop) ? { orders: shop } : {};
      scope.uid = uid;
      try {
        const changed = await engine.applyLegScopes();
        if (changed.length) await refreshServing();
      } catch (err) {
        scope.uid = null;
        throw err;
      }
    })().finally(() => { if (scopeAsking?.promise === promise) scopeAsking = null; });
    scopeAsking = { uid, promise };
    return promise;
  }

  // Asks the database, once per signed-in account, which held legs that
  // account may read — see engine.checkAccess. Only ever called from the two
  // consented paths (a pass, a download), so it never reads unasked.
  async function ensureAccess() {
    const uid = currentUser?.uid ?? auth?.currentUser?.uid ?? null;
    // First, always: a pass or a download under the wrong scope would read
    // the wrong part of /orders (or be refused all of it).
    if (uid) await resolveScope(uid);
    // Signed out, or somebody else, while that was being asked: this call was
    // for an account that is no longer here. Asking the database what "it"
    // may read now would ask as nobody, be refused, and mark the copy this
    // device holds not-permitted.
    if (uid && auth && (auth.currentUser?.uid ?? null) !== uid) return;
    if (!uid || readAccessUid() === uid) return;
    const { unchecked } = await engine.checkAccess();
    // Anything unanswered (a timeout) leaves this account UNCHECKED: nothing
    // is served to it yet, and the next pass asks again.
    if (unchecked.length) return;
    writeAccessUid(uid);
    await refreshServing();
  }
  runtime.ensureAccess = ensureAccess;
  runtime.tickOnce = tickOnce;

  // A copy taken by the old pager may be short and still be in the serving
  // hint from the last session. Retire it before anything trusts the hint.
  // Local only: IndexedDB in, health records out, no RTDB read. (Here, below
  // every `let` refreshServing touches — not at the top of the function.)
  try {
    const retired = await engine.retireOldPagerCopies();
    if (retired.length) await refreshServing();
    // A leg the LAST account could not read is asked again for this one.
    await engine.clearNotPermitted();
  } catch (err) {
    console.warn("offline mirror: could not retire old-pager copies —", err?.message ?? err);
  }

  // Nothing runs until there is a signed-in, non-anonymous user, and
  // everything stops when there is not — every mirrored node's read rule says
  // so, and a read registered before sign-in is rejected without retrying.
  if (auth) {
    const { onAuthStateChanged } = await import("firebase/auth");
    onAuthStateChanged(auth, (user) => {
      currentUser = user ?? null;
      // A DIFFERENT ACCOUNT: nothing is served from the copy until its read
      // rights have been checked (ensureAccess, on the next pass). Synchronous,
      // so no screen renders one account's copy for another in between.
      if (user?.uid && readAccessUid() !== user.uid) setServingLegs([]);
      // Signed out, or someone else: serving.js already refuses the old hint
      // (it is keyed to the account); every screen is told to ask again.
      notifyServingChanged();
      const usable = signedInEnough() && offlineMirrorEnabled();
      // It RESUMES what was already wanted. It does not decide that something
      // should run: a sign-in is not a request for a 104 MB download, and
      // treating it as one is how this engine used to download the whole shop
      // onto a device whose staff had never been asked.
      if (usable && wanted) { stopped = false; schedule(0); }
      else if (!usable) { clearTimeoutFn(timer); stopped = true; }
    });
  }

  return runtime;
}

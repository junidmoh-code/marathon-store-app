// ─── ONE LOCAL READ PER PATH, FOR THE WHOLE SESSION ─────────────────────────
//
// useMirroredPath used to keep its answer in the hook: every component that
// read a path rebuilt it from IndexedDB for itself, and a component that
// unmounted threw its copy away. On the refill screens that was the complaint
// Junid's staff had (1 Dec 2026): change section in Source and come back, and
// the list "loads again from scratch" — a fresh RefillQueue started at
// PENDING and rebuilt every row of /refill_requests from the device's own
// disk, while SourceView and the home screen each held their own copy of the
// same rows.
//
// This is the same cure PR #300 gave /insights_log, per PATH: one ref-counted
// store (src/data/refCountedStore.js) for each mirrored path, living in this
// module — above every screen and every section switcher. So:
//
//   • N components reading a path share ONE rebuild and ONE copy in memory;
//   • a component that mounts while the store is open, or within the hold
//     after the last reader left, gets the last answer SYNCHRONOUSLY, on its
//     first render — no pending state, no rebuild, nothing to wait for;
//   • a change-feed pass that moves the leg re-reads once, however many
//     screens are showing it, and the old answer stays up until the new one
//     lands (the 21 Sep "list vanishes and comes back" rule, unchanged);
//   • the copy is dropped HOLD_MS after the last reader leaves, and at once on
//     sign-out (destroyAllMirroredPathStores, wired to identityChange) —
//     synchronously, the PR #300 lesson.
//
// DISPLAY ONLY. Nothing here is read by a write: every stock, order and money
// write still reads the live value inside its own transaction or
// applyMovement.
//
// The read itself — ask whether the leg can answer, read, retry a "could not
// ask", fall back — is what the hook did before, moved here unchanged.

import { createRefCountedStore } from "../data/refCountedStore";
import { offlineMirrorEnabled } from "./killSwitch";
import { getMirrorDbHandle } from "./mirrorDbHandle";
import { legFor, readMirroredPath, MISS } from "./localReads";
import { legVerdict } from "./health";
import { subscribeMirror, versionKey } from "./mirrorSignal";
import { subscribeServing, servingKeyFor, servedNamesOf } from "./serving";
import { onIdentityChange } from "../utils/identityChange";

// `verdict` is what a CALLER acts on, and it has three values because the
// decision it drives — "may I skip the live subscription?" — has three
// answers. Conflating "not yet" with "no" costs a whole-node download on every
// first render; conflating it with "yes" leaves a screen blank while a device
// that cannot serve locally waits for an answer that will never come.
//
//   "pending"   the local copy is expected to answer, but has not yet.
//   "mirror"    it has. `value` is what the server would have returned.
//   "fallback"  it cannot. Open the live read.
export const PENDING = Object.freeze({ value: null, settled: false, error: false, verdict: "pending" });
export const FALLBACK = Object.freeze({ value: null, settled: false, error: false, verdict: "fallback" });

// ── HOW LONG "I COULD NOT ASK" IS GIVEN ─────────────────────────────────────
//
// A check or a local read that fails is asked again after each of these
// delays. While it is being asked, a screen that already had a local answer
// for this path KEEPS it — the same thing a live onValue does between
// snapshots. When they are used up, the path falls back to its live read, so
// a device whose database has genuinely gone never sits on a copy it cannot
// check: ~4.5 seconds, then live.
export const UNKNOWN_RETRY_MS = Object.freeze([250, 1000, 3000]);

// How long a path's copy is kept after its last reader unmounts. Long enough
// that a walk round the sections of one screen, or out to the home screen and
// back, finds everything still there; short enough that a phone left on
// another screen gives the memory back. (/refill_requests alone is ~9 MB of
// parsed rows.)
export const HOLD_MS = 5 * 60 * 1000;

/**
 * Can the local copy answer for this path right now? "yes", "no" or "unknown".
 *
 * Asked fresh by every store when it opens, when its leg or the serving
 * decision moves, and when a held answer is handed to a new reader — never
 * cached on its own: a leg goes
 * unusable the moment the census marks it drifted or a swap refuses, and a
 * cached "yes" over that is a screen serving a copy the mirror has already
 * disowned.
 *
 * "unknown" — the question could not be put (health.js legVerdict). It is NOT
 * "no": a phone whose IndexedDB handle died in its pocket still holds every
 * row, and treating that as "no" opened a whole-node live read on every
 * mounted screen, every wake (cost watch, 22 Sep 2026).
 */
export async function mirrorVerdict(path) {
  if (!offlineMirrorEnabled()) return "no";
  const match = legFor(path);
  if (!match) return "no";
  try {
    const db = await getMirrorDbHandle();
    return await legVerdict(db, match.leg.name);
  } catch {
    return "unknown";
  }
}

/**
 * The source one path's store opens: asks, reads, and re-reads when the feed
 * moves this path's leg (and only this leg) or the serving decision changes.
 * Calls `onAnswer` with PENDING-shaped answers; returns its close function.
 */
// path → "ask again now", for the one open source of that path's store.
const reaskers = new Map();

export function openMirroredPath(path, onAnswer, {
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  const legName = legFor(path)?.leg?.name ?? null;
  const legs = legName ? [legName] : [];
  let closed = false;
  let run = 0;
  let retryTimer = null;
  let unknownTries = 0;

  const clearRetry = () => { if (retryTimer !== null) { clearTimeoutFn(retryTimer); retryTimer = null; } };

  const ask = () => {
    if (closed) return;
    clearRetry();
    const token = (run += 1);
    const current = () => !closed && token === run;
    // Could not ask. Keep what is on screen (nothing is emitted, so the last
    // answer stands) and ask again; when the retries are spent, go live.
    const couldNotAsk = (err) => {
      if (!current()) return;
      if (unknownTries < UNKNOWN_RETRY_MS.length) {
        const wait = UNKNOWN_RETRY_MS[unknownTries];
        unknownTries += 1;
        retryTimer = setTimeoutFn(() => { retryTimer = null; if (current()) ask(); }, wait);
        return;
      }
      if (err) console.warn(`offline mirror: local read of /${path} failed:`, err);
      onAnswer(FALLBACK);
    };
    (async () => {
      const verdict = await mirrorVerdict(path);
      if (!current()) return;
      if (verdict === "unknown") { couldNotAsk(null); return; }
      if (verdict !== "yes") {
        // Not a failure and not an empty node — a FACT: the hint was stale or
        // the leg has gone unusable since. The caller opens its live read now.
        unknownTries = 0;
        onAnswer(FALLBACK);
        return;
      }
      try {
        const db = await getMirrorDbHandle();
        const value = await readMirroredPath(db, path);
        if (!current()) return;
        if (value === MISS) { unknownTries = 0; onAnswer(FALLBACK); return; }
        unknownTries = 0;
        onAnswer({ value, settled: true, error: false, verdict: "mirror" });
      } catch (err) {
        // A local read that FAILED is not an empty node, and must not be shown
        // as one. Asked again first; falling back is the honest answer after.
        couldNotAsk(err);
      }
    })();
  };

  // Re-read when the feed moves THIS leg, and not when it moves any other; and
  // when the serving decision for it changes (setup finishing, the kill switch).
  let seenVersion = versionKey(legs);
  let seenServing = servingKeyFor(legs);
  const unsubMirror = subscribeMirror(() => {
    const v = versionKey(legs);
    if (v === seenVersion) return;
    seenVersion = v;
    unknownTries = 0;
    ask();
  });
  // The NAMES the leg is served under, not just whether it is: a shop-bound
  // tablet moving from orders@shopA to orders@shopB has no identity change and
  // no version bump, and this store would otherwise go on holding shop A's
  // settled snapshot — which a reader filtering for shop B turns into an empty,
  // settled list. A change from one served name to another sends the answer
  // back to UNSETTLED until the read under the new name lands.
  let seenNames = legName ? servedNamesOf(legName).join(",") : "";
  const unsubServing = subscribeServing(() => {
    const k = servingKeyFor(legs);
    const names = legName ? servedNamesOf(legName).join(",") : "";
    if (k === seenServing && names === seenNames) return;
    const renamed = seenNames !== "" && names !== "" && names !== seenNames;
    seenServing = k;
    seenNames = names;
    unknownTries = 0;
    if (renamed) { run += 1; onAnswer(PENDING); }
    ask();
  });

  ask();
  reaskers.set(path, () => { unknownTries = 0; ask(); });

  return () => {
    closed = true;
    if (reaskers.get(path)) reaskers.delete(path);
    clearRetry();
    unsubMirror();
    unsubServing();
  };
}

// ── THE HOLD IS OFF UNDER THE TEST RUNNER, AND ONLY THERE ───────────────────
// The same rule, for the same reason, as utils/sharedLiveRead.js: a held copy
// is module state that outlives a component, which is the point of it in the
// app and a leak between two tests in one file. The hook tests that predate
// this each mount, assert and unmount, and expect the next test to start with
// nothing read. So nothing is held when Vite's MODE is "test", and the hold is
// exercised by its own tests, which switch it on.
export function holdsInMode(mode) {
  return mode !== "test";
}
let holding = holdsInMode(import.meta.env && import.meta.env.MODE);

const stores = new Map();   // path → store
let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  // SIGN-OUT (or any change of person): every copy goes NOW, synchronously
  // within the auth callback — not on its timer. The next person must never
  // be painted the last one's rows, and a held copy with nobody to read it is
  // megabytes for nothing.
  try { onIdentityChange(() => destroyAllMirroredPathStores()); } catch { /* each read's own auth gate still applies */ }
}

/** The one store for `path`, created on first ask. Opens nothing until retained. */
export function mirroredPathStore(path) {
  wire();
  let store = stores.get(path);
  if (!store) {
    const core = createRefCountedStore({
      open: (onAnswer) => openMirroredPath(path, onAnswer),
      initial: PENDING,
      releaseDelayMs: holding ? HOLD_MS : 0,
    });
    store = {
      ...core,
      // A held "cannot answer" that nobody is reading is reported as PENDING:
      // the first render of a screen mounting now must not see it and open a
      // whole-node live read for the one commit before retain() below asks
      // afresh (CodeRabbit, #1055).
      getSnapshot() {
        const snap = core.getSnapshot();
        return snap.verdict === "fallback" && core._state().consumers === 0 ? PENDING : snap;
      },
      retain() {
        // A HELD "cannot answer" is not an answer worth keeping. With nobody
        // reading, the store may be sitting on a FALLBACK from minutes ago;
        // the screen mounting now is owed a fresh ask (it gets PENDING, then
        // the truth), exactly as it was before answers were shared. A held
        // ANSWER is the whole point and is handed over as it stands.
        const idle = core._state().consumers === 0;
        const held = core.getSnapshot().verdict;
        if (idle && held === "fallback") core.destroy();
        core.retain();
        // A held ANSWER is handed over at once — and checked behind it: a leg
        // the census has refused since it was read fires no signal until the
        // next serving refresh, and a refused copy must not be shown that
        // long. The check is the small health read, never the node.
        if (idle && held === "mirror") {
          mirrorVerdict(path).then((v) => { if (v === "no") { const again = reaskers.get(path); if (again) again(); } }).catch(() => {});
        }
      },
    };
    stores.set(path, store);
  }
  return store;
}

/** Close every store and drop every copy, synchronously. Sign-out calls this. */
export function destroyAllMirroredPathStores() {
  for (const store of stores.values()) {
    try { store.destroy(); } catch { /* a teardown must never throw into auth */ }
  }
  stores.clear();
}

export function _setHoldingForTests(on) { holding = !!on; }
export function _mirroredPathStoreStatsForTests() {
  const out = {};
  for (const [path, store] of stores) out[path] = store._state();
  return out;
}

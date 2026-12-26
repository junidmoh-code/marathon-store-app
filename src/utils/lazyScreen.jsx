// ─── A SCREEN THAT IS FETCHED WHEN IT IS FIRST NEEDED ────────────────────────
//
// The app shipped as one 3.9 MB file (1.16 MB over the air): every phone
// downloaded the Black Friday screen, AI Studio, Card Recon and the rest before
// it could show the Home screen, and again after every deploy. A screen wrapped
// in lazyScreen() is its own file, fetched the first time it is opened.
//
// Three things a plain React.lazy would get wrong HERE:
//
//   1. A WEAK SIGNAL. One failed fetch must not be the end: the load is tried
//      three times, and after that the screen's own space shows a plain
//      message with a Try again button. Never a blank page, never a crash of
//      the screen around it.
//
//   2. A DEPLOY WHILE THE APP IS OPEN. This app does not reload itself while
//      a shop is trading, so a phone can run yesterday's build for hours — and
//      yesterday's files are gone from hosting after a deploy. So the screens a
//      person works with every day are fetched straight after the first screen
//      is drawn (dailyPass), and the others they may open in quiet moments
//      (backgroundPass). After that, opening any of them needs no network.
//
//   3. NO NEW WAITING THAT STAFF CAN SEE. The fallback is the light frame every
//      opening screen shows (ScreenFrame) — and once a screen's file is here it
//      is drawn straight away, without even that.
import { Component, Suspense, lazy, useLayoutEffect, useState } from "react";
import ScreenFrame from "../components/sky/ScreenFrame.jsx";
import { whenScreenReady } from "../offline/screenReady.js";

const loaders = [];            // every lazy screen's loader, in the order they were made
const byName = new Map();      // name → loader, for the background pass
const RETRY_WAITS_MS = [1000, 3000];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A loader that tries again on failure, and never caches a failure. */
export function retryingLoader(loader, waits = RETRY_WAITS_MS, sleep = wait) {
  let ok = null;
  return () => {
    if (ok) return ok;
    const attempt = (async () => {
      let last;
      for (let i = 0; i <= waits.length; i += 1) {
        try {
          const m = await loader();
          // A missing file does not always arrive as an error: Vite hands back nothing at all when a listener has taken
          // its "vite:preloadError" event (update/chunkSelfHeal.js does), whatever the browser. No module = not fetched.
          if (!m) throw new Error("Failed to fetch dynamically imported module (nothing came back)");
          return m;
        } catch (err) { last = err; if (i < waits.length) await sleep(waits[i]); }
      }
      throw last;
    })();
    ok = attempt;
    attempt.catch(() => { if (ok === attempt) ok = null; });   // the next call starts afresh
    return attempt;
  };
}

// What each browser says when the FILE could not be fetched (Chrome, Firefox,
// Safari, and Vite's own preload helper), or the phone is simply offline. After a
// release, hosting answers an old file's name with the app's HTML page: that is
// the MIME type wording ("'text/html' is not a valid JavaScript MIME type").
const FETCH_FAILED = /dynamically imported module|Importing a module script failed|Failed to load module script|JavaScript MIME type|MIME type of|Unable to preload|Failed to fetch|Load failed|NetworkError/i;
export function isFetchFailure(err, nav = typeof navigator !== "undefined" ? navigator : null) {
  if (nav && nav.onLine === false) return true;
  return FETCH_FAILED.test(String((err && err.message) || err || ""));
}

const box = { padding: "28px 18px", textAlign: "center", color: "rgba(233,238,255,.6)", fontFamily: "'Inter', -apple-system, sans-serif", fontSize: 14 };

class LoadBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false, crash: null }; }
  // ONLY a screen that could not be FETCHED is handled here. A screen that
  // loaded and then threw is a bug, and goes on up to the app's own error
  // boundary exactly as it did before it was lazy (Sonnet review, #1055).
  static getDerivedStateFromError(err) { return err && err.lazyLoadFailure ? { failed: true } : { crash: err || new Error("screen crashed") }; }
  componentDidCatch(err) { if (err && err.lazyLoadFailure) console.warn(`screen "${this.props.name}" could not be loaded:`, err.cause || err); }
  render() {
    if (this.state.crash) throw this.state.crash;
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" data-lazy-screen-failed={this.props.name} style={box}>
        <div style={{ color: "#fff", fontWeight: 700, marginBottom: 6 }}>This screen could not be loaded.</div>
        <div style={{ marginBottom: 14 }}>The connection dropped, or the app was updated while it was open.</div>
        <button onClick={() => { this.setState({ failed: false }); this.props.onRetry(); }}
          style={{ background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 10, padding: "10px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer", marginRight: 8 }}>Try again</button>
        <button onClick={() => { try { window.location.reload(); } catch { /* no window */ } }}
          style={{ background: "rgba(255,255,255,.1)", color: "#fff", border: "none", borderRadius: 10, padding: "10px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Reload the app</button>
      </div>
    );
  }
}

/**
 * lazyScreen(() => import("./components/X"), "X") → a component used exactly
 * like the one it loads (same props).
 */
export function lazyScreen(loader, name = "screen", { fallback } = {}) {
  let ready = null;              // the screen itself, once its file is here
  const file = retryingLoader(loader);
  const load = () => file().then((m) => { ready = m.default; here.add(load); return m; });
  loaders.push(load);
  byName.set(name, load);
  // Marks a failed FETCH, so the boundary can tell it from a crash inside the screen.
  const loadMarked = () => firstInLine(load()).catch((cause) => {
    // A module that was fetched and then threw while starting up is a bug in
    // the screen, not a weak line: it goes up unchanged.
    if (!isFetchFailure(cause)) throw cause;
    const err = new Error(`screen "${name}" could not be loaded`);
    err.lazyLoadFailure = true; err.cause = cause;
    throw err;
  });
  function LazyScreen(props) {
    // A failed React.lazy stays failed for ever; "Try again" makes a new one.
    // Already here: drawn in this very render. Even a resolved React.lazy shows its fallback for a moment first.
    const [Inner, setInner] = useState(() => ready || lazy(loadMarked));
    useLayoutEffect(() => { openedAt = nowMs(); }, []);
    return (
      <LoadBoundary name={name} onRetry={() => setInner(() => lazy(loadMarked))}>
        <Suspense fallback={fallback === undefined ? <div data-lazy-screen-loading={name}><ScreenFrame name={name} /></div> : fallback}>
          <Inner {...props} />
        </Suspense>
      </LoadBoundary>
    );
  }
  LazyScreen.displayName = `Lazy(${name})`;
  LazyScreen.preload = load;
  return LazyScreen;
}

/**
 * Fetch every lazy screen in the background, one at a time, so none of them
 * needs the network when it is opened. A failure is left for next time (the
 * line coming back, or the screen being opened).
 */
export async function preloadLazyScreens() {
  for (const load of [...loaders]) {
    try { await load(); } catch { /* weak signal — retried on "online", or when the screen is opened */ }
  }
}

/**
 * A library only one action needs (the barcode reader). The file of a screen that scans names it, so it is fetched for
 * whoever has such a screen, at the end of the daily pass: every phone had it from the start before.
 */
const libraries = [];
export function alsoPreload(load) { loaders.push(load); libraries.push(load); if (scheduled) dailyPass(); }

/** Is this a line the background fetch should stay off? (Data Saver, or 2G.) */
export function lineTooWeakToPreload(nav = typeof navigator !== "undefined" ? navigator : null) {
  const c = nav && nav.connection;
  if (!c) return false;
  return c.saveData === true || c.effectiveType === "slow-2g" || c.effectiveType === "2g";
}

// ── THE BACKGROUND PASS (S161 round three) ───────────────────────────────────
// It used to start 8 seconds after the app did, idle or not, and fetch every screen in one go, including the ones
// this person may never open. Now: only after the first screen has its products; only the screens App says this
// person may open, likeliest first (setPreloadScreens); one at a time, each waiting for a quiet moment (no touch, key
// or scroll for QUIET_MS, the app in front); and never on a data-saver or 2G line. It gives up at the first screen that
// will not come — the line is bad, and "online" or opening the screen tries again.
export const QUIET_MS = 2500;
let wanted = null;             // names, in order; null until App has said who this is
let lastTouch = 0;
const nowMs = () => Date.now();
const inFront = () => typeof document === "undefined" || document.visibilityState !== "hidden";

/** Resolves at the next quiet moment. Safari on iPhone has no requestIdleCallback, so quiet is measured here. */
export function whenQuiet({ sleep = wait, now = nowMs, front = inFront, touched = () => lastTouch } = {}) {
  return (async () => {
    for (;;) {
      const left = QUIET_MS - (now() - touched());
      if (left > 0 || !front()) { await sleep(Math.max(left, 250)); continue; }
      // A timer that comes back late means the phone is busy drawing: wait for one that is on time.
      const at = now(); await sleep(50);
      if (now() - at < 100 && now() - touched() >= QUIET_MS) return;
    }
  })();
}

let passRunning = false;
let passAgain = false;
export async function backgroundPass({ quiet = whenQuiet } = {}) {
  if (!wanted || lineTooWeakToPreload()) return;
  if (passRunning) { passAgain = true; return; }
  passRunning = true;
  try {
    await dailyRunning;          // the daily screens first
    const patience = { ms: PATIENCE_MS };
    do {
      passAgain = false;
      const names = wanted || [];
      for (const name of names) {
        const load = byName.get(name);
        if (!load || here.has(load)) continue;
        await quiet();
        const had = patience.ms; await lineFree(patience);
        if (patience.ms < had) await quiet();   // the line took a while: the moment must still be quiet
        if (names !== wanted) { passAgain = !!wanted; break; }   // someone else is signed in now
        if (lineTooWeakToPreload()) return;
        await load();
      }
    } while (passAgain);
  } catch { /* left for next time */ } finally { passRunning = false; }
}

// ── THE DAILY SCREENS ────────────────────────────────────────────────────────
// No shop phone may be without the screens it works with every day: they used to be part of the first download. So these
// do not wait for a quiet moment, and come on 2G and Data Saver too (it is less than the first download used to be).
// Two at a time, starting right after the first screen is drawn. What does not come is tried again when the
// line comes back and at the next tap. A screen someone opens goes first: nothing new starts until its file is here.
export const DAILY_AT_ONCE = 2;
const here = new Set();        // loaders whose file has arrived
const opening = new Set();     // files someone is looking at the frame for
let daily = null, dailyRunning = null, dailyAgain = false, dailyOwed = false;

function firstInLine(p) {
  opening.add(p);
  const gone = () => { opening.delete(p); openedAt = nowMs(); };   // it is drawn now, and then asks for its photos
  p.then(gone, gone);
  return p;
}

// The line belongs to what is on view. On a slow line a file and a photo share it: 180 KB of files behind New Arrivals or
// Source put their photos up to a second later. So no file is STARTED while a photo on screen is still coming, nor right
// after a screen opens, when it has not asked for its photos yet. Never for good: PATIENCE_MS in all, then they come anyway.
// (Not after every tap: a panel of Home has no photos, and the files behind its cards should be on their way.)
export const OPENED_MS = 700, PATIENCE_MS = 20000;
const LOOK_MS = 100;
let openedAt = -Infinity;

/** Is a photo inside the window still on its way? Looks only when asked, and only at photos that have not arrived. */
export function photoComing(doc = typeof document !== "undefined" ? document : null, win = typeof window !== "undefined" ? window : null) {
  for (const img of doc?.images || []) {
    if (img.complete) continue;
    const r = img.getBoundingClientRect();
    if (r.width && r.height && r.bottom > 0 && r.top < win.innerHeight && r.right > 0 && r.left < win.innerWidth) return true;
  }
  return false;
}
/** Waits for the open screen; `left` = { ms } is the patience one pass has in all, its workers together. */
function lineFree(left) {
  left.wait ||= (async () => {
    while (left.ms > 0 && inFront() && (nowMs() - openedAt < OPENED_MS || photoComing())) { await wait(LOOK_MS); left.ms -= LOOK_MS; }
  })().finally(() => { left.wait = null; });
  return left.wait;
}

/** A big screen whose card just came on view: its file now, beside the daily ones, holding none of them up. Not on a weak line. */
export function fetchSoon(name) {
  const load = byName.get(name);
  if (!load || here.has(load) || lineTooWeakToPreload()) return;
  load().catch(() => { /* fetched when it is opened */ });
}

/** Two frames on: what was just rendered is on the glass. (A hidden page has no frames: then half a second.) */
const afterDraw = () => Promise.race([wait(500), new Promise((r) => { if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(r)); })]);

export function dailyPass({ drawn = afterDraw } = {}) {
  if (!daily) return Promise.resolve();
  if (dailyRunning) { dailyAgain = true; return dailyRunning; }
  dailyRunning = (async () => {
    await drawn();
    const patience = { ms: PATIENCE_MS };
    do {
      dailyAgain = false; dailyOwed = false;
      const names = daily, tried = new Set();
      const next = () => [...(names || []).map((n) => byName.get(n)), ...libraries].find((l) => l && !here.has(l) && !tried.has(l));
      const worker = async () => {
        for (;;) {
          do { await Promise.allSettled([...opening]); await lineFree(patience); } while (opening.size);
          if (names !== daily) { dailyAgain = true; return; }   // someone else is signed in now
          const load = next();
          if (!load) return;
          tried.add(load);
          try { await load(); here.add(load); } catch { dailyOwed = true; }
        }
      };
      await Promise.all(Array.from({ length: DAILY_AT_ONCE }, worker));
    } while (dailyAgain && daily);
  })().finally(() => { dailyRunning = null; });
  return dailyRunning;
}

/**
 * App says which lazy screens this person may open, likeliest first, and which of them are daily work.
 * null = nobody signed in: fetch nothing.
 */
export function setPreloadScreens(names, dailyNames = null) {
  const list = (l) => (l && l.length ? [...l] : null), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const next = list(names), nextDaily = list(dailyNames);
  if (!same(nextDaily, daily)) { daily = nextDaily; if (scheduled) dailyPass(); }
  if (same(next, wanted)) return;
  wanted = next;
  if (scheduled && started) backgroundPass();
}

let scheduled = false;
let started = false;
/** Called once at app start. */
export function schedulePreloadLazyScreens({ ready = whenScreenReady } = {}) {
  if (scheduled || typeof window === "undefined") return;
  scheduled = true;
  lastTouch = nowMs();
  try {
    const touch = () => { lastTouch = nowMs(); };
    window.addEventListener("pointerdown", () => { if (dailyOwed && !dailyRunning) dailyPass(); }, { capture: true, passive: true });
    for (const e of ["pointerdown", "touchmove", "scroll", "keydown", "wheel"]) window.addEventListener(e, touch, { capture: true, passive: true });
    window.addEventListener("online", () => { dailyPass(); if (started) backgroundPass(); });
  } catch { /* no window events */ }
  dailyPass();
  ready().then(() => { started = true; lastTouch = nowMs(); backgroundPass(); });
}
export function _lazyScreenCountForTests() { return loaders.length; }

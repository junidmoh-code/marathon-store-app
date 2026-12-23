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
//      yesterday's files are gone from hosting after a deploy. So every lazy
//      screen is ALSO fetched in the background shortly after the app starts
//      (preloadLazyScreens), once the first screen is up and the line is
//      quiet. After that, opening any of them needs no network at all.
//
//   3. NO NEW WAITING THAT STAFF CAN SEE. The fallback is the screen's own
//      area, with a small "Loading…" — and with the preload it is normally
//      never seen.
import { Component, Suspense, lazy, useState } from "react";
import { T, sg } from "../theme/tokens";
import { Spinner } from "../theme/ui";

const loaders = [];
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
        try { return await loader(); } catch (err) { last = err; if (i < waits.length) await sleep(waits[i]); }
      }
      throw last;
    })();
    ok = attempt;
    attempt.catch(() => { if (ok === attempt) ok = null; });   // the next call starts afresh
    return attempt;
  };
}

// What each browser says when the FILE could not be fetched (Chrome, Firefox,
// Safari, and Vite's own preload helper), or the phone is simply offline.
const FETCH_FAILED = /dynamically imported module|Importing a module script failed|Unable to preload|Failed to fetch|Load failed|NetworkError/i;
export function isFetchFailure(err, nav = typeof navigator !== "undefined" ? navigator : null) {
  if (nav && nav.onLine === false) return true;
  return FETCH_FAILED.test(String((err && err.message) || err || ""));
}

const box = { padding: "28px 18px", textAlign: "center", color: T.label2, fontFamily: "'Inter', -apple-system, sans-serif", fontSize: 14 };
const failedCard = { ...sg.card, maxWidth: 420, margin: "16px auto", width: "calc(100% - 32px)", boxSizing: "border-box" };
const failedButton = { minHeight: 44, borderRadius: 12, padding: "0 18px", fontSize: 14, fontFamily: "inherit", cursor: "pointer" };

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
      <div role="alert" data-lazy-screen-failed={this.props.name} style={{ ...box, ...failedCard }}>
        <div style={{ color: T.label, fontWeight: 800, fontSize: 17, marginBottom: 6 }}>This screen could not be loaded.</div>
        <div style={{ color: T.label3, marginBottom: 16 }}>The connection dropped, or the app was updated while it was open.</div>
        <button onClick={() => { this.setState({ failed: false }); this.props.onRetry(); }}
          style={{ ...sg.primary, ...failedButton, marginRight: 8, marginBottom: 8 }}>Try again</button>
        <button onClick={() => { try { window.location.reload(); } catch { /* no window */ } }}
          style={{ ...sg.quiet, ...failedButton }}>Reload the app</button>
      </div>
    );
  }
}

/**
 * lazyScreen(() => import("./components/X"), "X") → a component used exactly
 * like the one it loads (same props).
 */
export function lazyScreen(loader, name = "screen") {
  const load = retryingLoader(loader);
  loaders.push(load);
  // Marks a failed FETCH, so the boundary can tell it from a crash inside the screen.
  const loadMarked = () => load().catch((cause) => {
    // A module that was fetched and then threw while starting up is a bug in
    // the screen, not a weak line: it goes up unchanged.
    if (!isFetchFailure(cause)) throw cause;
    const err = new Error(`screen "${name}" could not be loaded`);
    err.lazyLoadFailure = true; err.cause = cause;
    throw err;
  });
  function LazyScreen(props) {
    // A failed React.lazy stays failed for ever; "Try again" makes a new one.
    const [Inner, setInner] = useState(() => lazy(loadMarked));
    return (
      <LoadBoundary name={name} onRetry={() => setInner(() => lazy(loadMarked))}>
        <Suspense fallback={<div data-lazy-screen-loading={name} style={box}><Spinner style={{ color: T.accentText, verticalAlign: "-3px", marginRight: 8 }} />Loading…</div>}>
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

/** Is this a line the background fetch should stay off? (Data Saver, or 2G.) */
export function lineTooWeakToPreload(nav = typeof navigator !== "undefined" ? navigator : null) {
  const c = nav && nav.connection;
  if (!c) return false;
  return c.saveData === true || c.effectiveType === "slow-2g" || c.effectiveType === "2g";
}

// The app-start pass: stays off a weak or metered line, where it would compete
// with the data the open screen needs, and gives up at the first screen that
// will not come — the line is bad, and "online" or opening the screen tries again.
let passRunning = false;
async function backgroundPass() {
  if (passRunning || lineTooWeakToPreload()) return;
  passRunning = true;
  try { for (const load of [...loaders]) await load(); } catch { /* left for next time */ } finally { passRunning = false; }
}

let scheduled = false;
/** Called once at app start: preload after the first screen is up and the line has been quiet. */
export function schedulePreloadLazyScreens({ delayMs = 8000 } = {}) {
  if (scheduled || typeof window === "undefined") return;
  scheduled = true;
  const go = () => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1));
    idle(() => { backgroundPass(); });
  };
  setTimeout(go, delayMs);
  try { window.addEventListener("online", () => { backgroundPass(); }); } catch { /* no window events */ }
}
export function _lazyScreenCountForTests() { return loaders.length; }

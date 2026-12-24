// Auto-update detection for long-lived till tabs. The build stamps a version
// into the bundle (__BUILD_VERSION__, vite define) AND emits /version.json with
// the same value; this module polls version.json (no-store) and, when the
// deployed version differs from the running one, surfaces the "Update ready"
// pill via subscribers.
//
// ── WHEN A NEW BUILD IS TAKEN (Junid, 27 Nov 2026) ──────────────────────────
// Never under somebody. (Since 5 Dec 2026 also at a SAFE MOMENT during the
// day — see the section below; the rest of this list still holds.) Only:
//   - on the next cold start (index.html is served no-cache, so any fresh
//     load is the new build),
//   - on a tap of the pill (applyUpdate),
//   - in the 03:00–05:00 SAST quiet window with the store shut, after IDLE_MS
//     untouched and with nothing busy,
//   - or, once the waiting build has been out for a day, on the next return
//     to the app after 30+ minutes away (shouldReloadOnReturn) — so a phone
//     frozen every night cannot sit on an old bundle for ever.
// The old rules reloaded a tab when it went hidden and a mirrored device 30 s
// after any deploy; with several deploys a day that was a cold start — and a
// fresh download of every non-mirrored read — each time staff came back to the
// app. See docs/resume-reload-investigation.md.
//
// ── 5 DEC 2026 (Junid, S25-FASTSAVE): EVERY PHONE TAKES THE NEW BUILD BY ITSELF ─
// "The Update ready banner must not depend on a tap." A phone now also reloads
// itself, any time of day, at a SAFE MOMENT (shouldReloadAtSafeMoment):
//   - nothing registered busy (a cart, a count, a transfer basket, the Add
//     Product form with anything in it, its print/distribute step, a photo on
//     the wire or a saved product not yet on the phone's disk, unsent mirror
//     writes), AND
//   - nothing typed on screen that has not been saved (hasUnsavedInput: a
//     field the person typed into that is still showing and not empty), AND
//   - either untouched for SAFE_IDLE_MS while open, or away (hidden) for
//     SAFE_HIDDEN_MS — so the reload happens while nobody is looking.
// One automatic attempt per build per tab (the latch below), so a lagging CDN
// cannot loop it. Photos still queued are on the phone's disk and resume after.
//
// No service worker on purpose: the store-app's SW caused the iOS zero-data
// incident and is actively unregistered in main.jsx — polling a tiny JSON is
// the whole mechanism.

const POLL_MS = 5 * 60 * 1000;
const IDLE_MS = 3 * 60 * 1000;
const RELOAD_LATCH_KEY = "marathon.update.reloadedFor";

// ── "FORCED" MODE, FOR A DEVICE SERVING FROM ITS LOCAL COPY ──────────────────
// A parked stale bundle once cost about $400/month, and a mirrored device has
// no whole-node subscriptions to make a wrong bundle obvious. Forced mode used
// to reload such a device 30 s after a deploy; it now only means the quiet-
// window reload keeps trying (up to FORCED_MAX_ATTEMPTS) instead of one
// attempt per version, so a device busy at 03:10 still takes it at 03:15.
// ── A FORCED RELOAD MUST NOT BE ABLE TO LOOP ────────────────────────────────
// The once-per-version latch that forced mode drops exists because a lagging
// CDN serves a new version.json beside an old bundle, and a device that
// reloads into the same old bundle reloads again, and again. Forced mode needs
// to keep retrying past a busy moment, so it cannot use that latch — but it
// must still have a floor. Five attempts, one per 5-minute poll, is long enough to
// outlast any busy spell and short enough that a CDN that is lying costs five
// reloads rather than a day of them, after which the banner remains as the
// manual path. (Fable-vs-spec review, PR #618.)
export const FORCED_MAX_ATTEMPTS = 5;
const FORCED_ATTEMPTS_KEY = "marathon.update.forcedAttempts";
let forcedMode = false;

// ── THE TV BOARD IS NOT RELOADED WHILE THE STORE IS OPEN ────────────────────
// The in-store queue board is idle for ever, so the idle rule above reloaded
// it within one poll of every deploy — and a reload re-locks the browser's
// audio, which is what silenced the pickup voice during the day. On a TV
// screen (the #tv kiosk hash, or the board mounted in-app for the DISPLAY
// role) the ONLY reload is one attempt per version inside the 03:00–05:00
// SAST quiet window, store shut, so a TV that was never put on the deploy/tv
// launcher still cannot sit on an old bundle for ever. A launcher TV gets the
// new bundle at its 04:30 Chrome restart anyway, with audio allowed by flag.
// The banner is never drawn on a TV.
export function isTvRoute(loc = typeof window === "undefined" ? null : window.location) {
  return !!loc && loc.hash === "#tv";
}

let tvBoardMounts = 0;
/** TvWithAutoCollect registers itself, so the in-app DISPLAY mount counts too. */
export function setTvBoardMounted(on) {
  tvBoardMounts = Math.max(0, tvBoardMounts + (on ? 1 : -1));
}
export function isTvScreen() {
  return isTvRoute() || tvBoardMounts > 0;
}

const SAST_OFFSET_MS = 2 * 60 * 60 * 1000; // South Africa: UTC+2, no DST
export const TV_QUIET_FROM_HOUR = 3;
export const TV_QUIET_TO_HOUR = 5;
export function inTvQuietWindow(nowMs) {
  const h = new Date(nowMs + SAST_OFFSET_MS).getUTCHours();
  return h >= TV_QUIET_FROM_HOUR && h < TV_QUIET_TO_HOUR;
}

// The one place a reload happens, so a test can prove the TV never reaches it.
export const reloadIo = { reload: () => window.location.reload() };

/** Turned on by the mirror's bootstrap once this device is serving locally. */
export function setForcedUpdateMode(on) {
  forcedMode = !!on;
}
export function isForcedUpdateMode() {
  return forcedMode;
}

/* global __BUILD_VERSION__ -- compile-time constant injected by vite define */
export const CURRENT_VERSION =
  typeof __BUILD_VERSION__ !== "undefined" ? __BUILD_VERSION__ : "dev";

// ── Busy registry ─────────────────────────────────────────────────────────────
// Screens that must never be reloaded under someone register themselves here
// (e.g. the cart while it has lines). Keys are arbitrary strings.
const busyKeys = new Set();
export function setUpdateBusy(key, busy) {
  if (busy) busyKeys.add(key);
  else busyKeys.delete(key);
}
export function isUpdateBusy() {
  return busyKeys.size > 0;
}

// ── A screen that shows its OWN "Update ready" banner ────────────────────────
// The Black Friday card (Junid, 21 Nov 2026) is never reloaded under him: it
// registers busy for as long as it is open (so no silent reload, not even when
// the tab goes hidden), and draws its own banner where it does not cover its
// selection bar. While such a screen is open the global pill stays hidden.
const bannerHosts = new Set();
const hostSubs = new Set();
export function setUpdateBannerHost(key, on) {
  const before = bannerHosts.size > 0;
  if (on) bannerHosts.add(key); else bannerHosts.delete(key);
  if (before !== bannerHosts.size > 0) for (const fn of hostSubs) { try { fn(bannerHosts.size > 0); } catch { /* never breaks the checker */ } }
}
export function isUpdateBannerHosted() {
  return bannerHosts.size > 0;
}
export function onUpdateBannerHosted(fn) {
  hostSubs.add(fn);
  return () => hostSubs.delete(fn);
}

// ── Pure decision helpers (unit-tested) ──────────────────────────────────────
export function isNewVersion(currentVersion, fetchedVersion) {
  return (
    typeof fetchedVersion === "string" &&
    fetchedVersion.length > 0 &&
    currentVersion !== "dev" &&
    fetchedVersion !== currentVersion
  );
}

export function shouldAutoReload({
  updateAvailable, busy, msSinceActivity, alreadyAttempted,
  forced = false, attempts = 0, tvRoute = false, tvQuiet = false,
}) {
  if (!updateAvailable) return false;
  // BUSY IS ABSOLUTE, in every mode. It is the cart, the count in progress,
  // and — on a mirrored device — unsent writes. Nothing reloads over those.
  if (busy) return false;
  // ── THIS RULE IS THE NIGHT WINDOW ONLY ───────────────────────────────────
  // Daytime reloads are shouldReloadAtSafeMoment's (5 Dec 2026), which adds
  // the unsaved-typing check this one never had. History of this rule:
  // (Junid, 27 Nov 2026: leave the app, come back, and Source was loading
  // again from nothing.) The old rules reloaded a tab the moment it went
  // HIDDEN, and a mirrored device 30 seconds after any deploy whether or not
  // somebody was using it — so a person who switched to WhatsApp came back to
  // a cold start, and paid for it again in database reads. A new build is now
  // taken on the next cold start, on a tap of the "Update ready" pill, or —
  // so no device can sit on an old bundle for ever — in the 03:00–05:00 SAST
  // quiet window, store shut, and only after IDLE_MS untouched.
  if (!tvQuiet) return false;
  // A TV: one attempt per version, the quiet window only — see isTvScreen.
  if (tvRoute) return !alreadyAttempted;
  if (!(msSinceActivity >= IDLE_MS)) return false;
  // A mirrored device keeps trying through the window (a busy spell must not
  // cost it the night), with the FORCED_MAX_ATTEMPTS floor against a lying CDN.
  if (forced) return attempts < FORCED_MAX_ATTEMPTS;
  return !alreadyAttempted;
}

// ── THE BACKSTOP: A BUILD OUT FOR A DAY IS TAKEN ON A LONG RETURN ───────────
// (Sonnet architect review, #1019.) A phone is frozen at 03:00, so the quiet
// window alone could leave it on an old bundle for as long as the OS keeps the
// page — the $400/month failure. So once the waiting build has been deployed
// for STALE_BUILD_MS, the next RETURN to the app after at least LONG_AWAY_MS
// hidden takes it, at the moment of return, before anybody has started
// anything (nothing busy; the mirror and saved copies paint the reloaded page
// at once). A quick trip to another app never reloads.
export const STALE_BUILD_MS = 24 * 60 * 60 * 1000;
export const LONG_AWAY_MS = 30 * 60 * 1000;

export function shouldReloadOnReturn({
  updateAvailable, busy, tvRoute = false, buildAgeMs, hiddenMs,
  forced = false, attempts = 0, alreadyAttempted = false,
}) {
  if (!updateAvailable || busy || tvRoute) return false;
  if (!(buildAgeMs >= STALE_BUILD_MS) || !(hiddenMs >= LONG_AWAY_MS)) return false;
  return forced ? attempts < FORCED_MAX_ATTEMPTS : !alreadyAttempted;
}

// ── THE SAFE MOMENT (S25-FASTSAVE, 5 Dec 2026) ───────────────────────────────
export const SAFE_IDLE_MS = 90 * 1000;
export const SAFE_HIDDEN_MS = 60 * 1000;
export const SAFE_TICK_MS = 30 * 1000;

export function shouldReloadAtSafeMoment({
  updateAvailable, busy, dirty, tvRoute = false, visible, msSinceActivity, hiddenMs,
  alreadyAttempted = false, forced = false, attempts = 0,
}) {
  if (!updateAvailable || busy || dirty || tvRoute) return false;
  const quiet = visible ? msSinceActivity >= SAFE_IDLE_MS : hiddenMs >= SAFE_HIDDEN_MS;
  if (!quiet) return false;
  return forced ? attempts < FORCED_MAX_ATTEMPTS : !alreadyAttempted;
}

// ── UNSAVED TYPING ON SCREEN ─────────────────────────────────────────────────
// Every field a person types into is remembered (weakly: only while it is on
// screen). It counts as unsaved while it is still showing and not empty — a
// form that saved clears its fields, and a closed screen removes them, so both
// stop counting by themselves. Ticks, radios and sliders hold no typing.
const NOT_TYPING = new Set(["checkbox", "radio", "range", "button", "submit", "reset", "color", "hidden", "image"]);
const edited = new Set();
export function noteEdited(el) {
  if (!el || typeof el !== "object") return;
  if (el.isContentEditable) { edited.add(el); return; }
  const tag = String(el.tagName || "").toUpperCase();
  // A <select> always holds a value — a changed picker (a location, a filter)
  // is a choice on screen, not typing a reload would throw away.
  if (tag !== "INPUT" && tag !== "TEXTAREA") return;
  if (tag === "INPUT" && NOT_TYPING.has(String(el.type || "").toLowerCase())) return;
  edited.add(el);
}
export function hasUnsavedInput() {
  for (const el of edited) {
    if (!el.isConnected) { edited.delete(el); continue; }
    if (el.isContentEditable) { if (String(el.textContent || "").trim() !== "") return true; continue; }
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "INPUT" && String(el.type || "").toLowerCase() === "file") {
      if (el.files && el.files.length) return true;
      continue;
    }
    if (typeof el.value === "string" && el.value.trim() !== "") return true;
  }
  return false;
}
export function _resetEditedForTests() { edited.clear(); }

// ── Runtime ───────────────────────────────────────────────────────────────────
let updateAvailable = false;
let fetchedVersion = null;
let fetchedBuiltAt = null;   // ms the waiting build was built (version.json builtAt)
let hiddenAt = null;
let returnSeenAt = null;     // first tick that saw the page visible before its visibilitychange ran
const RETURN_GRACE_MS = 5 * 1000;
let lastActivity = Date.now();
const subscribers = new Set();

export function onUpdateAvailable(fn) {
  subscribers.add(fn);
  if (updateAvailable) fn(true);
  return () => subscribers.delete(fn);
}
export function isUpdateAvailable() {
  return updateAvailable;
}

function notify() {
  for (const fn of subscribers) {
    try { fn(updateAvailable); } catch { /* subscriber errors never break the checker */ }
  }
}

function alreadyAttempted() {
  try { return sessionStorage.getItem(RELOAD_LATCH_KEY) === fetchedVersion; } catch { return true; }
}

function forcedAttempts() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(FORCED_ATTEMPTS_KEY) || "null");
    return raw && raw.version === fetchedVersion ? Number(raw.n) || 0 : 0;
  } catch { return 0; }
}

export function applyUpdate() {
  if (isTvScreen() && !inTvQuietWindow(Date.now())) {
    console.warn("update: a new build is deployed; the TV board takes it at 03:00–05:00, never while the store is open.");
    return;
  }
  try { sessionStorage.setItem(RELOAD_LATCH_KEY, fetchedVersion ?? "unknown"); } catch { /* reload anyway */ }
  if (forcedMode) {
    try {
      sessionStorage.setItem(FORCED_ATTEMPTS_KEY,
        JSON.stringify({ version: fetchedVersion, n: forcedAttempts() + 1 }));
    } catch { /* reload anyway */ }
  }
  reloadIo.reload();
}

function maybeAutoReload() {
  if (
    shouldAutoReload({
      updateAvailable,
      busy: isUpdateBusy(),
      msSinceActivity: Date.now() - lastActivity,
      alreadyAttempted: alreadyAttempted(),
      forced: forcedMode,
      attempts: forcedAttempts(),
      tvRoute: isTvScreen(),
      tvQuiet: inTvQuietWindow(Date.now()),
    })
  ) {
    applyUpdate();
  }
  // No retry timer: check() runs every POLL_MS and asks again, which inside
  // the two-hour quiet window is plenty of attempts.
}

function maybeSafeReload() {
  if (typeof document === "undefined") return false;
  const visible = document.visibilityState === "visible";
  // Back in front, but the visibilitychange that marks the return has not run
  // yet (a resumed iOS timer can fire first): this is someone arriving.
  // If that event never comes (some Android WebViews), the return is taken
  // as having happened after RETURN_GRACE_MS, and the idle clock restarts from
  // it — the safe moment must not stop working silently (Sonnet, #1106).
  if (visible && hiddenAt !== null) {
    if (returnSeenAt === null) returnSeenAt = Date.now();
    else if (Date.now() - returnSeenAt >= RETURN_GRACE_MS) { hiddenAt = null; returnSeenAt = null; lastActivity = Date.now(); }
    return false;
  }
  returnSeenAt = null;
  if (!shouldReloadAtSafeMoment({
    updateAvailable,
    busy: isUpdateBusy(),
    dirty: hasUnsavedInput(),
    tvRoute: isTvScreen(),
    visible,
    msSinceActivity: Date.now() - lastActivity,
    hiddenMs: hiddenAt === null ? 0 : Date.now() - hiddenAt,
    alreadyAttempted: alreadyAttempted(),
    forced: forcedMode,
    attempts: forcedAttempts(),
  })) return false;
  applyUpdate();
  return true;
}

function reloadOnReturn(away) {
  if (!shouldReloadOnReturn({
    updateAvailable,
    busy: isUpdateBusy() || hasUnsavedInput(),
    tvRoute: isTvScreen(),
    buildAgeMs: fetchedBuiltAt === null ? 0 : Date.now() - fetchedBuiltAt,
    hiddenMs: away,
    forced: forcedMode,
    attempts: forcedAttempts(),
    alreadyAttempted: alreadyAttempted(),
  })) return false;
  applyUpdate();
  return true;
}

// Single-flight: check() is wired to five triggers (interval, focus, online,
// visibility, initial) and e.g. wake-from-sleep fires several at once — one
// outstanding fetch at a time, with a hard timeout so a stalled request on a
// flaky till network can't pile up over a days-long session.
// A caller that arrives while a check is running gets THAT check's promise,
// so "after the check" means after the fetch really answered (Sonnet, #1019).
let checkInFlight = null;
const FETCH_TIMEOUT_MS = 10_000;

function check() {
  if (!checkInFlight) checkInFlight = runCheck().finally(() => { checkInFlight = null; });
  return checkInFlight;
}

async function runCheck() {
  try {
    const res = await fetch(`/version.json?_=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return; // 404 in dev / transient CDN error — say nothing
    const data = await res.json();
    if (isNewVersion(CURRENT_VERSION, data?.version)) {
      fetchedVersion = data.version;
      const built = Date.parse(data?.builtAt ?? "");
      fetchedBuiltAt = Number.isFinite(built) ? built : null;
      if (!updateAvailable) {
        updateAvailable = true;
        notify();
      }
      maybeAutoReload();
      maybeSafeReload();
    }
  } catch {
    // Offline / timeout / fetch failure — the next tick retries silently.
  }
}

let started = false;
export function startUpdateChecker() {
  if (started || typeof window === "undefined") return;
  started = true;

  const bumpActivity = () => { lastActivity = Date.now(); };
  window.addEventListener("pointerdown", bumpActivity, { passive: true, capture: true });
  window.addEventListener("keydown", bumpActivity, { passive: true, capture: true });
  // Scrolling is someone using the app too (CodeRabbit, #1019).
  window.addEventListener("wheel", bumpActivity, { passive: true, capture: true });
  window.addEventListener("touchstart", bumpActivity, { passive: true, capture: true });

  // Typing is remembered so a reload never throws it away (hasUnsavedInput).
  document.addEventListener("input", (e) => noteEdited(e.target), { passive: true, capture: true });
  document.addEventListener("change", (e) => noteEdited(e.target), { passive: true, capture: true });

  window.setInterval(check, POLL_MS);
  // The safe-moment rule needs no fetch: it only asks whether NOW is quiet.
  window.setInterval(() => { if (updateAvailable) maybeSafeReload(); }, SAFE_TICK_MS);
  window.addEventListener("focus", check);
  window.addEventListener("online", check);
  // Coming back looks for a new build (and shows the pill) — it never
  // reloads. Going hidden does nothing at all: a hidden tab is a person who
  // will be back in a moment, and reloading it is what made them wait.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { if (hiddenAt === null) hiddenAt = Date.now(); return; }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    // Coming back is activity: someone just unlocked the phone or switched
    // back, and is reading. The idle clock starts again (Sonnet review, #1106).
    lastActivity = Date.now();
    if (reloadOnReturn(away)) return;
    // The build may only be discovered by this check (a phone asleep since the
    // deploy): ask again once it has answered (CodeRabbit, #1019) — but only
    // if the person has not started anything since coming back and the page
    // is still in front of them (Sonnet, #1019).
    const back = Date.now();
    check().then(() => {
      if (document.visibilityState !== "visible" || lastActivity > back) return;
      reloadOnReturn(away);
    });
  });
  check();
}

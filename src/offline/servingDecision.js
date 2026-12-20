// ─── OFFLINE MIRROR — WHICH LEGS MAY SKIP THEIR LIVE SUBSCRIPTION ────────────
//
// Every screen reading a mirrored node decides, on its first render, between
// the local copy and a whole-node live onValue (serving.js has the hint it
// reads). This is where that hint is COMPUTED, after every pass, and it is the
// whole of the rule:
//
//   a leg is served locally ONLY while ALL of these hold —
//     1. the fleet switch is on                      (the caller checks)
//     2. the leg's copy is complete and vouched for  (legVerdict "yes")
//     3. the change feed is current                  (feedIsStale false)
//
//   and the moment any of them stops holding, the leg leaves the hint and
//   every screen reading it reopens its live subscription on its next render.
//
// Pure: no IndexedDB, no firebase, no clock of its own. bootstrap.js feeds it
// facts and writes the answer; the tests feed it the same facts.
//
// ── TWO THINGS THAT ARE NOT "THE COPY IS BAD" ───────────────────────────────
//
// UNKNOWN. A check that could not be asked — the browser closed the IndexedDB
// connection of a frozen page, a transaction aborted — is not a verdict on the
// rows. Measured 22 Sep 2026: a phone waking from a pocket dropped EVERY leg
// from the hint for the 20–26 s until the next pass, and every mounted screen
// re-downloaded its whole node (~15 MB) for nothing. A leg that WAS being
// served keeps being served for UNKNOWN_GRACE_MS while it is asked again. Past
// that it is dropped, so a device whose database is genuinely gone reads live
// rather than sitting on a copy it cannot check. A leg that was NOT being
// served gets no grace: unknown never turns a live read into a local one.
//
// OFFLINE. "The feed is current" is asked only while the device is connected.
// With no connection the live read cannot answer either — opening it only
// queues a whole-node download that fires the instant the line returns, which
// is precisely the cost this exists to stop. Offline, the local copy is the
// only source there is, and it is served.

// How long the feed may go without a successful read, while CONNECTED, before
// the copy is treated as not current. A pass runs every minute and backs off
// to five after a failure, so this is three failed passes in a row on a live
// line — not one slow page.
export const FEED_STALE_MS = 15 * 60 * 1000;

// How long a leg that was being served keeps being served while its check
// cannot be asked.
export const UNKNOWN_GRACE_MS = 2 * 60 * 1000;

/**
 * Is the change feed too old to trust, right now?
 *
 * `feedOkAt` — the last pass whose feed step succeeded (null if none yet).
 * `startedAt` — when this session's mirror started: a device opened in the
 *   morning has not had a chance to read its feed yet, and "last night" is not
 *   evidence that it cannot.
 */
export function feedIsStale({ connected, feedOkAt, startedAt, now }) {
  if (!connected) return false;
  const since = Math.max(feedOkAt ?? 0, startedAt ?? 0);
  return now - since > FEED_STALE_MS;
}

/**
 * The legs to serve.
 *
 *   verdicts      { legName: "yes" | "no" | "unknown" }  (health.legVerdict)
 *   wasServing    (legName) => boolean — the hint as it stands
 *   unknownSince  Map legName → ms, carried between calls (mutated here)
 *   feedStale     boolean
 *   now           ms
 */
export function decideServing({ verdicts, wasServing, unknownSince, feedStale, now }) {
  const serving = [];
  for (const [leg, verdict] of Object.entries(verdicts)) {
    let serve = false;
    if (verdict === "yes") {
      unknownSince.delete(leg);
      serve = true;
    } else if (verdict === "unknown") {
      if (!unknownSince.has(leg)) unknownSince.set(leg, now);
      serve = wasServing(leg) && now - unknownSince.get(leg) < UNKNOWN_GRACE_MS;
    } else {
      unknownSince.delete(leg);
    }
    if (serve && !feedStale) serving.push(leg);
  }
  return serving;
}

// ─── A COPY THAT IS BEHIND DOES NOT ANSWER THE PRODUCT LIST (20 Dec 2026) ─────
// Junid's iPhone served all 21 legs from a copy whose change-feed cursor was 20
// days old (mirror_devices: behind=true, cursorAt 30 Nov, a pass every minute
// that never reached the end of the log). "Jordan 4 pink" was missing and a
// price read R500 for R750. Every feed page that lands counts as "the feed is
// answering", so the copy kept being served as current while it walked a very
// long backlog. The catalogue the assistant searches is the one leg a person
// reads whole and compares against the shelf, so while this device is behind
// for more than BEHIND_GRACE_MS the products leg is read live (what every
// device did before the mirror); the copy keeps catching up in the background
// and the leg is served again the moment it reaches the end of the log.
export const BEHIND_GRACE_MS = 2 * 60 * 1000;
// The legs staff work from, with the live read each falls to: orders by destShop,
// stock per location (about a dozen admin screens read the whole stock, 4-7 MB,
// only on a behind phone), refills S125's open-requests query, the display nodes
// are small. customers (17k rows) and the config /
// history legs are NOT here: their only live read is the whole node, and no
// shop decision rests on them being a few hours old.
export const LIVE_WHILE_BEHIND = ["products", "stock", "orders", "refills", "displaySlots", "displayRows", "displayRegister", "restockRequests"];
// Hysteresis: once a leg goes live it stays live at least this long, and it
// comes back only after two passes in a row reached the end of the log.
export const LIVE_HOLD_MS = 5 * 60 * 1000;
export const SETTLED_PASSES = 2;
// Remembered across opens, so a stuck device does not show its stale copy for
// the first two minutes of every session: set when the legs were dropped for
// being behind, cleared the moment a feed pass reaches the end of the log.
export const BEHIND_FLAG_KEY = "marathon-store.offlineMirror.productsBehind";

export function readBehindFlag() {
  try { return typeof localStorage !== "undefined" && localStorage.getItem(BEHIND_FLAG_KEY) === "1"; } catch { return false; }
}
export function writeBehindFlag(on) {
  try {
    if (typeof localStorage === "undefined") return;
    if (on) localStorage.setItem(BEHIND_FLAG_KEY, "1"); else localStorage.removeItem(BEHIND_FLAG_KEY);
  } catch { /* private mode: per-session only */ }
}

/**
 * `serving` minus the legs that must read live while the copy is behind.
 * Offline there is no live source, so nothing is dropped. `sticky` = the flag
 * above (found behind last time); it holds until a pass reaches the end of the log.
 */
export function withoutBehindLegs(serving, { behind, behindSince, now, connected = true, sticky = false, caughtUpThisSession = false, holdUntil = 0 }) {
  if (!connected) return serving;
  const lagging = !!behind && behindSince != null && now - behindSince > BEHIND_GRACE_MS;
  const stillBehindFromLastTime = !!sticky && !caughtUpThisSession;
  const held = now < holdUntil;
  if (!lagging && !stillBehindFromLastTime && !held) return serving;
  return serving.filter((leg) => !LIVE_WHILE_BEHIND.includes(String(leg).split("@")[0]));
}

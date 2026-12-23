// ─── REOPEN THE DATABASE LINE WHEN THE PAGE COMES BACK (S118, 18 Dec 2026) ───
//
// iOS leaves the Firebase websocket half-open after the page was backgrounded:
// `.info/connected` stays true and nothing arrives. Junid's phone showed #390
// at 11:27 while the shop TV showed #565 at 12:29. The only thing that reopens
// that socket is goOffline/goOnline, which used to run only after the mirror's
// catch-up had visibly failed for a while. So: on coming back after a real
// absence, bounce the socket once, then ask the mirror for a catch-up at once.
import { goOffline, goOnline } from "firebase/database";
import { database } from "../firebase";
import { isMirrorSuspended, noteSocketReopened, retryUpdate } from "./resumeFreshness";

export const AWAY_MIN_MS = 60 * 1000;       // shorter trips leave the socket alone (a bounce restarts any download in flight)
export const BOUNCE_EVERY_MS = 10 * 1000;   // shared by the resume reconnect and sharedLiveRead's retry

/**
 * Pure: should the socket be bounced now?
 *   awaySince  when the page went hidden/offline (null = it did not)
 *   lastBounceAt  when it was last bounced (0 = never)
 *   suspended  idle-suspended on purpose: its own resume reopens the line
 */
export function shouldBounceOnResume({ awaySince, nowMs, lastBounceAt = 0, suspended = false }) {
  if (suspended || awaySince == null) return false;
  if (nowMs - awaySince < AWAY_MIN_MS) return false;
  return nowMs - lastBounceAt >= BOUNCE_EVERY_MS;
}

let lastBounceAt = 0;
/** Close and reopen the socket, at most once per BOUNCE_EVERY_MS. Returns whether it did. */
export function bounceSocket(nowMs = Date.now(), io = { goOffline: () => goOffline(database), goOnline: () => goOnline(database) }, suspended = isMirrorSuspended) {
  // Never undo an idle suspend (its goOffline is on purpose; its own resume reopens).
  try { if (suspended()) return false; } catch { /* unknown: bounce as usual */ }
  if (nowMs - lastBounceAt < BOUNCE_EVERY_MS) return false;
  lastBounceAt = nowMs;
  noteSocketReopened(nowMs);
  try { io.goOffline(); io.goOnline(); } catch { /* nothing to bounce */ }
  return true;
}
export function lastBounceTime() { return lastBounceAt; }
export function _resetBounceForTests() { lastBounceAt = 0; }

/**
 * Wire once. Returns a stop(). doc/win/now/bounce/catchUp are injectable.
 * The catch-up is the existing retryUpdate (what the old "Tap to retry" ran);
 * its own socket bounce is inside the 10 s debounce's neighbour, so the two
 * never loop: nothing here reloads the page.
 */
export function wireResumeReconnect({
  doc = typeof document !== "undefined" ? document : null,
  win = typeof window !== "undefined" ? window : null,
  now = Date.now,
  bounce = bounceSocket,
  catchUp = () => retryUpdate(),
  suspended = isMirrorSuspended,
} = {}) {
  let awaySince = doc?.visibilityState === "hidden" ? now() : null;
  const away = () => { if (awaySince == null) awaySince = now(); };
  const back = () => {
    // Still hidden (e.g. "online" while in the background): not back yet, keep the record.
    if (doc?.visibilityState === "hidden") return;
    const at = now();
    const since = awaySince;
    awaySince = null;
    if (!shouldBounceOnResume({ awaySince: since, nowMs: at, lastBounceAt: lastBounceTime(), suspended: suspended() })) return;
    if (bounce(at)) { try { catchUp(); } catch { /* the scheduled pass still runs */ } }
  };
  const onVis = () => (doc.visibilityState === "hidden" ? away() : back());
  const onShow = (e) => { if (e && e.persisted) back(); };
  doc?.addEventListener?.("visibilitychange", onVis);
  win?.addEventListener?.("pageshow", onShow);
  win?.addEventListener?.("online", back);
  win?.addEventListener?.("offline", away);
  return () => {
    doc?.removeEventListener?.("visibilitychange", onVis);
    win?.removeEventListener?.("pageshow", onShow);
    win?.removeEventListener?.("online", back);
    win?.removeEventListener?.("offline", away);
  };
}

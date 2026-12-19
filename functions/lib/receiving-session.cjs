"use strict";
// RECEIVING SESSION — the pause can never be open-ended (Junid, 19 Dec 2026).
//
// Why the pause exists (owner decision 12 Jul 2026, v6): while Central receives,
// counts and distributes a supplier shipment the engine stands completely down,
// so automation never interrupts that process. It was written as "until
// someone presses Close". One forgotten session then stopped every refill from
// 17 Dec 15:17 to 19 Dec 20:56, with no alert.
//
// The limit is tied to REAL receiving activity, and nothing else about the
// pause changes (it is still a full stand-down while a session is live):
//   • no receiving activity for IDLE_LIMIT_MS (2 h)  → the session closes itself
//   • never past the end of the trading day (19:00 SA) → so the evening and
//     07:00 scans always run
// Receiving activity = a "received" stock movement INTO central, or an intake-role movement
// (the on-the-spot distribute step), or the moment the session was opened.
//
// The close writes exactly what the Source > Health button writes
// ({active:false, openedAt kept, closedAt}) plus an audit stamp.

const IDLE_LIMIT_MS = 2 * 3600e3;
const CLOSE_HOUR_SA = 19; // last scan of the day is 19:00 (Africa/Johannesburg, UTC+2, no DST)
const SA_OFFSET_MS = 2 * 3600e3;
const DAY_MS = 86400e3;
const SCAN_TOLERANCE_MS = 5 * 60e3; // the 19:00 scan may start a few seconds early or late
const HARD_CAP_MS = 12 * 3600e3; // when the activity read fails: never keep a session longer than this

const ms = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : null; };

// The 19:00 SA on the SA day of `t`, if t is before it; otherwise t itself
// (activity after closing time: the session is already past its day).
function closingTimeFor(t) {
  const saDayStart = Math.floor((t + SA_OFFSET_MS) / DAY_MS) * DAY_MS - SA_OFFSET_MS;
  const closing = saDayStart + CLOSE_HOUR_SA * 3600e3;
  return t < closing ? closing : t;
}

/** When the session closes itself: the earlier of idle limit and closing time. */
function sessionDeadlineMs(lastActivityMs) {
  return Math.min(lastActivityMs + IDLE_LIMIT_MS, closingTimeFor(lastActivityMs));
}

/** Pure verdict. lastActivityMs = newest of openedAt and any receiving movement. */
function judgeSession(session, lastActivityMs, nowMs) {
  if (!session || session.active !== true) return { open: false };
  const last = Number.isFinite(lastActivityMs) ? lastActivityMs : ms(session.openedAt);
  // Unreadable openedAt: fail CLOSED-to-expiry (close it) rather than pause forever.
  if (!Number.isFinite(last)) return { open: true, expired: true, reason: "no readable open time", deadlineMs: nowMs };
  const deadlineMs = sessionDeadlineMs(last);
  if (nowMs + SCAN_TOLERANCE_MS >= deadlineMs) {
    const byDay = closingTimeFor(last) <= last + IDLE_LIMIT_MS && closingTimeFor(last) <= nowMs;
    return {
      open: true, expired: true, deadlineMs, lastActivityMs: last,
      reason: byDay ? "end of trading day (19:00)" : "no receiving activity for 2 hours",
    };
  }
  return { open: true, expired: false, deadlineMs, lastActivityMs: last };
}

/** Newest receiving activity since `sinceMs` (bounded read: only the last 2 h). */
async function latestReceivingActivityMs(db, sinceMs) {
  const snap = await db.ref("stock_movements").orderByChild("ts").startAt(new Date(sinceMs).toISOString()).once("value");
  let best = null;
  snap.forEach((c) => {
    const v = c.val() || {};
    if ((v.type === "received" && v.to === "central") || v.actorRole === "intake") {
      const t = ms(v.ts);
      if (t != null && (best == null || t > best)) best = t;
    }
  });
  return best;
}

/** The fields the Health button writes, plus the audit stamp. */
function closedSessionValue(session, nowMs, reason) {
  return {
    active: false,
    openedAt: session.openedAt || null,
    closedAt: new Date(nowMs).toISOString(),
    closedBy: "refillHealthScan",
    closedReason: `auto-closed: ${reason}`,
  };
}

/**
 * One call from the scan. Returns { paused, closed, reason?, deadlineMs? }.
 * paused=true only for a session that is genuinely live. An expired session is
 * closed (transaction: only if it is still the same open session) and the scan
 * carries on, so the run that finds it is a normal run.
 */
async function resolveReceivingSession(db, nowMs) {
  const ref = db.ref("receiving_session");
  const session = (await ref.once("value")).val();
  if (!session || session.active !== true) return { paused: false, closed: false };
  const openedMs = ms(session.openedAt);
  const since = Math.max(openedMs ?? 0, nowMs - IDLE_LIMIT_MS);
  let activity = null, readFailed = false;
  try { activity = await latestReceivingActivityMs(db, since); }
  catch (e) { readFailed = true; console.warn(`receiving-session activity read failed: ${e && e.message}`); }
  // A failed read must not close a session that may be in use: keep the pause,
  // except past the hard cap (12 h) or past the 19:00 closing time of the day it was opened.
  if (readFailed) {
    const past = openedMs == null || nowMs - openedMs > HARD_CAP_MS || nowMs + SCAN_TOLERANCE_MS >= closingTimeFor(openedMs);
    if (!past) return { paused: true, closed: false, deadlineMs: Math.min(openedMs + HARD_CAP_MS, closingTimeFor(openedMs)), openedAt: session.openedAt };
  }
  const last = Math.max(openedMs ?? 0, activity ?? 0) || null;
  const verdict = readFailed ? { expired: true, reason: "activity unreadable and past the 12 h cap or 19:00" } : judgeSession(session, last, nowMs);
  if (!verdict.expired) {
    // Shown on the Source > Health card: how long it has been open and when it closes itself.
    const lastActivityAt = new Date(verdict.lastActivityMs).toISOString(), autoCloseAt = new Date(verdict.deadlineMs).toISOString();
    if (session.lastActivityAt !== lastActivityAt || session.autoCloseAt !== autoCloseAt) {
      // Only while it is still the same open session (a re-open must not inherit the old clock).
      await ref.transaction((cur) => {
        const base = cur === null ? session : cur;
        if (base.active !== true || base.openedAt !== session.openedAt) return;
        return { ...base, lastActivityAt, autoCloseAt };
      }).catch((e) => console.warn(`receiving-session card fields: ${e && e.message}`));
    }
    return { paused: true, closed: false, deadlineMs: verdict.deadlineMs, openedAt: session.openedAt };
  }
  const tx = await ref.transaction((cur) => {
    // Null-tolerant: the first pass runs on a cold cache (null). Propose the close
    // from the value we read; the server re-runs this on the real value.
    const base = cur === null ? session : cur;
    if (base.active !== true || base.openedAt !== session.openedAt) return; // changed meanwhile: leave it
    return closedSessionValue(base, nowMs, verdict.reason);
  });
  if (tx.committed && tx.snapshot.val()?.active === false) {
    console.warn(`RECEIVING_SESSION_AUTO_CLOSED: open since ${session.openedAt} — ${verdict.reason}`);
    return { paused: false, closed: true, reason: verdict.reason };
  }
  // Someone re-opened/changed it in the meantime: honour what is there now.
  const now = (await ref.once("value")).val();
  return { paused: !!(now && now.active === true), closed: false, openedAt: now ? now.openedAt : undefined };
}

module.exports = {
  IDLE_LIMIT_MS, CLOSE_HOUR_SA, closingTimeFor, sessionDeadlineMs, judgeSession,
  latestReceivingActivityMs, closedSessionValue, resolveReceivingSession,
};

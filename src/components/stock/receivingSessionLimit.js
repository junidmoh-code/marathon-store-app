// The receiving session closes itself (Junid, 19 Dec 2026) — mirrors
// functions/lib/receiving-session.cjs so the Source > Health card can say when.
// 2 hours after the last receiving activity, and never past 19:00 SA.
export const SESSION_IDLE_LIMIT_MS = 2 * 3600e3;
const SA_OFFSET_MS = 2 * 3600e3;
const DAY_MS = 86400e3;
const CLOSE_HOUR_SA = 19;

const ms = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : null; };

export function closingTimeFor(t) {
  const dayStart = Math.floor((t + SA_OFFSET_MS) / DAY_MS) * DAY_MS - SA_OFFSET_MS;
  const closing = dayStart + CLOSE_HOUR_SA * 3600e3;
  return t < closing ? closing : t;
}

/** { openForMs, closesAtMs, overdue } for an open session, else null.
 *  The scan stamps autoCloseAt/lastActivityAt on the session each hour; before
 *  its first stamp, the open time stands in for the last activity. */
export function sessionClock(session, nowMs) {
  if (!session || session.active !== true) return null;
  const opened = ms(session.openedAt);
  if (opened == null) return null;
  const stamped = ms(session.autoCloseAt);
  const last = Math.max(opened, ms(session.lastActivityAt) ?? 0);
  const closesAtMs = stamped ?? Math.min(last + SESSION_IDLE_LIMIT_MS, closingTimeFor(last));
  return { openForMs: Math.max(0, nowMs - opened), closesAtMs, overdue: nowMs >= closesAtMs };
}

export function fmtDuration(msv) {
  const m = Math.floor(msv / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} days ${h % 24} h`;
}

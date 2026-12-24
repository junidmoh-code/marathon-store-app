// ── The hub order queue: who is on top (Junid, 20 and 23 Dec 2026) ──────────
// The longest-waiting order is the first card staff see; a new order joins at
// the bottom. Website and store orders are one list, by the time each came in.
// Cards already dealt with (ready / out of stock) come after the waiting ones
// and keep their own order: newest first. Sort only — nothing is hidden. PURE.

/** When the order came in (ms), or null. A layby pull's row date is "now" while
 *  pending, so its time is when the till asked for it. */
export function orderCameInMs(order) {
  const raw = order?.isLayby ? order._pull?.requestedAt : order?.createdAt;
  const t = typeof raw === "number" ? raw : Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

const isWaiting = (o) => o?.status === "incoming";

/** Comparator for the queue. `dateOf` is the date a dealt-with card sorts by.
 *  A waiting order with no time goes under the timed ones; ties go by order id,
 *  so cards never jump. */
export function compareHubQueue(dateOf) {
  return (a, b) => {
    const wa = isWaiting(a), wb = isWaiting(b);
    if (wa !== wb) return wa ? -1 : 1;
    if (!wa) return String(dateOf(b) || "").localeCompare(String(dateOf(a) || ""));
    const ta = orderCameInMs(a) ?? Infinity, tb = orderCameInMs(b) ?? Infinity;
    if (ta !== tb) return ta < tb ? -1 : 1;
    return String(a.id ?? "").localeCompare(String(b.id ?? ""), undefined, { numeric: true });
  };
}

// The same SA calendar day (+2h) the queue's day groups are cut by.
const saDay = (ms) => new Date(ms + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Does this card belong in the Today group whatever day it came in? A website
 *  pick always did (Junid, 24 Nov). Any other waiting order does while it is
 *  one the list already shows (today or the two days before), so an older one
 *  is not under a newer one in a closed group. It adds and drops no card. */
export function leadsInToday(order, isWebPick, dateOf, nowIso) {
  if (isWebPick(order)) return true;
  if (!isWaiting(order)) return false;
  const t = Date.parse(dateOf(order));
  if (!Number.isFinite(t)) return false;
  const day = saDay(t), now = Date.parse(nowIso);
  return day <= saDay(now) && day >= saDay(now - 2 * 24 * 60 * 60 * 1000);
}

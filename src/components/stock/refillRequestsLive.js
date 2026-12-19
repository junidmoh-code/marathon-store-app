// ─── THE REFILL QUEUE'S LIVE FALLBACK READ (S125, 19 Dec 2026) ───────────────
//
// A device the offline mirror is not serving used to subscribe to the WHOLE
// /refill_requests node: 68,511 rows, 30 MB on 19 Dec, for a screen that shows
// ~1,700 open requests. This is the narrow read that replaces it for that
// device only; a mirrored device never reaches it.
//
//   open    orderByChild("resolvedAt").equalTo(null)   — every open request
//   recent  orderByChild("resolvedAt").startAt(<SA midnight yesterday>)
//                                                      — what was fulfilled or
//                                                        cancelled since, so a
//                                                        line that just left the
//                                                        list still reads
//                                                        "Sent ✓" / "Out of stock ✓"
//
// Both ride the EXISTING live index on /refill_requests ("resolvedAt"); nothing
// in the rules changes. Measured on the live node 19 Dec: an open request has no
// resolvedAt and every fulfilled / cancelled / closed one has it (1,699 / 66,812
// rows, no exceptions), and the open query returns 0.49 MB.
//
// The whole-node subscription stays as the safety net: if either query is
// CANCELLED (a permission change) the caller falls back to it, exactly as before
// this change. A dropped index does not cancel a listener — the SDK warns and
// downloads the node to filter on the device, i.e. the old cost, not a failure.

const SA_OFFSET_MS = 2 * 60 * 60 * 1000; // SA is UTC+2 year-round, no DST (same constant as serverTime.js)
const DAY_MS = 24 * 60 * 60 * 1000;

export const REFILL_REQUESTS_PATH = "refill_requests";

/** ISO instant of SA midnight at the start of YESTERDAY (SA wall clock). */
export function recentWindowStartIso(nowMs) {
  const saNow = nowMs + SA_OFFSET_MS;
  const saMidnightToday = Math.floor(saNow / DAY_MS) * DAY_MS;
  return new Date(saMidnightToday - DAY_MS - SA_OFFSET_MS).toISOString();
}

/** The two queries' keys, each naming its query completely (see subscribeLiveQuery). */
export function refillLiveKeys(nowMs) {
  const from = recentWindowStartIso(nowMs);
  return {
    open: `${REFILL_REQUESTS_PATH}?orderByChild=resolvedAt&equalTo=null`,
    recent: `${REFILL_REQUESTS_PATH}?orderByChild=resolvedAt&startAt=${encodeURIComponent(from)}`,
    from,
  };
}

/** Merge the two answers into one id → request map. `recent` wins (it is the
 *  later state of a row that was open when the first answer arrived). */
export function mergeRefillAnswers(open, recent) {
  return { ...(open || {}), ...(recent || {}) };
}

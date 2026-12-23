// ─── ENGINE of AnalyticsView.jsx ───
// Moved out of AnalyticsView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAnalyticsEngine: today's figures from the feed
import { useMemo } from "react";
import { deriveFeed, complianceOnly } from "./feedModel";

/*@lift core1*/

const toMs = (v) => (v == null || v === "" ? NaN : (typeof v === "number" ? v : Date.parse(v)));

function humanDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m}m`;
  const h = (m / 60).toFixed(1);
  return `${h}h`;
}/*@end core1*/

export {
  toMs, humanDuration,
};

export function useAnalyticsEngine({ store, wide, activeItems, completedItems, ready }) {/*@lift useAnalyticsEngine*/
  // Website order picks (kind online_pick) share the feed but are not display
  // checks: they are dropped HERE, before anything is derived, so no KPI, the
  // average time or the by-staff tally can ever count a hand-over.
  const feed = useMemo(() => deriveFeed(complianceOnly(activeItems), complianceOnly(completedItems)), [activeItems, completedItems]);
  const { stats, waiting, completed } = feed;

  // Average completion time (open → completed) over today's completed checks.
  const avgMs = useMemo(() => {
    const durs = (completed || []).map((r) => {
      const c = toMs(r.completedAt), s = toMs(r.createdAt);
      return Number.isFinite(c) && Number.isFinite(s) && c > s ? c - s : null;
    }).filter((v) => v != null);
    return durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : NaN;
  }, [completed]);

  // Per-staff completion counts (who cleared what today).
  const staff = useMemo(() => {
    const by = {};
    for (const r of completed || []) {
      const who = (r.completedBy && (r.completedBy.name || r.completedBy.uid)) || "—";
      by[who] = by[who] || { done: 0, noStock: 0 };
      by[who].done += 1;
      if (r.result === "no_stock") by[who].noStock += 1;
    }
    return Object.entries(by).sort((a, b) => b[1].done - a[1].done);
  }, [completed]);

  // "Waiting on stock" as a buying signal — held products, most-held first.
  const heldProducts = useMemo(() => {
    const by = {};
    for (const r of waiting || []) {
      const n = r.productName || "Unknown";
      by[n] = (by[n] || 0) + 1;
    }
    return Object.entries(by).sort((a, b) => b[1] - a[1]);
  }, [waiting]);/*@end useAnalyticsEngine*/
  return {
    feed, stats, waiting, completed, avgMs, staff, heldProducts,
  };
}

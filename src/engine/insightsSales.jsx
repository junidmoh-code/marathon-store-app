// ─── ENGINE: Insights report: Sales Summary ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { readyEventsForPeriod } from "../utils/insights";

export function useInsightSalesEngine({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category = "both" }) {/*@lift useInsightSalesEngine*/
  const [expanded, setExpanded] = useState(new Set());

  // Today (day mode anchored on today's date): derive from live orders so the
  // headline matches Source's "Today's Request" in real time. Historical
  // days + week/month/year/all-time read from insights_log (immutable). Both
  // branches → dedupe by orderNumber + exclude returned orderNumbers so this
  // tab's totals reconcile exactly with Overview · Net Sales.
  // Net entries = "ready" log events for the period (incl. today), deduped by
  // orderNumber with returns excluded — shared with Overview · Net Sales via
  // readyEventsForPeriod, so the two reconcile exactly. The former live-orders
  // "today" path over-counted auto-collected OOS orders (OUT_OF_STOCK→COLLECTED)
  // as sales; "ready" log events never include those.
  const readyLog = useMemo(
    () => readyEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );

  const netByProduct = useMemo(() => {
    const map = {};
    readyLog.forEach(e => {
      const name = e.productName || "Unknown";
      map[name] = (map[name] || 0) + 1;
    });
    return map;
  }, [readyLog]);

  const sizesByProduct = useMemo(() => {
    const map = {};
    readyLog.forEach(e => {
      const name = e.productName || "Unknown";
      const sz   = String(e.size || "?");
      if (!map[name]) map[name] = {};
      map[name][sz] = (map[name][sz] || 0) + 1;
    });
    return map;
  }, [readyLog]);

  const ranked = useMemo(() =>
    Object.entries(netByProduct)
      .map(([name, net]) => ({ name, net }))
      .filter(p => p.net > 0)
      .sort((a, b) => b.net - a.net),
    [netByProduct]
  );

  const totalNet   = useMemo(() => ranked.reduce((s, p) => s + p.net, 0), [ranked]);
  const maxNet     = ranked[0]?.net || 1;

  const toggleCard = (name) => {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });
  };/*@end useInsightSalesEngine*/
  return {
    expanded, setExpanded, readyLog, netByProduct, sizesByProduct, ranked, totalNet, maxNet, toggleCard,
  };
}

// ─── ENGINE: Insights report: Overview ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useMemo } from "react";
import { inferProductType, oosEventsForPeriod, readyEventsForPeriod } from "../utils/insights";
import {
  getSADateString, groupCount,
} from "./core";

export function useInsightOverviewEngine({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category = "both" }) {/*@lift useInsightOverviewEngine*/
  // Phase 12D: every reads-from-log path also filters by category. Live-order
  // paths (today's day-mode branch) filter by category at point-of-use below.
  const catMatch = (entry) => category === "both" || inferProductType(entry) === category;
  const periodLog = useMemo(
    () => log.filter(e => e.timestamp >= filterStart && e.timestamp < filterEnd && catMatch(e)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log, filterStart, filterEnd, category]
  );
  const filteredReturns = useMemo(
    () => returnsLog.filter(r => (r.timestamp||"") >= filterStart && (r.timestamp||"") < filterEnd && catMatch(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [returnsLog, filterStart, filterEnd, category]
  );
  const isToday = filterMode === "day" && filterDate === getSADateString();

  // Net Sales + OOS both read insights_log for EVERY period (incl. today) via the
  // shared helpers, so today reconciles with the historical days. The former
  // live-orders "today" paths drifted: OOS undercounted (auto-collect drained
  // status===OUT_OF_STOCK) and Net Sales OVER-counted (an auto-collected OOS
  // order flips to COLLECTED and was wrongly counted as a sale). "ready" /
  // "out_of_stock" log events are immutable and never cross over.
  const netSales = useMemo(
    () => readyEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );
  const oosLog = useMemo(
    () => oosEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );
  const topProd  = useMemo(() => groupCount(netSales, e => e.productName)[0], [netSales]);
  const hourData = useMemo(() => {
    const counts = {};
    netSales.forEach(e => { const h=new Date(e.timestamp).getHours(); counts[h]=(counts[h]||0)+1; });
    return Array.from({length:24},(_,h)=>({ label:`${h%12||12}${h<12?"am":"pm"}`, value:counts[h]||0 })).filter(c=>c.value>0);
  }, [netSales]);
  const topHour = hourData.reduce((b,c)=>c.value>(b?.value||0)?c:b, null);
  const topProducts = useMemo(() => groupCount(netSales, e => e.productName).slice(0, 7), [netSales]);
  // Aligned net-sales vs out-of-stock over time (hourly today, daily otherwise) —
  // one x-axis, one unit (order counts), so it's a legit two-series overlay.
  const series = useMemo(() => {
    const saDay = ts => new Date(new Date(ts).getTime() + 7200000).toISOString().slice(0, 10);
    const keyOf = ts => isToday ? new Date(ts).getHours() : saDay(ts);
    const labelOf = k => isToday ? `${k % 12 || 12}${k < 12 ? "a" : "p"}` : String(k).slice(5).replace("-", "/");
    const cs = {}, co = {}, set = new Set();
    netSales.forEach(e => { const k = keyOf(e.timestamp); set.add(k); cs[k] = (cs[k] || 0) + 1; });
    oosLog.forEach(e => { const k = keyOf(e.timestamp); set.add(k); co[k] = (co[k] || 0) + 1; });
    let keys = [...set];
    if (!keys.length) return { labels: [], sales: [], oos: [] };
    if (isToday) { const nums = keys.map(Number); const lo = Math.min(8, ...nums), hi = Math.max(18, ...nums); keys = []; for (let h = lo; h <= hi; h++) keys.push(h); }
    else { keys.sort(); const end = new Date(keys[keys.length - 1] + "T00:00:00Z"); const minStart = new Date(end); minStart.setUTCDate(minStart.getUTCDate() - 91); let d = new Date(keys[0] + "T00:00:00Z"); if (d < minStart) d = minStart; /* cap daily bars at the most RECENT ~92 days (anchored to end) — a long Year/All-Time window shows current activity instead of silently truncating to the oldest 92 days */ const out = []; while (d <= end) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); } keys = out; }
    return { labels: keys.map(labelOf), sales: keys.map(k => cs[k] || 0), oos: keys.map(k => co[k] || 0) };
  }, [netSales, oosLog, isToday]);
  // Period-over-period deltas vs the previous equal-length window.
  const deltas = useMemo(() => {
    const a = new Date(filterStart).getTime(), b = new Date(filterEnd).getTime();
    if (!(b > a)) return null;
    const pStart = new Date(a - (b - a)).toISOString(), pEnd = filterStart;
    const cm = e => category === "both" || inferProductType(e) === category;
    return {
      net: readyEventsForPeriod({ log, returnsLog, filterStart: pStart, filterEnd: pEnd, category }).length,
      oos: oosEventsForPeriod({ log, returnsLog, filterStart: pStart, filterEnd: pEnd, category }).length,
      ret: returnsLog.filter(r => (r.timestamp || "") >= pStart && (r.timestamp || "") < pEnd && cm(r)).length,
    };
  }, [log, returnsLog, filterStart, filterEnd, category]);
  const pct = (cur, prev) => prev > 0 ? Math.round((cur - prev) / prev * 100) : null;
  const lostPct = (netSales.length + oosLog.length) > 0 ? Math.round(oosLog.length / (netSales.length + oosLog.length) * 100) : 0;
  const maxHour = Math.max(1, ...hourData.map(h => h.value));/*@end useInsightOverviewEngine*/
  return {
    catMatch, periodLog, filteredReturns, isToday, netSales, oosLog, topProd, hourData, topHour, topProducts, series, deltas, pct, lostPct, maxHour,
  };
}

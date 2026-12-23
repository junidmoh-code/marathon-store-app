// ─── ENGINE: Insights report: Busiest Times ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useMemo } from "react";
import { inferProductType, dedupeByOrderNumber } from "../utils/insights";

export function useInsightTimesEngine({ log, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lift useInsightTimesEngine*/
  // Same dedupe rule as Size Popularity — one placed event per orderNumber,
  // so a double-fire checkout doesn't bias the hour/day histograms.
  const placed = useMemo(() => {
    const catMatch = (e) => category === "both" || inferProductType(e) === category;
    const raw = log.filter(e => e.action === "placed" && e.timestamp >= filterStart && e.timestamp < filterEnd && catMatch(e));
    return dedupeByOrderNumber(raw);
  }, [log, filterStart, filterEnd, category]);

  // Build all 24 hours (8am-8pm shown), use full hour granularity
  const hourData = useMemo(() => {
    const counts = {};
    placed.forEach(e => { const h=new Date(e.timestamp).getHours(); counts[h]=(counts[h]||0)+1; });
    return Array.from({length:24},(_,h)=>({
      hour: h,
      label: `${h%12||12}${h<12?"a":"p"}`,
      value: counts[h] || 0,
    }));
  }, [placed]);
  const hourMax = Math.max(...hourData.map(d => d.value), 1);
  const peakHour = hourData.reduce((b, c) => c.value > (b?.value || 0) ? c : b, null);

  const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const dayData = useMemo(() =>
    DAYS.map((label,d)=>({ label, value:placed.filter(e=>new Date(e.timestamp).getDay()===d).length })),
  [placed]);
  const dayMax = Math.max(...dayData.map(d => d.value), 1);
  const peakDay = dayData.reduce((b, c) => c.value > (b?.value || 0) ? c : b, null);/*@end useInsightTimesEngine*/
  return {
    placed, hourData, hourMax, peakHour, DAYS, dayData, dayMax, peakDay,
  };
}

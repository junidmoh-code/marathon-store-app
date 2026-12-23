// ─── ENGINE: Insights report: Clothing Refills (reads only) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useMemo } from "react";
import { serverNowMs } from "../utils/serverTime";
import { clothingRefillEventsForPeriod } from "../utils/insights";
import {
  getSADateString,
} from "./core";

export function useInsightClothingEngine({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate }) {/*@lift useInsightClothingEngine*/
  // TODAY reads live /orders (real-time, qty present); past windows read
  // insights_log "placed" clothing events — /orders rolls over daily, so the old
  // all-live-orders path undercounted closed windows. Both branches normalise to
  // { productName, size, qty, timestamp } via the shared helper.
  const isToday = filterMode === "day" && filterDate === getSADateString();
  const refillEvents = useMemo(
    () => clothingRefillEventsForPeriod({ isToday, orders, log, filterStart, filterEnd }),
    [isToday, orders, log, filterStart, filterEnd]
  );

  const rows = useMemo(() => {
    const map = {};
    refillEvents.forEach(e => {
      const key = e.productName || "Unknown";
      if (!map[key]) map[key] = { productName: key, total: 0, sizes: {}, lastAt: "" };
      map[key].total += e.qty;
      const sz = e.size || "—";
      map[key].sizes[sz] = (map[key].sizes[sz] || 0) + e.qty;
      if ((e.timestamp || "") > map[key].lastAt) map[key].lastAt = e.timestamp || "";
    });
    return Object.values(map).sort((a, b) => b.total - a.total || b.lastAt.localeCompare(a.lastAt));
  }, [refillEvents]);

  const totalUnits     = rows.reduce((n, r) => n + r.total, 0);
  const totalRequests  = refillEvents.length;
  const distinctProducts = rows.length;

  const fmtAgo = (iso) => {
    if (!iso) return "—";
    const mins = Math.floor((serverNowMs() - new Date(iso).getTime()) / 60000);
    if (mins < 1)    return "just now";
    if (mins < 60)   return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)    return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30)   return `${days}d ago`;
    const months = Math.floor(days / 30);
    return `${months}mo ago`;
  };/*@end useInsightClothingEngine*/
  return {
    isToday, refillEvents, rows, totalUnits, totalRequests, distinctProducts, fmtAgo,
  };
}

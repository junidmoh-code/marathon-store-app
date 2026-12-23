// ─── ENGINE: Insights report: Stock Depleted ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { serverNowMs } from "../utils/serverTime";
import { useMySections } from "../utils/useMySections";
import { warehouseHubGroups, TRIAL_HUB } from "../utils/sectionRouting";
import { dedupeByOrderNumber } from "../utils/insights";
import {
  sourceDisplaySize, HUB_LABELS, getSADateString,
} from "./core";

export function useInsightDepletedEngine({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate }) {/*@lift useInsightDepletedEngine*/
  const [hubFilter, setHubFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");

  // Day-mode + today uses live orders (no log lag); every other window pulls
  // from insights_log filtered to action="stock_depleted" so past days survive
  // the daily orderNumber reset that overwrites /orders/{id}. Same pattern as
  // InsightOOSTrackerTab. dedupeByOrderNumber handles re-fires from undo-redo.
  const events = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let raw;
    if (filterMode === "day" && filterDate === getSADateString()) {
      raw = (orders || [])
        .filter(o => o.displayRefillStatus === "stockDepleted")
        .filter(o => {
          const ts = o.displayRefillStockDepletedAt;
          return ts && ts >= filterStart && ts < filterEnd;
        })
        .map(o => ({
          orderNumber:  o.id,
          productName:  o.productName || "Unknown",
          size:         sourceDisplaySize(o) || "—",
          hub:          o.displayRefilledBy || o.displayRefillHub || "—",
          timestamp:    o.displayRefillStockDepletedAt,
        }));
    } else {
      raw = (log || [])
        .filter(e => e.action === "stock_depleted" && e.timestamp >= filterStart && e.timestamp < filterEnd)
        .map(e => ({
          orderNumber:  e.orderNumber,
          productName:  e.productName || "Unknown",
          size:         e.size || "—",
          hub:          e.displayRefilledBy || e.placedAtHub || "—",
          timestamp:    e.timestamp,
        }));
    }
    return dedupeByOrderNumber(raw)
      .filter(e => hubFilter === "all" || e.hub === hubFilter)
      .filter(e => !q || (e.productName || "").toLowerCase().includes(q));
  }, [orders, log, filterStart, filterEnd, filterMode, filterDate, hubFilter, searchTerm]);

  // Group by (product, size), keep total + lastTimestamp + hub set.
  const rows = useMemo(() => {
    const map = {};
    events.forEach(e => {
      const k = `${e.productName}__${e.size}`;
      if (!map[k]) map[k] = { productName: e.productName, size: e.size, count: 0, lastAt: "", hubs: new Set() };
      map[k].count += 1;
      if (e.timestamp > map[k].lastAt) map[k].lastAt = e.timestamp;
      if (e.hub && e.hub !== "—") map[k].hubs.add(e.hub);
    });
    return Object.values(map)
      .map(r => ({ ...r, hubs: [...r.hubs] }))
      .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
  }, [events]);

  // "X ago" using the same nowTick-free approach as the other Insights tabs —
  // good-enough relative time, recomputed on each render (parent re-renders on
  // filter changes; absolute precision isn't needed).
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
  };

  const hubLabel = (h) => HUB_LABELS[h] || h;
  // Sections: the hub pills are the registry's hubs in this viewer's sections
  // (Hub 1, Hub 2 for a Section 2 account, as before).
  const { canSee: canSeeDepleted, registry: depletedNet } = useMySections();
  const depletedHubOpts = [["all", "All"], ...warehouseHubGroups(depletedNet, canSeeDepleted)
    .flatMap((g) => g.items).filter((h) => h.id !== TRIAL_HUB).map((h) => [h.id, h.label])];
  const totalEvents = events.length;
  const distinctSkus = rows.length;/*@end useInsightDepletedEngine*/
  return {
    hubFilter, setHubFilter, searchTerm, setSearchTerm, events, rows, fmtAgo, hubLabel, canSeeDepleted, depletedNet, depletedHubOpts, totalEvents,
    distinctSkus,
  };
}

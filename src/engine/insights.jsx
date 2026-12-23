// ─── ENGINE: Insights: period, store, the log window, the order audit and the photo map (InsightsView) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useRef, useMemo } from "react";
import { useInsightsWindow } from "../insights/useInsightsWindow";
import { useMySections } from "../utils/useMySections";
import { insightsBucketKey, insightsStoreMatcher } from "../utils/sectionRouting";
import { isSharedSequenceOrderKey } from "../utils/orderNumbering";
import {
  PHOTO_MAP_BY_ID, STATUS, usePersistedTab, useAuthReady, useProducts, useOrders, useSaDayTick, getSADateString, dateStrToLocal, useReturnsLog,
  useIsNarrow, _MONTHS,
} from "./core";

export function useInsightsEngine({ onExit, ordersHeld = false }) {/*@lift useInsightsEngine*/
  const isDesktop = !useIsNarrow(1024);
  const [tab,        setTab]        = usePersistedTab("insights", "overview");
  const [filterMode, setFilterMode] = useState("day");
  const [filterDate, setFilterDate] = useState(() => getSADateString());
  // Phase 12D: product-type filter ("sneaker" | "clothing" | "both"). Applied
  // in 6 of 9 tabs; hidden on tabs where it doesn't make sense (sizes,
  // depleted, clothing-refills).
  const category = "both";   // category toggle removed — reports show all types
  // Phase 14C: top-level store filter — slices every Insights tab to a
  // subset of events tagged with placedAtHub. "all" is current behavior,
  // "central" keeps hub1/hub2 events, "pine" keeps hub3 events. Events
  // missing placedAtHub (pre-14B history) are excluded by Central/Pine
  // until the backfill stamps them.
  const [storeFilter, setStoreFilter] = useState("all");
  const [auditOpen,  setAuditOpen]  = useState(false);
  const touchStartX = useRef(null);
  const returnsLog = useReturnsLog();
  const products   = useProducts();
  // Unscoped read: held like the main feed while the record cannot vouch for
  // "no shop pin" (a saved copy without destShop — CodeRabbit, #1027).
  const orders     = useOrders(null, !ordersHeld);

  // Compute filterStart / filterEnd (exclusive) / filterLabel from mode + anchor date.
  const { filterStart, filterEnd, filterLabel } = useMemo(() => {
    // All Time short-circuit — sentinel ISO strings that pass every
    // existing `iso >= filterStart && iso < filterEnd` comparison in tabs.
    // Day-mode special branches naturally skip because filterMode !== "day".
    if (filterMode === "all") {
      return {
        filterStart: "0000-01-01T00:00:00.000Z",
        filterEnd:   "9999-12-31T23:59:59.999Z",
        filterLabel: "All Time",
      };
    }
    const base = dateStrToLocal(filterDate);
    let start, end, label;
    if (filterMode === "day") {
      start = new Date(base); start.setHours(0,0,0,0);
      end   = new Date(base); end.setDate(end.getDate()+1); end.setHours(0,0,0,0);
      label = filterDate === getSADateString() ? "today"
        : base.toLocaleDateString([], { day:"numeric", month:"short", year:"numeric" });
    } else if (filterMode === "week") {
      const dow = (base.getDay()+6)%7;
      start = new Date(base); start.setDate(base.getDate()-dow); start.setHours(0,0,0,0);
      end   = new Date(start); end.setDate(start.getDate()+7);
      const sunday = new Date(end.getTime()-1);
      const fmt = d => `${d.getDate()} ${_MONTHS[d.getMonth()].slice(0,3)}`;
      label = `${fmt(start)} – ${fmt(sunday)}`;
    } else if (filterMode === "month") {
      start = new Date(base.getFullYear(), base.getMonth(), 1);
      end   = new Date(base.getFullYear(), base.getMonth()+1, 1);
      label = `${_MONTHS[base.getMonth()]} ${base.getFullYear()}`;
    } else {
      // year
      start = new Date(base.getFullYear(), 0, 1);
      end   = new Date(base.getFullYear()+1, 0, 1);
      label = `${base.getFullYear()}`;
    }
    return { filterStart: start.toISOString(), filterEnd: end.toISOString(), filterLabel: label };
  }, [filterMode, filterDate]);

  // ─── THE LOG, WINDOWED ────────────────────────────────────────────────────
  // This used to be `useInsightsLog()` — all 35.99 MB of /insights_log, on
  // every mount, whichever period was selected. It now reads the window that
  // is actually on screen: rollup nodes for the finished days, a bounded live
  // read for today and for a partial day at an edge. Same events, same order,
  // same numbers (src/insights/rollupWindow.test.js proves that against a real
  // trading day); the selectors below are untouched.
  //
  // saDay, not a clock: this is an effect dependency, and a till is left open
  // across midnight, so the day boundary has to move without the read re-running
  // on every render. Same helper the other two all-time screens use.
  const insightsSaDay = useSaDayTick();
  const insightsAuthReady = useAuthReady();
  // ── THE WINDOW IS WIDER THAN THE ONE ON SCREEN, ON PURPOSE ───────────────
  // The Overview KPIs carry a "vs previous" figure, and it is computed by
  // running the same selectors over the PREVIOUS equal-length window
  // (InsightOverviewTab's `deltas`). With an array holding only the selected
  // period those chips read zero and vanish — a rendered figure quietly
  // changing, which is the one thing this work is not allowed to do. So the
  // read covers the period AND the period before it, and every selector still
  // filters to its own bounds exactly as before. (Fable-vs-spec review.)
  const logStart = useMemo(() => {
    const a = Date.parse(filterStart);
    const b = Date.parse(filterEnd);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return filterStart;
    const prev = a - (b - a);
    // The All Time sentinel is already before everything; doubling it just
    // overflows into an unusable date.
    if (!Number.isFinite(prev) || prev < 0) return filterStart;
    return new Date(prev).toISOString();
  }, [filterStart, filterEnd]);
  const { log, totals: logTotals } = useInsightsWindow({
    startIso: logStart,
    endIso: filterEnd,
    allTime: filterMode === "all",
    enabled: insightsAuthReady,
    saDay: insightsSaDay,
  });

  // Pre-filter the three event streams by storeFilter so every downstream
  // tab/audit consumes an already-narrowed slice. dedupeByOrderNumber and
  // excludeReturnedOrderNumbers continue to operate on whatever passes through.
  // Central treats missing placedAtHub as Central — historical events
  // pre-date Phase 14B and were all placed in the central universe, so the
  // filter is self-healing without a backfill. Pine stays strict.
  // Stores are now three: Marathon PE, Trophy, Pine. Events tag placedAtHub
  // (hub1/hub2 = the central pair, hub3 = Pine) and newer ones a destShop. Pine =
  // hub3. Trophy = events explicitly tagged trophy. Marathon PE = the main store:
  // its own destShop OR the untagged central history (so nothing goes missing).
  // Sections: the SHOP decides now, not the hub — Hub 3 serves Pine and
  // Concrete. The predicate is the day rollup's own storeBucketOf (through
  // insightsStoreMatcher), so this filter and the stored per-store counts are
  // one definition. Untagged history still reads: hub3 → Pine, the rest →
  // Marathon PE.
  const matchesStore = useMemo(() => insightsStoreMatcher(storeFilter), [storeFilter]);
  const { canSee: canSeeIns, registry: insNet } = useMySections();
  const filteredLog        = useMemo(() => log.filter(matchesStore),         [log, matchesStore]);
  // ─── "N EVENTS IN VIEW" IS NOT THE WINDOW'S COUNT ────────────────────────
  // It never was: it counted every event this store has ever logged, sliced by
  // the store filter, whatever period was selected. The log array no longer
  // holds all of history, so the number comes from the counter the rollup
  // sweep keeps over its own walk — the same arithmetic over the same events,
  // and a few hundred bytes instead of 35.99 MB.
  //
  // THE FALLBACK COUNTS THE PERIOD, NOT THE ARRAY. Before the rollup is
  // readable there is no all-time figure to show, so this counts what is
  // loaded — and what is loaded is the selected period PLUS the previous one,
  // because the Overview deltas need it. Counting `filteredLog` would show
  // close to double. It is still not the all-time number the label promises;
  // it is the closest honest thing available until the rule is pasted, and the
  // rollup doc says so. (Sonnet architect re-review.)
  const allTimeEventCount = useMemo(() => {
    if (logTotals) {
      if (storeFilter === "all") return logTotals.n;
      const key = insightsBucketKey(storeFilter);
      return Number(logTotals[key]) || 0;
    }
    return filteredLog.filter(
      (e) => e && e.timestamp >= filterStart && e.timestamp < filterEnd,
    ).length;
  }, [logTotals, storeFilter, filteredLog, filterStart, filterEnd]);
  const filteredReturnsLog = useMemo(() => returnsLog.filter(matchesStore),  [returnsLog, matchesStore]);
  const filteredOrders     = useMemo(() => orders.filter(matchesStore),      [orders, matchesStore]);

  // ── ORDER AUDIT — runs in-memory, renders to a modal ─────────────────────
  // Phase 14C: respects the storeFilter via filteredOrders / filteredReturnsLog,
  // so the audit reflects the same slice the user is viewing.
  const audit = useMemo(() => {
    const today = getSADateString();
    // "display_request" = a wall-walk display refill task (displayRequestCore.js):
    // a known state with no customer half, not a corrupt status.
    const KNOWN = new Set(["ready","collected","out_of_stock","tomorrow","on_hold","incoming","coming_tomorrow","display_request"]);
    const onTodayCreated = filteredOrders.filter(o => o.createdAt && o.createdAt.slice(0,10) === today);

    // Status distributions
    const byStatusAll = {};
    const byStatusToday = {};
    filteredOrders.forEach(o => {
      const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
      byStatusAll[s] = (byStatusAll[s] || 0) + 1;
    });
    onTodayCreated.forEach(o => {
      const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
      byStatusToday[s] = (byStatusToday[s] || 0) + 1;
    });

    // Order number gaps + duplicates. Sneaker orders only — clothing "Shop
    // Refill" ids are R{n}-{i} (their own counter), which would digit-strip to
    // bogus numbers (R001-1 → 11) and fake duplicates/gaps in this sneaker audit.
    const todayNums = onTodayCreated
      .filter(o => o.customerName !== "Shop Refill")
      // The SHARED 001–999 sequence only. A store with its own sequence keys
      // its orders "P001": digit-stripped that is 1, a fake duplicate of "001".
      .filter(o => isSharedSequenceOrderKey(o.id))
      .map(o => parseInt(String(o.id).replace(/[^0-9]/g, ""), 10))
      .filter(n => !isNaN(n));
    const minNum = todayNums.length ? Math.min(...todayNums) : null;
    const maxNum = todayNums.length ? Math.max(...todayNums) : null;
    const present = new Set(todayNums);
    const gaps = [];
    if (minNum !== null && maxNum !== null) {
      for (let i = minNum; i <= maxNum; i++) if (!present.has(i)) gaps.push(i);
    }
    const dupCount = {};
    todayNums.forEach(n => { dupCount[n] = (dupCount[n] || 0) + 1; });
    const dups = Object.entries(dupCount).filter(([, c]) => c > 1).map(([n, c]) => ({ orderNumber: n, count: c }));

    const ordersNoStatus = onTodayCreated.filter(o => !o.status || String(o.status).trim() === "");
    const ordersUnknownStatus = onTodayCreated.filter(o => o.status && !KNOWN.has(o.status));
    const softDeleted = onTodayCreated.filter(o => o.deleted === true || o.removed === true || o.archived === true);
    const multiStamp = onTodayCreated.filter(o => {
      const stamps = [o.readyAt, o.outOfStockAt, o.comingTomorrowAt].filter(Boolean);
      return stamps.length > 1;
    });

    const ready     = onTodayCreated.filter(o => o.status === STATUS.READY).length;
    const collected = onTodayCreated.filter(o => o.status === STATUS.COLLECTED).length;
    const oos       = onTodayCreated.filter(o => o.status === STATUS.OUT_OF_STOCK).length;
    const tomorrow  = onTodayCreated.filter(o => o.status === STATUS.COMING_TOMORROW).length;
    const incoming  = onTodayCreated.filter(o => o.status === STATUS.INCOMING).length;
    const sumByStatus = ready + collected + oos + tomorrow + incoming;

    const accounted = new Set([STATUS.READY, STATUS.COLLECTED, STATUS.OUT_OF_STOCK, STATUS.COMING_TOMORROW, STATUS.INCOMING, "display_request"]);
    const unaccounted = onTodayCreated.filter(o => !accounted.has(o.status));

    const returnsToday = filteredReturnsLog.filter(r => (r.timestamp||"").slice(0,10) === today).length;

    return {
      today,
      totalAll: filteredOrders.length,
      totalToday: onTodayCreated.length,
      byStatusAll, byStatusToday,
      minNum, maxNum, gaps, dups,
      ordersNoStatus, ordersUnknownStatus, softDeleted, multiStamp, unaccounted,
      ready, collected, oos, tomorrow, incoming, sumByStatus,
      diff: onTodayCreated.length - sumByStatus,
      returnsToday,
      netSales: (ready + collected) - returnsToday,
    };
  }, [filteredOrders, filteredReturnsLog]);


  // Build name → { photoUrl, photo } lookup for thumbnail display in every tab.
  // Also indexes by normalized name (lowercase, collapsed spaces, no spaces around
  // hyphens) so old order names that drifted from the catalog still resolve.
  const productPhotoMap = useMemo(() => {
    const normKey = s => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s*-\s*/g, '-');
    const map = {}, byId = {};
    products.forEach(p => {
      if (!p.name) return;
      const entry = { id: p.id, photoUrl: p.photoUrl || null, photo: p.photo || "", photoUpdatedAt: p.photoUpdatedAt, thumbAt: p.thumbAt };
      map[p.name] = entry;
      map[normKey(p.name)] = entry;
      if (p.id) byId[p.id] = entry;
    });
    map[PHOTO_MAP_BY_ID] = byId;
    return map;
  }, [products]);

  // Password gate removed — access is governed by the Insights role permission.
  const handleExit = () => { onExit(); };

  const TABS = [
    { key:"overview",         label:"Overview" },
    { key:"sales",            label:"Sales Summary" },
    { key:"search",           label:"Product Search" },
    { key:"oos",              label:"Out of Stock" },
    { key:"sizes",            label:"Size Popularity" },
    { key:"times",            label:"Busiest Times" },
    { key:"returns",          label:"Returns" },
    { key:"clothing-refills", label:"Clothing Refills" },
    { key:"depleted",         label:"Stock Depleted" },
    { key:"reorder",          label:"AI Reorder" },
  ];
  const tabKeys = TABS.map(t => t.key);

  const handleSwipe = (e) => {
    if (touchStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) < 50) return;
    const idx = tabKeys.indexOf(tab);
    if (dx < 0 && idx < tabKeys.length - 1) setTab(tabKeys[idx + 1]); // left → next
    if (dx > 0 && idx > 0)                  setTab(tabKeys[idx - 1]); // right → prev
  };/*@end useInsightsEngine*/
  return {
    isDesktop, tab, setTab, filterMode, setFilterMode, filterDate, setFilterDate, category, storeFilter, setStoreFilter, auditOpen, setAuditOpen,
    touchStartX, returnsLog, products, orders, filterStart, filterEnd, filterLabel, insightsSaDay, insightsAuthReady, logStart, log, logTotals,
    matchesStore, canSeeIns, insNet, filteredLog, allTimeEventCount, filteredReturnsLog, filteredOrders, audit, productPhotoMap, handleExit, TABS,
    tabKeys, handleSwipe,
  };
}

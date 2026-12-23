// ─── INSIGHTS (P26-insights): you.insights, you.insights.report, you.insights.audit ──
// Today's InsightsView (App.jsx) as three screens: the list of reports with the
// period and store, one report, and the Order Audit. All logic is the old code,
// lifted word for word (scripts/diag/newapp/lift/P26-insights.json):
//   useInsightsEngine     InsightsView: period, store, log window, audit, photo map (in hosts/P26-insights.jsx)
//   useInsightsDateEngine InsightsDatePicker: stepping the period
//   useInsight...Engine   each report's own sums, called only while that report is open, as the old tab was
// The drawing is in P26-insights-draw.jsx. Reads only what the old screen reads:
// the reports compute from what the host already holds; only the AI Reorder
// report opens its two listeners (insights/reorderPlan/status, /latest), while
// it is open, as today. analyzeReorderNeeds (PAID) runs only from its Run
// buttons, which only the owner sees (isSuperAdmin, inside the lifted code).
import React, { useMemo } from "react";
import { INSIGHT_ACTION, PHOTO_MAP_BY_ID, SHOP_LABELS, _normPhotoKey } from "../../engine/core";
import { useInsightsDateEngine } from "../../engine/insightsDate";
import { useInsightOverviewEngine } from "../../engine/insightsOverview";
import { useInsightSalesEngine } from "../../engine/insightsSales";
import { useInsightSearchEngine } from "../../engine/insightsSearch";
import { useInsightOosEngine } from "../../engine/insightsOos";
import { useInsightSizesEngine } from "../../engine/insightsSizes";
import { useInsightTimesEngine } from "../../engine/insightsTimes";
import { useInsightReturnsEngine } from "../../engine/insightsReturns";
import { useInsightClothingEngine } from "../../engine/insightsClothing";
import { useInsightDepletedEngine } from "../../engine/insightsDepleted";
import { useInsightReorderEngine } from "../../engine/insightsReorder";
import { insightsStoreOptions } from "../../utils/sectionRouting";
import { useRoot } from "../engine";
import { useInsights } from "../hosts/P26-insights";
import { Group, Menu, NavRow, Page, Row, SkeletonRows } from "../kit";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import {
  AuditView, ClothingView, Controls, DepletedView, OosView, OverviewView, PeriodStep, ReorderView, ReturnsView, SalesView, SearchView, SizesView, TimesView,
} from "./P26-insights-draw";
import { ProductPic } from "./shared";

const ICON = { overview: "chart", sales: "sum", search: "search", oos: "warning", sizes: "shoe", times: "clock", returns: "returns", "clothing-refills": "shirt", depleted: "box", reorder: "sparkle" };

/** The store choices, exactly as the old screen builds them (InsightsView, STORE_OPTS). */
const useStoreOptions = (E) => useMemo(() => (E ? insightsStoreOptions(E.insNet, E.canSeeIns, (s) => SHOP_LABELS[s] || s) : []), [E]);

/** Photos and words the reports share: the old ProductThumb's way of finding a product's photo, drawn with ProductPic. */
function useUi(E) {
  const app = useRoot();
  const byId = useMemo(() => new Map((app?.products || []).map((p) => [p.id, p])), [app?.products]);
  return useMemo(() => {
    const map = E?.productPhotoMap;
    const find = (name, productId) => {
      const norm = _normPhotoKey(name);
      return (productId != null ? map?.[PHOTO_MAP_BY_ID]?.[productId] : undefined) ?? map?.[name] ?? (norm ? map?.[norm] : undefined);
    };
    const pic = (name, productId, size) => { const e = find(name, productId); return <ProductPic product={e ? byId.get(e.id) || e : null} size={size} />; };
    return { pic, blank: (size) => <ProductPic product={null} size={size} />, actionLabel: (a) => INSIGHT_ACTION[a]?.label || a };
  }, [E?.productPhotoMap, byId]);   // eslint-disable-line react-hooks/exhaustive-deps
}

/** The period step, with the old picker's own navigate. */
function Period({ E }) {
  const { navigate } = useInsightsDateEngine({ mode: E.filterMode, setMode: E.setFilterMode, dateStr: E.filterDate, setDateStr: E.setFilterDate });
  return <PeriodStep E={E} navigate={navigate} />;
}

// ── you.insights: the list of reports ──
export function InsightsList() {
  const E = useInsights(), nav = useNav(), storeOptions = useStoreOptions(E);
  if (!E) return <Page title="Insights"><SkeletonRows n={8} photo={30} /></Page>;
  const open = (key) => { E.setTab(key); nav.push("you.insights.report"); };
  return (
    <Page title="Insights" under={<Controls E={E} storeOptions={storeOptions} />}>
      <Period E={E} />
      <Group footer={`${E.allTimeEventCount.toLocaleString()} entries`}>
        <NavRow to="you.insights.audit" icon="pulse" title="Order Audit" badge={E.audit.diff !== 0 ? `${E.audit.diff} unaccounted` : null} />
      </Group>
      <Group header="Reports" inset={58}>
        {E.TABS.map((t) => <Row key={t.key} icon={ICON[t.key] || "chart"} title={t.label} chevron data-to="you.insights.report" data-report={t.key} onClick={() => open(t.key)} />)}
      </Group>
    </Page>
  );
}

// ── you.insights.report: one report, the one the old screen would show (its remembered tab) ──
export function InsightsReport() {
  const E = useInsights(), nav = useNav(), storeOptions = useStoreOptions(E), ui = useUi(E);
  if (!E) return <Page title="Report" large={false}><SkeletonRows n={6} photo={44} /></Page>;
  const t = E.TABS.find((x) => x.key === E.tab) || E.TABS[0];
  const reorder = t.key === "reorder";
  const menu = <Menu label="Reports" icon="more" items={[
    ...E.TABS.map((x) => ({ key: x.key, text: x.key === t.key ? `${x.label}  ✓` : x.label, onClick: () => E.setTab(x.key) })),
    SCREENS["you.insights.audit"] && { key: "audit", text: "Order Audit", icon: "pulse", gap: true, onClick: () => nav.push("you.insights.audit") },
  ]} />;
  // Swipe sideways between reports, as on today's phone screen (handleSwipe is the old one). Not from the left
  // edge: that swipe goes back.
  const touch = { onTouchStart: (e) => { const x = e.touches[0].clientX; E.touchStartX.current = x > 26 ? x : null; }, onTouchEnd: E.handleSwipe };
  return (
    <Page title={t.label} trail={menu} under={reorder ? undefined : <Controls E={E} storeOptions={storeOptions} />}>
      {!reorder && <Period E={E} />}
      <div data-report={t.key} {...touch} style={{ paddingBottom: 24 }}>
        <Report key={t.key} k={t.key} E={E} ui={ui} />
      </div>
    </Page>
  );
}

/** One report: its own lifted hook, with exactly the props the old InsightsView gave that tab. */
function Report({ k, E, ui }) {
  if (k === "overview") return <Overview E={E} ui={ui} />;
  if (k === "sales") return <Sales E={E} ui={ui} />;
  if (k === "search") return <SearchReport E={E} ui={ui} />;
  if (k === "oos") return <Oos E={E} ui={ui} />;
  if (k === "sizes") return <Sizes E={E} />;
  if (k === "times") return <Times E={E} />;
  if (k === "returns") return <Returns E={E} ui={ui} />;
  if (k === "clothing-refills") return <Clothing E={E} ui={ui} />;
  if (k === "depleted") return <Depleted E={E} ui={ui} />;
  if (k === "reorder") return <Reorder E={E} ui={ui} />;
  return null;
}
function Overview({ E, ui }) {
  const R = useInsightOverviewEngine({ log: E.filteredLog, returnsLog: E.filteredReturnsLog, productPhotoMap: E.productPhotoMap, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, orders: E.filteredOrders, filterMode: E.filterMode, filterDate: E.filterDate, category: E.category });
  return <OverviewView R={R} E={E} ui={ui} />;
}
function Sales({ E, ui }) {
  const R = useInsightSalesEngine({ log: E.filteredLog, returnsLog: E.filteredReturnsLog, productPhotoMap: E.productPhotoMap, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, orders: E.filteredOrders, filterMode: E.filterMode, filterDate: E.filterDate, category: E.category });
  return <SalesView R={R} E={E} ui={ui} />;
}
function SearchReport({ E, ui }) {
  const R = useInsightSearchEngine({ log: E.filteredLog, productPhotoMap: E.productPhotoMap, filterStart: E.filterStart, filterEnd: E.filterEnd, category: E.category });
  return <SearchView R={R} ui={ui} />;
}
function Oos({ E, ui }) {
  const R = useInsightOosEngine({ log: E.filteredLog, returnsLog: E.filteredReturnsLog, productPhotoMap: E.productPhotoMap, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, category: E.category });
  return <OosView R={R} E={E} ui={ui} />;
}
function Sizes({ E }) {
  const R = useInsightSizesEngine({ log: E.filteredLog, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, category: E.category });
  return <SizesView R={R} E={E} />;
}
function Times({ E }) {
  const R = useInsightTimesEngine({ log: E.filteredLog, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, category: E.category });
  return <TimesView R={R} />;
}
function Returns({ E, ui }) {
  const R = useInsightReturnsEngine({ returnsLog: E.filteredReturnsLog, productPhotoMap: E.productPhotoMap, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, category: E.category });
  return <ReturnsView R={R} E={E} ui={ui} />;
}
function Clothing({ E, ui }) {
  const R = useInsightClothingEngine({ orders: E.filteredOrders, log: E.filteredLog, productPhotoMap: E.productPhotoMap, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, filterMode: E.filterMode, filterDate: E.filterDate });
  return <ClothingView R={R} E={E} ui={ui} />;
}
function Depleted({ E, ui }) {
  const R = useInsightDepletedEngine({ orders: E.filteredOrders, log: E.filteredLog, productPhotoMap: E.productPhotoMap, filterStart: E.filterStart, filterEnd: E.filterEnd, filterLabel: E.filterLabel, filterMode: E.filterMode, filterDate: E.filterDate });
  return <DepletedView R={R} E={E} ui={ui} />;
}
function Reorder({ E, ui }) {
  const R = useInsightReorderEngine({ productPhotoMap: E.productPhotoMap });
  return <ReorderView R={R} ui={ui} />;
}

// ── you.insights.audit: the Order Audit, for the store chosen on Insights ──
export function InsightsAudit() {
  const E = useInsights(), storeOptions = useStoreOptions(E);
  if (!E) return <Page title="Order Audit" large={false}><SkeletonRows n={8} photo={0} /></Page>;
  const store = storeOptions.find(([v]) => v === E.storeFilter)?.[1] || "All";
  return (
    <Page title="Order Audit" context={<div className="nx-t-fn nx-l2">{E.audit.today} · live snapshot · {store === "All" ? "all stores" : store}</div>}>
      <AuditView audit={E.audit} />
    </Page>
  );
}

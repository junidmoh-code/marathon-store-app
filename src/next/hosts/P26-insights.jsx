// ─── INSIGHTS, ONE ENGINE FOR THE THREE SCREENS (P26-insights) ──────────────
// The list of reports, one report and the Order Audit all show the same period,
// store, log window and audit, as the one old InsightsView did. So one host runs
// the lifted InsightsView logic (src/engine/insights.jsx, made by the lifter from
// scripts/diag/newapp/lift/P26-insights.json), and only while a you.insights
// screen is open in the tab in front: the log window, returns, products and
// orders are read then and not otherwise, as today.
// ordersHeld: the same value the old app hands InsightsView (App.jsx line ~17320).
import { createHost } from "../engine";
import { useInsightsEngine } from "../../engine/insights";

const insights = createHost(({ app, onExit }) => useInsightsEngine({ onExit, ordersHeld: app.ordersHeld }));
export const InsightsHost = insights.Host, useInsights = insights.use;

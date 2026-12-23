// P26-insights: Insights (A029 A110-A124). See screens/P26-insights.jsx.
import { screen } from "../lazy";

const insights = (name) => screen(() => import("../screens/P26-insights.jsx"), name);

export default {
  screens: {
    // Opens straight on the remembered report, as today; the Reports menu lists them all (one tap).
    "you.insights": insights("InsightsReport"),
    // The same screen opened on one report: { report: "reorder" } (e.g. a link from AI Studio to A029).
    "you.insights.report": insights("InsightsReport"),
    "you.insights.audit": insights("InsightsAudit"),
  },
  more: {
    "you.insights.report": { title: "Report", job: "One report.", card: "insights", role: "insights" },
    "you.insights.audit": { title: "Order Audit", job: "Check the orders for mistakes.", card: "insights", role: "insights" },
  },
  // One InsightsView engine for the three screens, only while one of them is open in the tab in front.
  hosts: [{ for: /^you\.insights/, Host: screen(() => import("../hosts/P26-insights.jsx"), "InsightsHost") }],
};

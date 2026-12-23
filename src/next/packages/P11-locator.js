// Package P11-locator (S145-REDESIGN): Stock Locator, Total Stock, Stock Audit.
import { screen } from "../lazy";

export default {
  screens: {
    "stock.locator": screen(() => import("../screens/P11-locator.jsx"), "StockLocator"),
    "stock.locator.product": screen(() => import("../screens/P11-locator.jsx"), "LocatorProduct"),
    "stock.totals": screen(() => import("../screens/P11-locator-totals.jsx"), "TotalStock"),
    "stock.audit": screen(() => import("../screens/P11-locator-audit.jsx"), "StockAudit"),
  },
  more: {
    "stock.locator.product": { title: "Product", job: "One product in every location, size by size.", card: "stock_locator", role: "stock_locator" },
  },
  // Today's lifted engines, each mounted only while one of its screens is in the Stock tab in front.
  hosts: [
    { for: /^stock\.locator/, Host: screen(() => import("../hosts/P11-locator.jsx"), "LocatorHost") },
    { for: /^stock\.totals$/, Host: screen(() => import("../hosts/P11-locator.jsx"), "TotalsHost") },
    { for: /^stock\.audit$/, Host: screen(() => import("../hosts/P11-locator.jsx"), "AuditHost") },
  ],
};

// P12-count: the hub count (stock.count), and the stock take and counted stock review of today's Stock console.
import { screen } from "../lazy";

export default {
  screens: {
    "stock.count": screen(() => import("../screens/P12-count.jsx"), "HubCount"),
    "stock.count.session": screen(() => import("../screens/P12-count-session.jsx"), "CountSessionScreen"),
    "stock.count.review": screen(() => import("../screens/P12-count-review.jsx"), "CountedReviewScreen"),
  },
  more: {
    // Card "stock_admin" (access.js: the Stock card AND stockRole admin) is exactly today's check: StockView shows its
    // Count and Counted tabs only to actorRole === "admin" (ADMIN_ONLY_TABS). The screens check it again themselves.
    "stock.count.session": { title: "Stock Take", job: "Count one place.", card: "stock_admin", role: "stock", tab: "count" },
    "stock.count.review": { title: "Counted Stock", job: "Look at the differences and post them.", card: "stock_admin", role: "stock", tab: "recount" },
  },
  hosts: [
    { for: /^stock\.count$/, Host: screen(() => import("../hosts/P12-count.jsx"), "HubCountHost") },
    { for: /^stock\.count\.session$/, Host: screen(() => import("../hosts/P12-count.jsx"), "CountSessionHost") },
    { for: /^stock\.count\.review$/, Host: screen(() => import("../hosts/P12-count.jsx"), "CountedReviewHost") },
  ],
};

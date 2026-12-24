// P15-health: Inventory Health, one check at a time, the Decision Queue's door, and Attention (S145-REDESIGN).
import { createElement } from "react";
import { screen } from "../lazy";

const file = () => import("../screens/P15-health.jsx");
export default {
  screens: {
    "stock.health": screen(file, "Health"),
    "stock.health.detail": screen(file, "HealthDetail"),
    "stock.decisions": screen(() => import("../screens/P15-health-decisions.jsx"), "Decisions"),
    "stock.attention": screen(() => import("../screens/P15-health-attention.jsx"), "Attention"),
  },
  more: {
    "stock.health.detail": { title: "Health Check", job: "One check and its lines.", card: "health", role: "health" },
    "stock.decisions": { title: "Decision Queue", job: "Products the engine has no target for.", card: "health", role: "health" },
  },
  hosts: [
    { for: /^stock\.health/, Host: screen(() => import("../hosts/P15-health.jsx"), "HealthHost") },
    { for: /^stock\.attention$/, Host: screen(() => import("../hosts/P15-health.jsx"), "AttentionHost") },
  ],
  // Attention's Refresh (today a word button): two arrows round, on the 24 grid like icons.jsx.
  icons: { refresh: createElement("path", { d: "M19.200 12a7.200 7.200 0 1 1-2.100-5.100M19.300 4.600v4h-4" }) },
};

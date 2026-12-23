// P07-restock: Restock (today's Source screen). Refill History
// (stock.restock.history) is built by a second builder; its screen line and host
// come here when it hands them over. stock.restock.sold is not added:
// ClothingSoldView is mounted nowhere in today's App.jsx (retired; see the hand-in).
import { screen } from "../lazy";

export default {
  screens: {
    "stock.restock": screen(() => import("../screens/P07-restock.jsx"), "Restock"),
  },
  hosts: [
    { for: /^stock\.restock$/, Host: screen(() => import("../hosts/P07-restock.jsx"), "RestockHost") },
  ],
};

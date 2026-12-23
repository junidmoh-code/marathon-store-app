// P07-restock: Restock (today's Source screen) and Refill History (its last tab
// today, built by the second P07 builder). stock.restock.sold is not added:
// ClothingSoldView is mounted nowhere in today's App.jsx (retired; see the hand-in).
import { screen } from "../lazy";

export default {
  screens: {
    "stock.restock": screen(() => import("../screens/P07-restock.jsx"), "Restock"),
    "stock.restock.history": screen(() => import("../screens/P07-restock-history.jsx"), "RefillHistory"),
  },
  hosts: [
    { for: /^stock\.restock$/, Host: screen(() => import("../hosts/P07-restock.jsx"), "RestockHost") },
    { for: /^stock\.restock\.history$/, Host: screen(() => import("../hosts/P07-restock-history.jsx"), "RefillHistoryHost") },
  ],
};

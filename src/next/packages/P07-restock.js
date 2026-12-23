// P07-restock: Restock (today's Source screen).
// stock.restock.history is not drawn: everything it shows is read inside
// RefillHistory.jsx, a guarded file. Its key opens that tab of today's app.
// stock.restock.sold is not added: ClothingSoldView is mounted nowhere in
// today's App.jsx (see the hand-in), so there is no job today to bring over.
import { screen } from "../lazy";

export default {
  screens: {
    "stock.restock": screen(() => import("../screens/P07-restock.jsx"), "Restock"),
  },
  hosts: [
    { for: /^stock\.restock$/, Host: screen(() => import("../hosts/P07-restock.jsx"), "SourceHost") },
  ],
};

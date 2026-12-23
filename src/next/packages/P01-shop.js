// P01-shop: Find by Label, and the Sale Re-tag List (for a shop, and for someone with no Shop area).
// Not drawn, on purpose: shop.stock and shop.refill.tracking. Refill mode, refill tracking and the shop
// stock panel were switched off by the owner; nobody can reach them in today's app (see the hand-in).
import { screen } from "../lazy";

const SaleRetag = screen(() => import("../screens/P01-shop.jsx"), "SaleRetag");
export default {
  screens: {
    "shop.label": screen(() => import("../screens/P01-shop.jsx"), "ShopLabel"),
    "shop.retag": SaleRetag,
    "you.retag": SaleRetag,
  },
  hosts: [],
};

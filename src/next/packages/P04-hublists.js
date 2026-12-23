// P04-hublists: a hub's clothing refills (open, history, one refill size by size) and display refills.
import { screen } from "../lazy";

export default {
  screens: {
    "orders.refills": screen(() => import("../screens/P04-hublists.jsx"), "ClothingRefills"),
    "orders.refills.detail": screen(() => import("../screens/P04-hublists.jsx"), "ClothingRefill"),
    "orders.display": screen(() => import("../screens/P04-hublists.jsx"), "DisplayRefills"),
  },
  more: {
    "orders.refills.detail": { title: "Clothing Refill", job: "One clothing refill, size by size.", card: "warehouse", role: "warehouse", tab: "clothing" },
  },
  hosts: [],
};

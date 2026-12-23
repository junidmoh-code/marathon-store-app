// Package P22-photos (S145-REDESIGN): AI Studio photos, Style Kit, AI Spend, Photo Replacement,
// Concrete Products and its All Products list, House Styles with the Concrete plates.
// New Arrivals (products.arrivals): drawn over the lifted useNewArrivalsEngine; opens in the current app until its writes pass.
import { screen } from "../lazy";

const host = (name) => screen(() => import("../hosts/P22-photos.jsx"), name);

export default {
  screens: {
    "products.photos": screen(() => import("../screens/P22-photos.jsx"), "PhotoStudio"),
    "products.settings.stylekit": screen(() => import("../screens/P22-photos-stylekit.jsx"), "StyleKit"),
    "products.settings.spend": screen(() => import("../screens/P22-photos-spend.jsx"), "AiSpend"),
    "products.photos.replace": screen(() => import("../screens/P22-photos-replace.jsx"), "PhotoReplacement"),
    "products.concrete": screen(() => import("../screens/P22-photos-concrete.jsx"), "ConcreteProducts"),
    "products.concrete.all": screen(() => import("../screens/P22-photos-concrete.jsx"), "ConcreteAllProducts"),
    "products.settings.styles": screen(() => import("../screens/P22-photos-styles.jsx"), "HouseStyles"),
    "products.arrivals": screen(() => import("../screens/P22-photos-arrivals.jsx"), "NewArrivals"),
  },
  more: {
    "products.concrete.all": { title: "All Products", job: "See which products are Concrete's.", card: "admin", role: "admin" },
    "products.settings.stylekit": { title: "Style Kit", job: "Backgrounds and examples for photos.", card: "ai_studio", role: "ai_studio" },
    "products.settings.spend": { title: "AI Spend", job: "What AI photos cost.", card: "ai_studio", role: "ai_studio" },
  },
  hosts: [
    { for: /^products\.photos$/, Host: host("ReviewHost") },
    { for: /^products\.settings\.stylekit$/, Host: host("StyleKitHost") },
    { for: /^products\.settings\.spend$/, Host: host("SpendHost") },
    { for: /^products\.photos\.replace$/, Host: host("ReplaceHost") },
    { for: /^products\.concrete$/, Host: host("ConcreteHost") },
    { for: /^products\.concrete\.all$/, Host: host("ConcreteAllHost") },
    { for: /^products\.settings\.styles$/, Host: host("StylesHost") },
  ],
};

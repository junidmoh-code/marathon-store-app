// P21-pricing (S145-REDESIGN): Missing Prices, Categories, Bulk Pricing, Specials, Marketing Lists, Categories and Sizes.
// Every engine runs in one host, mounted only while its screen is open in the tab in front.
import { screen } from "../lazy";

const host = (name) => screen(() => import("../hosts/P21-pricing.jsx"), name);

export default {
  screens: {
    "products.prices": screen(() => import("../screens/P21-pricing-prices.jsx"), "MissingPrices"),
    "products.categories": screen(() => import("../screens/P21-pricing-categories.jsx"), "Categories"),
    "products.pricing": screen(() => import("../screens/P21-pricing-bulk.jsx"), "BulkPricing"),
    "products.specials": screen(() => import("../screens/P21-pricing-specials.jsx"), "Specials"),
    "products.marketing": screen(() => import("../screens/P21-pricing-marketing.jsx"), "Marketing"),
    "products.settings.taxonomy": screen(() => import("../screens/P21-pricing-taxonomy.jsx"), "Taxonomy"),
  },
  more: {
    "products.settings.taxonomy": { title: "Categories and Sizes", job: "The lists every product uses.", card: "admin", role: "admin" },
  },
  hosts: [
    { for: /^products\.prices$/, Host: host("MissingPricesHost") },
    { for: /^products\.categories$/, Host: host("CategoriesHost") },
    { for: /^products\.pricing$/, Host: host("BulkPricingHost") },
    { for: /^products\.specials$/, Host: host("SpecialsHost") },
    { for: /^products\.marketing$/, Host: host("MarketingHost") },
    { for: /^products\.settings\.taxonomy$/, Host: host("TaxonomyHost") },
  ],
};

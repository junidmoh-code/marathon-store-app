// P19-catalogue: the product list, one product, and the AI name clean-up.
import { screen } from "../lazy";

export default {
  screens: {
    "products.list": screen(() => import("../screens/P19-catalogue.jsx"), "ProductList"),
    "products.detail": screen(() => import("../screens/P19-catalogue-detail.jsx"), "ProductDetail"),
    "products.names": screen(() => import("../screens/P19-catalogue-names.jsx"), "NameCleanup"),
  },
  more: {
    "products.detail": { title: "Product", job: "Everything about one product.", card: "admin", role: "admin" },
    "products.names": { title: "Name Clean-up", job: "Suggested names to approve.", card: "ai_studio", role: "ai_studio" },
  },
  hosts: [
    // ONE admin engine for P19's and P20's screens (products.add, .add.saving, .distribute included).
    // home too: tapping the Products tab while in Products goes back to its home; the engine (and its reads:
    // productSaveIssues, the insights log) stays up, as today's AdminView does while Admin is open.
    { for: /^products\.(home|list|detail|add|distribute)/, Host: screen(() => import("../hosts/P19-catalogue.jsx"), "AdminHost") },
    { for: /^products\.names$/, Host: screen(() => import("../hosts/P19-catalogue.jsx"), "NamesHost") },
  ],
};

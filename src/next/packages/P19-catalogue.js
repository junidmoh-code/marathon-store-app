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
    { for: /^products\.(list|detail)$/, Host: screen(() => import("../hosts/P19-catalogue.jsx"), "CatalogueHost") },
    { for: /^products\.names$/, Host: screen(() => import("../hosts/P19-catalogue.jsx"), "NamesHost") },
  ],
};

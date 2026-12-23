// P23-publish: the online shop. The list (Marathon and Concrete) and one product as the shop shows it.
import { screen } from "../lazy";

export default {
  screens: {
    "products.publish": screen(() => import("../screens/P23-publish.jsx"), "PublishList"),
    "products.publish.detail": screen(() => import("../screens/P23-publish-detail.jsx"), "PublishDetail"),
  },
  more: {
    "products.publish.detail": { title: "Online Product", job: "One product as the online shop shows it.", card: "shopify_publish", role: "shopify_publish" },
  },
  hosts: [{ for: /^products\.publish/, Host: screen(() => import("../hosts/P23-publish.jsx"), "PublishHost") }],
};

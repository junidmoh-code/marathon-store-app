import { screen } from "../lazy";

// The AdminView engine these screens share runs in P19's host (src/next/hosts/P19-catalogue.jsx,
// for /^products\.(list|detail|add|distribute)/): one copy. Share Out's own engine (Initial
// Distribution) runs in DistributeHost, only while products.distribute is open.
export default {
  screens: {
    "products.add": screen(() => import("../screens/P20-add.jsx"), "AddProduct"),
    "products.add.saving": screen(() => import("../screens/P20-add-saving.jsx"), "SavingScreen"),
    "products.distribute": screen(() => import("../screens/P20-add-distribute.jsx"), "DistributeScreen"),
  },
  more: {
    "products.add.saving": { title: "Still Saving", job: "New products on their way, and any that need you.", card: "admin", role: "admin" },
    "products.distribute": { title: "Share Out", job: "Send the first stock to the shops and hubs.", card: "admin", role: "admin" },
  },
  // beside: a second host on a screen P19's AdminHost also answers for (S145-REDESIGN allowed it, marked).
  hosts: [{ for: /^products\.distribute$/, beside: true, Host: screen(() => import("../hosts/P20-add-distribute.jsx"), "DistributeHost") }],
};

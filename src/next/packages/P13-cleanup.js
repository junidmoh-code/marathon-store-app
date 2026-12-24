// P13-cleanup: Duplicates, Merge Products and Hub Clean-up (docs/newapp/PACKAGES.md).
import { screen } from "../lazy";

export default {
  screens: {
    "stock.duplicates": screen(() => import("../screens/P13-cleanup-duplicates.jsx"), "DuplicateRecordsScreen"),
    "stock.duplicates.review": screen(() => import("../screens/P13-cleanup-duplicates.jsx"), "DuplicatesReviewScreen"),
    "stock.duplicates.merge": screen(() => import("../screens/P13-cleanup-merge.jsx"), "MergeScreen"),
    "stock.duplicates.admerge": screen(() => import("../screens/P13-cleanup-merge.jsx"), "MergeScreen"),
    "stock.cleanup": screen(() => import("../screens/P13-cleanup-hub.jsx"), "HubCleanupScreen"),
  },
  more: {
    // Hub Clean-up is the second segment of the Duplicates card today (DuplicatesHome.jsx, card hub_count).
    "stock.cleanup": { title: "Hub Clean-up", job: "Register displays, count, and clear leftovers.", card: "hub_count", role: "hub_sneaker_count" },
    // DuplicatesReview.jsx opens with the hub_count card today (the Duplicates card, DuplicatesHome.jsx).
    "stock.duplicates.review": { title: "Possible Duplicates", job: "Products the nightly check thinks are the same, to merge or dismiss.", card: "hub_count", role: "hub_sneaker_count" },
    "stock.duplicates.merge": { title: "Merge Products", job: "Join two records into one.", card: "hub_count", role: "hub_sneaker_count" },
    // The same Merge screen through today's other door: the Stock console's Duplicates tab, stock admins only.
    "stock.duplicates.admerge": { title: "Merge Products", job: "Join two duplicate records into one.", card: "stock_admin", role: "stock", tab: "duplicates" },
  },
  hosts: [
    { for: /^stock\.duplicates\.review$/, Host: screen(() => import("../hosts/P13-cleanup.jsx"), "ReviewHost") },
    { for: /^stock\.duplicates$/, Host: screen(() => import("../hosts/P13-cleanup.jsx"), "RecordsHost") },
    { for: /^stock\.cleanup$/, Host: screen(() => import("../hosts/P13-cleanup.jsx"), "CleanupHost") },
  ],
};

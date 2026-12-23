// P13-cleanup: Duplicates, Merge Products and Hub Clean-up (docs/newapp/PACKAGES.md).
import { screen } from "../lazy";

export default {
  screens: {
    "stock.duplicates": screen(() => import("../screens/P13-cleanup-duplicates.jsx"), "DuplicateRecordsScreen"),
    "stock.duplicates.review": screen(() => import("../screens/P13-cleanup-duplicates.jsx"), "DuplicatesReviewScreen"),
    "stock.duplicates.merge": screen(() => import("../screens/P13-cleanup-merge.jsx"), "MergeScreen"),
  },
  more: {
    // DuplicatesReview.jsx opens with the hub_count card today (the Duplicates card, DuplicatesHome.jsx).
    "stock.duplicates.review": { title: "Possible Duplicates", job: "Products the Mac mini thinks are the same, to merge or dismiss.", card: "hub_count", role: "hub_sneaker_count" },
    "stock.duplicates.merge": { title: "Merge Products", job: "Join two records into one.", card: "hub_count", role: "hub_sneaker_count" },
  },
  hosts: [
    { for: /^stock\.duplicates\.review$/, Host: screen(() => import("../hosts/P13-cleanup.jsx"), "ReviewHost") },
    { for: /^stock\.duplicates$/, Host: screen(() => import("../hosts/P13-cleanup.jsx"), "RecordsHost") },
    { for: /^stock\.cleanup$/, Host: screen(() => import("../hosts/P13-cleanup.jsx"), "CleanupHost") },
  ],
};

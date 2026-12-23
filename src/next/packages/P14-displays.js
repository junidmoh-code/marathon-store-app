// P14-displays: Display Registration (the wall walk), its Labels page, and Display Records (admins).
import { screen } from "../lazy";

const host = (name) => screen(() => import("../hosts/P14-displays.jsx"), name);

export default {
  screens: {
    "stock.displays": screen(() => import("../screens/P14-displays.jsx"), "DisplayWall"),
    "stock.displays.records": screen(() => import("../screens/P14-displays-records.jsx"), "DisplayRecords"),
    "stock.displays.labels": screen(() => import("../screens/P14-displays-labels.jsx"), "DisplayLabels"),
  },
  more: {
    "stock.displays.records": { title: "Display Records", job: "Records that the shop floor contradicts.", card: "stock", role: "stock" },
    "stock.displays.labels": { title: "Display Labels", job: "Print the labels for registered displays.", card: "display_registration", role: "display_registration" },
  },
  hosts: [
    { for: /^stock\.displays$/, Host: host("WallHost") },
    { for: /^stock\.displays\.records$/, Host: host("RecordsHost") },
    { for: /^stock\.displays\.labels$/, Host: host("LabelsHost") },
  ],
};

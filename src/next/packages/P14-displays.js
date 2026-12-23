// P14-displays: Display Registration (the wall walk), its Labels page, and Display Records (admins).
import { screen } from "../lazy";

// BUTTONS THAT WRITE (Junid, 22:55): off, with "Not tested yet" beside them, until the same-writes job AND the review
// have passed; then that job is set to true here. window.__qa exists only in the made-up test build (signal-studio).
export const TESTED = { register: false, request: false, close: false, print: false, retire: false, labels: false };
export const writesOn = (job) => TESTED[job] === true || (typeof window !== "undefined" && !!window.__qa);
export const NOT_TESTED = "Not tested yet";

const host =(name) => screen(() => import("../hosts/P14-displays.jsx"), name);

export default {
  screens: {
    "stock.displays": screen(() => import("../screens/P14-displays.jsx"), "DisplayWall"),
    "stock.displays.records": screen(() => import("../screens/P14-displays-records.jsx"), "DisplayRecords"),
    "stock.displays.labels": screen(() => import("../screens/P14-displays-labels.jsx"), "DisplayLabels"),
  },
  more: {
    // stock.displays.records is in the registry since 23 Dec (card stock_admin, tab displayrecs).
    "stock.displays.labels": { title: "Display Labels", job: "Print the labels for registered displays.", card: "display_registration", role: "display_registration" },
  },
  hosts: [
    { for: /^stock\.displays$/, Host: host("WallHost") },
    { for: /^stock\.displays\.records$/, Host: host("RecordsHost") },
    { for: /^stock\.displays\.labels$/, Host: host("LabelsHost") },
  ],
};

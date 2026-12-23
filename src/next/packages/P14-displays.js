// P14-displays: Display Registration (the wall walk), its Labels page, and Display Records (admins).
import { screen } from "../lazy";

import { writeSwitch } from "../writes";

// BUTTONS THAT WRITE (the one switch, src/next/writes.js): off with "Not tested yet" until the job's same-writes test AND
// review have passed. Jobs: register, request, close, print, retire, labels, outboxSend (opening the wall sends the
// device outbox, so until it passes the wall is not opened here: "Open in the Current App"). Nothing has passed yet.
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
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

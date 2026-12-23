// Display Checks: Today, Availability and Analytics as segments of one screen; Settings as its own screen.
import { screen } from "../lazy";

export default {
  screens: {
    "shop.checks": screen(() => import("../screens/P02-displaychecks.jsx"), "DisplayChecks"),
    // "shop.checks.settings" comes back here, pointing at ../screens/P02-displaychecks-settings.jsx ("DisplayChecksSettings"),
    // once the settings helper's file is on the branch. Until then the key opens the "not built yet" page.
  },
  more: {
    "shop.checks.settings": { title: "Display Check Settings", job: "Which shops check displays, when, and who.", card: "display_checks", role: "display_checks" },
  },
  hosts: [{ for: /^shop\.checks/, Host: screen(() => import("../hosts/P02-displaychecks.jsx"), "DisplayChecksHost") }],
};

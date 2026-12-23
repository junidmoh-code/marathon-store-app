// P25-team: staff accounts, device codes and order alerts (Manage). The logic is today's own, lifted word for word
// out of UserManagement.jsx, DeviceCodesCard.jsx and PushAssignmentsCard.jsx (scripts/diag/newapp/lift/P25-team.json).
import { screen } from "../lazy";

const team = () => import("../screens/P25-team.jsx");
const hosts = () => import("../hosts/P25-team.jsx");

export default {
  screens: {
    "you.team": screen(team, "Team"),
    "you.team.person": screen(team, "TeamPerson"),
    "you.devices": screen(() => import("../screens/P25-team-devices.jsx"), "DeviceCodes"),
    "you.alerts": screen(() => import("../screens/P25-team-alerts.jsx"), "OrderAlerts"),
  },
  more: {
    "you.team.person": { title: "Person", job: "What one person may open and do.", card: "user_mgmt", hash: "#admin/users" },
  },
  hosts: [
    // One /users subscription for the list and the person, as today (one component held both).
    { for: /^you\.team/, Host: screen(hosts, "TeamHost") },
    { for: /^you\.devices$/, Host: screen(hosts, "DeviceCodesHost") },
    { for: /^you\.alerts$/, Host: screen(hosts, "OrderAlertsHost") },
  ],
};

// P27-customers: Customers and Group Broadcast (A005-A010 A130-A132). See screens/P27-customers.jsx.
import { screen } from "../lazy";

const draw = (name) => screen(() => import("../screens/P27-customers.jsx"), name);

export default {
  screens: {
    "you.customers": draw("Customers"),
    "you.customers.detail": draw("CustomerDetail"),
    "you.broadcast": draw("GroupBroadcast"),
  },
  more: {
    "you.customers.detail": { title: "Customer", job: "One customer's orders.", card: "customers", role: "customers_db" },
  },
  // One CustomersView engine for the list and the customer, one BroadcastGroupsView engine for Group Broadcast;
  // each only while one of its screens is open in the tab in front.
  hosts: [
    { for: /^you\.customers/, Host: screen(() => import("../hosts/P27-customers.jsx"), "CustomersHost") },
    { for: /^you\.broadcast$/, Host: screen(() => import("../hosts/P27-customers.jsx"), "BroadcastHost") },
  ],
};

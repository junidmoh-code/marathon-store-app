// P05-layby: a hub's layby parcels, Hub 3's Marathon pulls, and the Concrete requests of Hub 1 / Hub 2.
import { screen } from "../lazy";

const S = (name) => screen(() => import("../screens/P05-layby.jsx"), name);
const H = (name) => screen(() => import("../hosts/P05-layby.jsx"), name);

export default {
  screens: {
    "orders.layby": S("Layby"),
    "orders.layby.scan": S("LaybyScan"),
    "orders.pulls": S("Pulls"),
    "orders.concrete": S("Concrete"),
  },
  more: {
    "orders.layby.scan": { title: "Scan a Parcel", job: "Read the code on a layby parcel.", card: "warehouse", role: "warehouse", tab: "layby" },
  },
  hosts: [
    { for: /^orders\.layby/, Host: H("LaybyHost") },
    { for: /^orders\.pulls$/, Host: H("PullsHost") },
    { for: /^orders\.concrete$/, Host: H("ConcreteHost") },
  ],
};

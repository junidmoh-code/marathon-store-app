// P06-track: Track an Order, and Returns (orders.returns). Returns has no card (its home card was taken off on
// 29 Jul 2026): it opens only on a device whose saved role is "returns", for a person with its permission, as today
// (screens/P06-returns-gate.js, asked by App.jsx where it opens and where it prunes). It is read-only: its one write,
// submitReturn, has no button today.
import { screen } from "../lazy";

export default {
  screens: {
    "orders.track": screen(() => import("../screens/P06-track.jsx"), "TrackOrder"),
    "orders.returns": screen(() => import("../screens/P06-returns.jsx"), "ReturnsScreen"),
  },
  hosts: [{ for: /^orders\.track$/, Host: screen(() => import("../hosts/P06-track.jsx"), "TrackHost") }],
};

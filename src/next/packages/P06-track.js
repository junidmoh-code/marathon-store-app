// P06-track: Track an Order. Returns (orders.returns) is not drawn on purpose: nobody can open it today
// (its home card and stat were taken off on 29 Jul 2026, no address or alert leads to it, and its one write,
// submitReturn, has no button). access.js gives no one its card "returns", so the new app opens it for nobody.
import { screen } from "../lazy";

export default {
  screens: {
    "orders.track": screen(() => import("../screens/P06-track.jsx"), "TrackOrder"),
  },
  hosts: [{ for: /^orders\.track$/, Host: screen(() => import("../hosts/P06-track.jsx"), "TrackHost") }],
};

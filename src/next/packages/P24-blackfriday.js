// P24 BLACK FRIDAY: Junid's Black Friday card and the sale candidates card (owner only, as today).
import { screen } from "../lazy";

export default {
  screens: {
    "products.bf": screen(() => import("../screens/P24-blackfriday.jsx"), "BlackFriday"),
    "products.bf.candidates": screen(() => import("../screens/P24-blackfriday-candidates.jsx"), "BfCandidates"),
  },
  hosts: [
    { for: /^products\.bf$/, Host: screen(() => import("../hosts/P24-blackfriday.jsx"), "BlackFridayHost") },
    { for: /^products\.bf\.candidates$/, Host: screen(() => import("../hosts/P24-blackfriday.jsx"), "BfCandidatesHost") },
  ],
};

// P29-cards: Card Machines (capture), Card Terminals (owner settings) and Cost Watch
// (lines A152 C196 C197 C223-C226 C229-C231).
import { screen } from "../lazy";

export default {
  screens: {
    "you.cards": screen(() => import("../screens/P29-cards.jsx"), "CardMachines"),
    "you.cards.terminals": screen(() => import("../screens/P29-cards-terminals.jsx"), "CardTerminals"),
    "you.cost": screen(() => import("../screens/P29-cards-cost.jsx"), "CostWatch"),
  },
  more: {
    "you.cards.terminals": { title: "Card Terminals", job: "Which machine stands where.", card: "card_recon", role: "card_recon" },
  },
  hosts: [
    { for: /^you\.cards(\.terminals)?$/, Host: screen(() => import("../hosts/P29-cards.jsx"), "CardsHost") },
    { for: /^you\.cards\.terminals$/, Host: screen(() => import("../hosts/P29-cards.jsx"), "TerminalsHost") },
    { for: /^you\.cost$/, Host: screen(() => import("../hosts/P29-cards.jsx"), "CostHost") },
  ],
};

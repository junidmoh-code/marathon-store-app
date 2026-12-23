// P03-cardslip: Card Slip, a till's daily card slip (lines C227, C228).
import { screen } from "../lazy";

export default {
  screens: {
    "shop.cardslip": screen(() => import("../screens/P03-cardslip.jsx"), "CardSlip"),
  },
  hosts: [{ for: /^shop\.cardslip$/, Host: screen(() => import("../hosts/P03-cardslip.jsx"), "CardSlipHost") }],
};

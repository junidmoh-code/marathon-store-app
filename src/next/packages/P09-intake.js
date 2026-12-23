// P09-intake: Introduce Products (stock.introduce), and the intake pop-up.
// The pop-up is no screen and has no registry row: it is IntakeSheet in ../screens/P09-intake-sheet.jsx,
// with the same props as today's IntakeRefillSheet (none). src/next/App.jsx shows it in that one's place.
import { screen } from "../lazy";

export default {
  screens: {
    "stock.introduce": screen(() => import("../screens/P09-intake.jsx"), "IntroduceProducts"),
  },
  more: {
    "stock.introduce": { title: "Introduce Products", job: "Start stock for products that exist but were never placed.", card: "health", role: "health" },
  },
  hosts: [{ for: /^stock\.introduce$/, Host: screen(() => import("../hosts/P09-intake-introduce.jsx"), "IntroduceHost") }],
};

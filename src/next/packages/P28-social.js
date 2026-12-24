// P28-social: the social queue, album, generator and style library; the policy as its own screen.
import { screen } from "../lazy";
export default {
  screens: {
    "you.social": screen(() => import("../screens/P28-social.jsx"), "SocialScreen"),
    "you.social.settings": screen(() => import("../screens/P28-social.jsx"), "SocialSettings"),
  },
  more: {
    "you.social.settings": { title: "Social Settings", job: "When and what may be posted.", card: "social", role: "social" },
  },
  hosts: [],
};

import { createRoot } from "react-dom/client";
import "../../src/appShell.css";
import "../../src/styles/fonts.css";
import "../../src/styles/sky.css";
import "../../src/styles/sky-theme.css";
import "../../src/styles/identity.css";
import "../../src/styles/skin-night.css";
import SignUpLook from "../../src/signup/SignUpLook.jsx";

createRoot(document.getElementById("root")).render(<SignUpLook />);

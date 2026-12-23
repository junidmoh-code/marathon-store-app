// The NEW app and today's app side by side, on made-up data only (every firebase
// entry point is the fake one in ../signal-studio). For tests and pictures; never deployed.
//   QA_OUT=<new folder> npx vite build --config scripts/diag/newapp/vite.qa.mjs
import { fileURLToPath } from "node:url";
import base from "../signal-studio/vite.config.mjs";
const at = (f) => fileURLToPath(new URL(`../../../${f}`, import.meta.url));
export default { ...base, build: { ...base.build, rollupOptions: { input: { index: at("index.html"), new: at("new.html") } } } };

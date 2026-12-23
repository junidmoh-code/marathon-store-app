// The NEW app and today's app side by side, on made-up data only (every firebase
// entry point is the fake one in ../signal-studio). For tests and pictures; never deployed.
//   QA_OUT=<new folder> npx vite build --config scripts/diag/newapp/vite.qa.mjs
// Also the catalogue of the shared parts: /scripts/diag/newapp/parts.html
// PARTS_EDITS=1 builds with the changes listed in parts.edits.mjs, without touching the files.
import { fileURLToPath } from "node:url";
import base from "../signal-studio/vite.config.mjs";
import { editsPlugin } from "./parts.edits.mjs";
import { keysPlugin } from "./keys.plugin.mjs";   // says which write key a job presses, in this build only
const at = (f) => fileURLToPath(new URL(`../../../${f}`, import.meta.url));
export default { ...base, define: { ...base.define, __MADE_UP_DATA__: "true" }, plugins: [keysPlugin(), ...base.plugins, ...(process.env.PARTS_EDITS ? [editsPlugin()] : [])], build: { ...base.build, rollupOptions: { input: { index: at("index.html"), new: at("new.html"), parts: at("scripts/diag/newapp/parts.html") } } } };

// The working sign-up, on made-up data only: the whole app with fake firebase (../signal-studio), the switch on, and the
// server's own core.mjs running in the page with a stand-in for the database and for WhatsApp. Never deployed.
//   QA_OUT=<folder> npx vite build --config scripts/diag/signup/vite.config.mjs      then open /?as=none
import { fileURLToPath } from "node:url";
import base from "../signal-studio/vite.config.mjs";

const mine = fileURLToPath(new URL("./functions.js", import.meta.url));
const on = { name: "signup-on", enforce: "pre", transform(code, id) {
  if (!id.split("?")[0].endsWith("/src/signup/switch.js")) return null;
  const out = code.replace("SIGNUP_ON = false", "SIGNUP_ON = true");
  if (out === code) throw new Error("the sign-up switch was not found");
  return { code: out, map: null };
} };
export default { ...base, plugins: [on, ...base.plugins], resolve: { alias: [{ find: "firebase/functions", replacement: mine }, ...base.resolve.alias.filter((a) => a.find !== "firebase/functions")] } };

// The made-up-data build (vite.qa.mjs), but with the switches of screens/lead-frame-banners.jsx as they are on live data:
// only what stands in its PASSED is on. For pictures of today's away banner and question over the new app. Never deployed.
//   QA_OUT=<new folder> vite build <checkout> --config <checkout>/scripts/diag/newapp/lead-frame.live.vite.mjs
import qa from "./vite.qa.mjs";
const FILE = /\/src\/next\/screens\/lead-frame-banners\.jsx$/, A = "writeSwitch(PASSED)";
const live = { name: "lead-frame-live-switches", enforce: "pre", transform(code, id) { if (!FILE.test(id.split("?")[0])) return null; if (code.split(A).length !== 2) this.error("the switch has moved"); return { code: code.replace(A, "writeSwitch(PASSED, false)"), map: null }; } };
export default { ...qa, plugins: [live, ...qa.plugins] };

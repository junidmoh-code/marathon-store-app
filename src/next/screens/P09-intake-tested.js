// P09-intake: which buttons that write are switched on (Junid, 23 Dec 22:55). On the preview (live data) a
// button goes on only after its same-writes test (scripts/diag/newapp/writes/P09-intake.mjs) AND its review have
// passed: then its flag here is set true. Until then it shows switched off with "Not tested yet". The test build
// runs on made-up data and is told apart at BUILD time: scripts/diag/signal-studio/vite.config.mjs (used by
// scripts/diag/newapp/vite.qa.mjs) defines __BUILD_VERSION__ as "qa.0"; the preview and production builds
// (vite.config.js, vite.next.config.mjs) define it as "<git sha>.<time>". Nothing on the page can switch it.
// The intake pop-up has no flag here: it is shown only once src/next/App.jsx swaps it in, which is that same gate.
export const TESTED = {
  introduce: false,   // "Introduce N Products to the Engine": writes target rows through migrateToEngine
};
/* global __BUILD_VERSION__ */
const QA_BUILD = typeof __BUILD_VERSION__ !== "undefined" && __BUILD_VERSION__ === "qa.0";
export const writesOn = (job) => TESTED[job] === true || QA_BUILD;

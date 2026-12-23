// P09-intake: which buttons that write are switched on (Junid, 23 Dec 22:55). On the preview (live data) a
// button goes on only after its same-writes test (scripts/diag/newapp/writes/P09-intake.mjs) AND its review have
// passed: then its flag here is set true. Until then it shows switched off with "Not tested yet". The test build
// runs on made-up data (window.__qa is its fake database), so there the buttons are on and the tests can press them.
// The intake pop-up has no flag here: it is shown only once src/next/App.jsx swaps it in, which is that same gate.
export const TESTED = {
  introduce: false,   // "Introduce N Products to the Engine": writes target rows through migrateToEngine
};
export const writesOn = (job) => TESTED[job] === true || (typeof window !== "undefined" && !!window.__qa);

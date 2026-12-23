// P09-intake: which buttons that write are switched on (Junid, 23 Dec 22:55). A button goes on only after its
// same-writes test (scripts/diag/newapp/writes/P09-intake.mjs) AND its review have passed; until then it shows
// switched off with "Not tested yet". The intake pop-up has no switch here: it is shown only once the lead swaps
// it into src/next/App.jsx, which is that same gate.
export const TESTED = {
  introduce: false,   // "Introduce N Products to the Engine": writes target rows through migrateToEngine
};

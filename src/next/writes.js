// ─── MAY THIS BUTTON WRITE? (S145-REDESIGN) ──────────────────────────────────
// The preview works on the shop's live data. A button that writes stays off,
// with "Not tested yet" beside it, until its same-writes test AND its review
// have passed. This is the ONE switch; no package makes its own.
//
//   const PASSED = {};                      // "receive": true  only with a named passed test and review
//   const mayWrite = writeSwitch(PASSED);
//   <Button disabled={!mayWrite("receive")} … />   and the handler itself starts with  if (!mayWrite("receive")) return;
//
// __MADE_UP_DATA__ is put in by the build, not read from the page, so nothing on
// a phone can turn it on. Only scripts/diag/newapp/vite.qa.mjs says true, and that
// build has the fake database in place of Firebase. vite.next.config.mjs says
// false and refuses to finish if the mark below is in its files.
/* global __MADE_UP_DATA__ */
export const MADE_UP = typeof __MADE_UP_DATA__ !== "undefined" && __MADE_UP_DATA__ === true;
if (MADE_UP) globalThis.__madeUpBuild = "S145-MADE-UP-DATA-BUILD";

export const writeSwitch = (passed, madeUp = MADE_UP) => (job) => madeUp === true || (Object.hasOwn(passed, job) && passed[job] === true);

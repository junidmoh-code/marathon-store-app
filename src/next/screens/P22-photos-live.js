// Which P22 screens may save (S145-REDESIGN, Junid 23 Dec 22:55): a screen that writes keeps its saving buttons
// off, saying "Not tested yet", until its same-writes test (scripts/diag/newapp/writes/P22-photos.mjs) AND its
// review have passed. A key goes in TESTED only with the run and the review that proved it named in the commit.
export const TESTED = new Set([]);
export const NOT_TESTED = "Not tested yet";
// The made-up-data build (scripts/diag/newapp/vite.qa.mjs, version "qa.0") has only the fake firebase, so nothing
// there reaches the shop or a paid service: its buttons are on, which is how the same-writes test can press them.
// The preview and the real app are built with a real version and keep untested buttons off.
const QA = typeof __BUILD_VERSION__ === "string" && __BUILD_VERSION__ === "qa.0";
/** true when this screen's saves may be pressed. */
export const live = (key) => QA || TESTED.has(key);

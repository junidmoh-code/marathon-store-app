// Which P22 screens may save (S145-REDESIGN, lead's rule of 23 Dec): a screen that writes keeps its saving buttons
// off, saying "Not tested yet", until its same-writes test (scripts/diag/newapp/writes/P22-photos.mjs) has passed.
// A key goes in here only with the run that proved it named in the commit.
export const TESTED = new Set([]);
export const NOT_TESTED = "Not tested yet";
/** true when this screen's saves have been proven the same as today's. */
export const live = (key) => TESTED.has(key);

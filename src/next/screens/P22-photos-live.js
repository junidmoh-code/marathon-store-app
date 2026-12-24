// Which P22 buttons may save (S145-REDESIGN): the ONE write switch, src/next/writes.js. A button that writes stays off,
// saying "Not tested yet", until its same-writes job (scripts/diag/newapp/writes/P22-photos.mjs) AND its review have
// passed. Only then does its key go in PASSED, as `"photos.approve": true`, with the run and the review named in the
// commit. One key per write job. The made-up-data build (scripts/diag/newapp/vite.qa.mjs) turns all on by itself.
import { createElement } from "react";
import { writeSwitch } from "../writes";

const PASSED = {
  "photos.approve": true,   // P22-photos/photo studio: approve the first photo | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P22.tsv)
  "photos.keep-angle": true,   // P22-photos/photo studio: keep the first photo as an extra angle | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P22.tsv)
  "photos.reject": true,   // P22-photos/photo studio: reject the first photo | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P22.tsv)
  "replace.keep": true,   // P22-photos/photo replacement: use the current photo | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P22.tsv)
};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";
/** A handler that writes: does nothing while its job may not write, so Enter or a double tap cannot get round it. */
export const gate = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn?.(...a); };
/** true when any of these jobs is still off (for the one "Not tested yet" line at the top of a screen). */
export const anyOff = (...jobs) => jobs.some((j) => !mayWrite(j));
/** "Not tested yet", drawn beside a writing button while its job is off (as P19/P21 do); nothing once it may write. */
export const Untested = ({ job }) => (mayWrite(job) ? null : createElement("span", { className: "nx-t-fn nx-l2", "data-untested": job }, NOT_TESTED));
/** The same words for a kit Row's `sub` (or a button's own label), or undefined once the job may write. */
export const untested = (job) => (mayWrite(job) ? undefined : NOT_TESTED);

// Every P22 write job, one key each. The first four have a same-writes job in scripts/diag/newapp/writes/P22-photos.mjs.
export const JOBS = [
  "photos.approve", "photos.reject", "photos.keep-angle", "replace.keep",
  "photos.generate", "photos.regenerate", "photos.approve-all", "photos.remove-extra", "photos.box-photo",
  "replace.photo",
  "concrete.flip", "concrete.confirm-brand", "concrete.all",
  "stylekit.subkit-add", "stylekit.subkit-delete", "stylekit.category", "stylekit.refs-add", "stylekit.ref-toggle", "stylekit.ref-delete",
  "stylekit.ref-kind", "stylekit.ref-move", "stylekit.product", "stylekit.prompt-save", "stylekit.prompt-reset",
  "styles.upload", "styles.note", "styles.delete",
  "plates.make", "plates.upload", "plates.approve", "plates.test", "plates.discard",
  "housestyle.refs-add", "housestyle.ref-delete", "housestyle.prompt-save", "housestyle.generate", "housestyle.approve", "housestyle.reject",
  // The stages sheet's Generate when New Arrivals opens it (StageSheet job="arrivals.generate"); passes here and in P22-photos-arrivals.jsx together.
  "arrivals.generate",
];

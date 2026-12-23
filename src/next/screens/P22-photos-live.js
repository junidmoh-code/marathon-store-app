// Which P22 buttons may save (S145-REDESIGN): the ONE write switch, src/next/writes.js. A button that writes stays off,
// saying "Not tested yet", until its same-writes job (scripts/diag/newapp/writes/P22-photos.mjs) AND its review have
// passed. Only then does its key go in PASSED, as `"photos.approve": true`, with the run and the review named in the
// commit. One key per write job. The made-up-data build (scripts/diag/newapp/vite.qa.mjs) turns all on by itself.
import { writeSwitch } from "../writes";

const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";
/** A handler that writes: does nothing while its job may not write, so Enter or a double tap cannot get round it. */
export const gate = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn?.(...a); };
/** true when any of these jobs is still off (for the one "Not tested yet" line at the top of a screen). */
export const anyOff = (...jobs) => jobs.some((j) => !mayWrite(j));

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
];

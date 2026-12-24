// P09-intake: which write jobs may write (the one write switch, src/next/writes.js). On the preview (live data)
// a job goes on only with a named passed same-writes test (scripts/diag/newapp/writes/P09-intake.mjs) AND its
// review: then its key is set true here. Until then its button is off, with "Not tested yet" beside it, and its
// handler returns at once. One key per write job:
//   introduce   Introduce Products: "Introduce N Products to the Engine" (migrateToEngine)
//   choose      intake pop-up: Marathon / Trophy, Hub 1 / Hub 2 (intakeAutoSolveChoose)
//   confirm     intake pop-up: Taken, Finish <place> (intakeAutoSolveConfirm)
//   cancel      intake pop-up: Yes, Cancel <place> (intakeAutoSolveCancel)
//   leave       intake pop-up: Can't Finish, Leave It for the Owner (record write "left")
//   putback-ok  intake pop-up: OK on the put-back notice (record write "putBackAck")
//   notice-ok   intake pop-up: OK on "Nothing to Move" (record write "noticeAck", makeAckNotice)
import { writeSwitch } from "../writes";

// Each key: its same-writes jobs (scripts/diag/newapp/writes/P09-intake.mjs), the run and the review that passed them.
// The six pop-up keys (choose, confirm, cancel, leave, putback-ok, notice-ok) stay off: the pop-up is for a product this
// device has just saved, and Add Product cannot save in the new app yet. They go on together with intakePopup in
// src/next/App.jsx (S145-REDESIGN, 24 Dec).
export const PASSED = {
  introduce: true,    // introduce: open the list, apply (owner, stock admin), warehouse admin only; self-check not applied. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760 (batch 4 decides)
};
export const mayWrite = writeSwitch(PASSED);

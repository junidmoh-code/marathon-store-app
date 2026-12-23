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

export const PASSED = {};
export const mayWrite = writeSwitch(PASSED);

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
// intakePopup (the frame's key, src/next/App.jsx) goes on with these six or not at all; it lives in App.jsx, not here.
export const PASSED = {
  choose: true,       // intake: choose Marathon / Trophy / Hub 2, warehouse + hub staff choose Trophy, one tap saves nothing; self-checks another shop, another hub. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760
  confirm: true,      // intake: size taken, two sizes taken, finish a shop step, warehouse size taken / finish, hub staff finish; self-check another size taken. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760
  cancel: true,       // intake: cancel a step yes / back, warehouse cancel yes; self-check the other step cancelled. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760
  leave: true,        // intake: leave it for the owner, after a refusal; self-check refused and not left. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760
  "putback-ok": true, // intake: put-back notice OK, warehouse + hub staff; self-check not acknowledged. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760
  "notice-ok": true,  // intake: nothing-to-move notice OK, warehouse + hub staff + stock admin; self-check not acknowledged. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760
  introduce: true,    // introduce: open the list, apply (owner, stock admin), warehouse admin only; self-check not applied. S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B; review PASS a05064390a48d5760 (batch 4 decides)
};
export const mayWrite = writeSwitch(PASSED);

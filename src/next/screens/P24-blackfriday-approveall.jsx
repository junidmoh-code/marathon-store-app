// ─── P24 BLACK FRIDAY: "APPROVE ALL 30+" (products.bf, To review tab) (S145-REDESIGN) ──────────────────────────
// The old card's button (BlackFridayScreen.jsx, block "30+ on hand"): shown on To review while any 30+ product waits,
// "Approve all 30+ (n)", off while the card is busy. Its tap is the old closure, lifted word for word by S145L as
// `makeApproveBig` (BlackFridayScreen.engine.jsx, branch newapp/lift-P24). Everything of the old flow stays in that
// closure: every 30+ product is loaded first, or nothing is approved and the note says "Not every 30+ product could be
// loaded — nothing approved. Tap again."; then one approveBig call, the list reloads, each product settles
// "Approved ✓" and the undo line "Approved n with 30+" can put every one back.
// The old flow has no confirmation dialog of its own: the undo line is its safety. None is added here.
//
// THE LIFT: until makeApproveBig is on the P24 branch, the host passes nothing and the row says "Not ready yet".
// The host wires it as <ApproveAll30 E={E} lift={makeApproveBig} />. This file never imports it, so it builds
// with or without the lift.
// THE WRITE: off with "Not tested yet" until the job "approve-all" has its same-writes test and review (src/next/writes.js).
// Nothing here runs on opening, leaving or ticking: no effect, no read, no write. Only the tap, when allowed.
import React from "react";
import { Row } from "../kit";
import { writeSwitch } from "../writes";

const PASSED = {};
const mayWrite = writeSwitch(PASSED);
export const JOB = "approve-all";
export const NOT_TESTED = "Not tested yet";
export const NOT_READY = "Not ready yet";

/** The values the lifted closure takes, by the old card's own names (all from the P24 host's engine). */
const LIFT_ARGS = ["ensureAll", "setNote", "mainRef", "d", "run", "api", "sigOfRow", "settle", "findRow", "undoOne", "undoWith"];
const pick = (E) => Object.fromEntries(LIFT_ARGS.map((k) => [k, E[k]]));

/** Why the button is off, beside it; null when it may be pressed. */
export function whyOff(lift) {
  const why = [];
  if (typeof lift !== "function") why.push(NOT_READY);
  if (!mayWrite(JOB)) why.push(NOT_TESTED);
  return why.length ? why.join(" · ") : null;
}

/** The tap. Starts with the write switch, so Enter or a double tap cannot get round a disabled button. */
export async function approveAll30(E, lift) {
  if (!mayWrite(JOB)) return undefined;
  if (typeof lift !== "function" || !E || E.busy) return undefined;
  return lift(pick(E))();
}

/**
 * The row, for the To review group (beside "Show under 13"). E: the P24 host's engine (useBlackFriday()).
 * lift: S145L's makeApproveBig, or nothing while the lift has not landed.
 */
export function ApproveAll30({ E, lift = null }) {
  if (!E || E.tab !== "review" || !(E.bigToReview > 0)) return null;
  const why = whyOff(lift);
  return <Row title={`Approve all 30+ (${E.bigToReview})`} sub={why} button disabled={!!why || !!E.busy} onClick={() => approveAll30(E, lift)} data-testid="approve-big" data-act={JOB} />;
}

export default ApproveAll30;

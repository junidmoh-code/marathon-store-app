// P17-policy: the logic of one location row's actions (Switch off, Move, Re-seat), shared with the GUARDED
// src/components/stock/SeatingActions.jsx the second way Junid allowed (23 Dec 2026, 22:53): its state, plans and
// write handler are locked inside the component, so they are copied here WORD FOR WORD between the @copy markers,
// and src/next/hosts/P17-policy.copy.test.js proves the old file still holds exactly these lines. Every write is
// the store's own (seatingStore.js: switchOff, reseat, moveAndSwitchOff); nothing here decides a number.
// Only the lines outside the markers are new: the function's name and the list of what it hands back.
import { useMemo, useState } from "react";
import {
  switchOffBlockers, switchOffPlan, reseatPlan, switchOff, reseat,
  movePlan, moveBlockers, moveAndSwitchOff,
} from "../../components/stock/seatingStore";
import { seatingAt, SEAT_REASON } from "../../components/stock/seatingCore";
import { enginePolicySeatingWritable, enginePolicySeatingMovable } from "../../config/enginePolicy";
import { nextScanAt } from "../../components/stock/enginePolicyCore";
import { serverNowMs } from "../../utils/serverTime";

/*@copy components/stock/SeatingActions.jsx:39-45 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const ARMED_REASONS = new Set([
  SEAT_REASON.EXPLICIT_ROW,
  SEAT_REASON.CATEGORY_POLICY,
  SEAT_REASON.FOOTWEAR_RULE,
  SEAT_REASON.SUBCATEGORY_RULE,
  SEAT_REASON.CLOTHING_RULE,
]);
/*@end components/stock/SeatingActions.jsx:39-45*/

// SeatingActions({ seat, product, label, registry, locations, destinations, ctx, viewer, onDone, onFail }), up to the
// line before its first drawing (SeatingActions.jsx:129).
// eslint-disable-next-line no-unused-vars
export function useSeatingActions({ seat, product, label, registry, locations, destinations, ctx, viewer, onDone, onFail }) {
/*@copy components/stock/SeatingActions.jsx:48-128 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState("");   // "" | "off" | "move"
  const [dest, setDest] = useState("");
  // TICKED BY DEFAULT. Moving the stock out and leaving the seat on is the
  // deliberate minority case, so it costs a tap; the common case costs none.
  const [alsoOff, setAlsoOff] = useState(true);

  const blockers = useMemo(() => switchOffBlockers(seat), [seat]);
  const plan = useMemo(() => switchOffPlan(ctx, seat.loc, seat.pid), [ctx, seat.loc, seat.pid]);
  const undo = useMemo(() => reseatPlan(ctx, seat.loc, seat.pid), [ctx, seat.loc, seat.pid]);
  const scan = useMemo(() => nextScanAt(serverNowMs()), []);
  const lines = useMemo(() => movePlan(ctx, seat.loc, seat.pid), [ctx, seat.loc, seat.pid]);
  // THE LINES AND THE DESTINATION'S OWN SEAT ARE PART OF THE QUESTION. Called
  // with two arguments this skipped both negative-line checks, so the button
  // stayed enabled with no warning and the carefully worded refusal only
  // appeared — flattened into a generic string — after the confirm press.
  // (Adversarial re-review, PR #429.)
  const destBlocked = useMemo(
    () => moveBlockers(seat.loc, dest, lines, dest && ctx ? seatingAt(ctx, dest, seat.pid) : null),
    [seat.loc, seat.pid, dest, lines, ctx],
  );
  // A destination that is itself switched off would hold the stock with nothing
  // arming it. Said, not blocked — sending stock to a shelf is still a real act.
  const destOff = useMemo(() => {
    if (!dest || !ctx) return false;
    return seatingAt(ctx, dest, seat.pid).reason === SEAT_REASON.SWITCHED_OFF;
  }, [ctx, dest, seat.pid]);

  const run = async (what, fn, done) => {
    if (busy) return;
    setBusy(what);
    try {
      const res = await fn();
      if (res.ok) onDone(done(res));
      else onFail(res.message || FAILURES[res.reason] || res.reason);
    } catch (e) {
      onFail(e?.message || String(e));
    } finally { setBusy(""); setConfirm(""); }
  };

  const canUndo = undo.restore.length > 0;

  // ── THE WRITES ON THIS TAB ARE NOT THE CALLABLE'S ─────────────────────────
  // Everything else on this card goes through setCategoryPolicy, which writes
  // with the Admin SDK, so `engine_policy` is enough for it. These three
  // buttons write /stock_targets and /stock straight from the browser, and the
  // RULES ask for stockRole 'admin'. Asking the same question here turns a raw
  // PERMISSION_DENIED after the confirm press into a sentence before it.
  // See src/config/enginePolicy.js for why the permission does not simply
  // carry a stockRole. (Fable spec review, PR #469.)
  //
  // THE WORDING IS LOAD-BEARING, and a first draft got it wrong twice:
  //   · "switching a shop off moves stock" — false, and contradicted by this
  //     file's own header three lines up. Switch off moves nothing; it REFUSES
  //     while units are present. What these buttons actually do is write to the
  //     database from the browser, and that is what the sentence now says.
  //   · "Stock access" — ambiguous, and it points at the wrong control. The
  //     Stock GROUP in User Management holds permissions (stock_add, barcode)
  //     that do NOT open this; the gate is the stockRole. A person told "Stock
  //     access" ticks a permission and is refused again.
  //   · "you need A STOCK ROLE" — the second draft, and false for the one role
  //     that has one and still cannot act: 'pos' (User Management calls it
  //     "POS — Till sales only"). That person would read it, check their
  //     account, find a stock role already set and conclude the screen is
  //     broken. It names the actual roles now, on both bars.
  //   · "Admin stock role" — the right requirement under a name the granting
  //     screen does not use: stockRole 'admin' READS AS "Full" in the radio
  //     list (UserManagement.jsx). Naming it "Admin" sends someone hunting for
  //     a control that is not there — the same class of error twice over.
  // It also no longer says who to ask: every other refusal in this folder says
  // "ask an admin" or names nothing, and this one should not go out of its way
  // to solicit a grant the design deliberately refuses to automate.
  // TWO ANSWERS, because the buttons ask two different things of the rules.
  // `canSwitchOff` covers everything that writes a /stock_targets row — Switch
  // off, Re-seat, and Move WITH the tick left in. `canMove` covers Move only,
  // which writes a movement and a cell and nothing else. A person can hold the
  // second without the first, and this screen must not tell them otherwise.
  const canSwitchOff = enginePolicySeatingWritable(viewer);
  const canMove = enginePolicySeatingMovable(viewer);
  // The tick can only ever mean "yes" for someone allowed to switch off.
  const offToo = alsoOff && canSwitchOff;
/*@end components/stock/SeatingActions.jsx:48-128*/
  return {
    busy, setBusy, confirm, setConfirm, dest, setDest, alsoOff, setAlsoOff, blockers, plan, undo, scan, lines, destBlocked, destOff,
    run, canUndo, canSwitchOff, canMove, offToo, FAILURES, ARMED_REASONS, moveAndSwitchOff, switchOff, reseat,
  };
}

/*@copy components/stock/SeatingActions.jsx:344-355 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const FAILURES = {
  holds_units: "there is stock here — move it first",
  // switchOff refuses when it cannot verify the location against live data —
  // it must say so in words, not print the bare token at the owner.
  unverified: "could not check this location's stock — reopen the product and try again",
  error: "the switch-off could not be written",
  destination: "that destination cannot be used",
  nothing_to_move: "nothing here to move",
  no_sizes: "This product declares no sizes and holds no cells here.",
  unsafe_key: "A size key could not be written safely.",
  nothing_to_undo: "Nothing here was switched off from this screen.",
};
/*@end components/stock/SeatingActions.jsx:344-355*/

// ─── CARD MACHINES, TERMINALS AND COST WATCH, WHILE THEIR SCREEN IS IN FRONT (P29-cards) ──
// Each host runs today's own code, lifted word for word, and nothing else:
//   CardsHost  (you.cards and you.cards.terminals, one host: no two hosts may answer for one screen)
//     useCardReconEngine (CardReconScreen.jsx): the registry listen, the bounded intake tail,
//       today's card legs, the clock, and the cardBatchCapture calls. As today, the settings sit
//       inside Card machines and share its registry read.
//     useTerminalSettingsEngine (TerminalSettings.jsx): the "options" call, the network registry and
//       the cardTerminalAdmin call. Today it is mounted only for the owner, with the settings open:
//       here only for the owner, while you.cards.terminals is in the You stack.
//   CostHost   useCostWatchEngine (CostWatchCard.jsx): the three gets and the one listen on
//     cost_watch/latest, as long as you.cost is open.
import React, { useCallback, useEffect, useState } from "react";
import { createHost } from "../engine";
import { useNav } from "../nav";
import { writeSwitch } from "../writes";
import { useCardReconEngine } from "../../components/cardrecon/CardReconScreen.engine.jsx";
import { useTerminalSettingsEngine } from "../../components/cardrecon/TerminalSettings.engine.jsx";
import { useCostWatchEngine } from "../../components/admin/CostWatchCard.engine.jsx";

// BUTTONS THAT WRITE (Junid, 23 Dec 22:55): the ONE switch, src/next/writes.js. Every control here that
// sends is drawn switched off, with "Not tested yet" beside it, and its handler returns at once, until its
// own job below is set true, which is only done with a named passed same-writes test and review.
//   capture-photo   Photograph the Slip / Choose from Gallery (the pick is the send: cardBatchCapture "receive")
//   capture-typed   the owner's typed total with a photo ("extract" then "submit")
//   typed-only      the owner's total for a typed-total till ("typed" then "submit")
//   replace-capture Replace the Earlier Capture (the same send, as a correction)
//   replace-typed   Replace Today's Typed Total
//   terminal-add    Add Terminal                       assign   Add Terminal, prefilled from Assign
//   terminal-edit   Save (edit)                        replace-tid  Replace TID
//   move            Save the Move                      retire   Yes, Retire      reinstate  Reinstate
export const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
export const NotTested = () => <span className="nx-t-fn nx-yellow" data-testid="not-tested">Not tested yet</span>;

const cards = createHost(({ onExit, onHeld }) => {
  const v = useCardReconEngine({ onExit });
  // A photo or a figure on its way: the answer (Received, or why not) must not be lost
  // because another tab was opened meanwhile.
  const busy = Object.values(v.work || {}).some((w) => w && w.phase === "busy") || v.attaching;
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export const useCards = cards.use;

const terminals = createHost(({ terminals: list, assignTid, onExit, onHeld }) => {
  const v = useTerminalSettingsEngine({ terminals: list, onClose: onExit, assignTid });
  useEffect(() => { onHeld(v.busy); }, [v.busy, onHeld]);
  return v;
});
export const useTerminals = terminals.use;

/** Today: `isOwner && settingsOpen && <TerminalSettings terminals={terminals} assignTid={assignTid} …/>`. */
function Terminals({ onExit, onHeld }) {
  const C = useCards();
  if (!C || !C.isOwner) return null;
  return <terminals.Host terminals={C.terminals} assignTid={C.assignTid} onExit={onExit} onHeld={onHeld} />;
}

export function CardsHost({ onExit, onHeld }) {
  const nav = useNav();
  // The You stack, not the tab in front: a terminal change on its way keeps the settings alive.
  const settings = (nav?.stacks?.you || []).some((s) => s.key === "you.cards.terminals");
  const [held, setHeld] = useState({});
  const holdCards = useCallback((on) => setHeld((h) => (h.c === !!on ? h : { ...h, c: !!on })), []);
  const holdTerms = useCallback((on) => setHeld((h) => (h.t === !!on ? h : { ...h, t: !!on })), []);
  const any = !!(held.c || (settings && held.t));
  useEffect(() => { onHeld(any); }, [any, onHeld]);
  return <><cards.Host onExit={onExit} onHeld={holdCards} />{settings && <Terminals onExit={onExit} onHeld={holdTerms} />}</>;
}

const cost = createHost(({ app, onExit }) => useCostWatchEngine({ authUser: app.authUser, onExit }));
export const CostHost = cost.Host, useCost = cost.use;

// ─── CARD MACHINES, TERMINALS AND COST WATCH, WHILE THEIR SCREEN IS IN FRONT (P29-cards) ──
// Each host runs today's own code, lifted word for word, and nothing else:
//   CardsHost      useCardReconEngine (CardReconScreen.jsx): the registry listen, the bounded
//                  intake tail, today's card legs, the clock, and the cardBatchCapture calls.
//                  For you.cards and you.cards.terminals, as today the settings sit inside
//                  Card machines and share its registry read.
//   TerminalsHost  useTerminalSettingsEngine (TerminalSettings.jsx): the "options" call, the
//                  network registry and the cardTerminalAdmin call. Today it is mounted only
//                  for the owner, with the settings open: here only for the owner, with
//                  you.cards.terminals open.
//   CostHost       useCostWatchEngine (CostWatchCard.jsx): the three gets and the one
//                  listen on cost_watch/latest, as long as you.cost is open.
import React, { useEffect } from "react";
import { createHost } from "../engine";
import { useCardReconEngine } from "../../components/cardrecon/CardReconScreen.engine.jsx";
import { useTerminalSettingsEngine } from "../../components/cardrecon/TerminalSettings.engine.jsx";
import { useCostWatchEngine } from "../../components/admin/CostWatchCard.engine.jsx";

const cards = createHost(({ onExit, onHeld }) => {
  const v = useCardReconEngine({ onExit });
  // A photo or a figure on its way: the answer (Received, or why not) must not be lost
  // because another tab was opened meanwhile.
  const busy = Object.values(v.work || {}).some((w) => w && w.phase === "busy") || v.attaching;
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export const CardsHost = cards.Host, useCards = cards.use;

const terminals = createHost(({ terminals: list, assignTid, onExit, onHeld }) => {
  const v = useTerminalSettingsEngine({ terminals: list, onClose: onExit, assignTid });
  useEffect(() => { onHeld(v.busy); }, [v.busy, onHeld]);
  return v;
});
/** Mounted only for the owner, as today (`isOwner && settingsOpen` in CardReconScreen). */
export function TerminalsHost({ onExit, onHeld }) {
  const C = useCards();
  if (!C || !C.isOwner) return null;
  return <terminals.Host terminals={C.terminals} assignTid={C.assignTid} onExit={onExit} onHeld={onHeld} />;
}
export const useTerminals = terminals.use;

const cost = createHost(({ app, onExit }) => useCostWatchEngine({ authUser: app.authUser, onExit }));
export const CostHost = cost.Host, useCost = cost.use;

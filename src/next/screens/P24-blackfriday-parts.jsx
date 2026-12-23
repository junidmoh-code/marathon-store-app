// ─── P24: PIECES BOTH SALE SCREENS USE (S145-REDESIGN) ───────────────────────
import React from "react";
import { Group, Warn } from "../kit";

// BUTTONS THAT WRITE (Junid, 23 Dec 2026, 22:55): off, with "Not tested yet", until the action's same-writes job AND
// its review have passed. An action is named here only then. Nothing else in these screens decides it.
// The photo stages sheet asked at Generate is P22's (C320, StageAsk.jsx): Generate stays off here until P22 gives it.
export const TESTED = new Set([]);
export const tested = (action) => TESTED.has(action);
export const NOT_TESTED = "Not tested yet";
/** One line at the top of a screen while any of its saving buttons is off. */
export const NotTestedNote = ({ actions }) => (actions.every(tested) ? null
  : <Group footer={<Warn text="Not tested yet. The buttons that save, post or make photos are off until each is checked on made-up data." />}>{null}</Group>);

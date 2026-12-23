// ─── A WAY TO TODAY'S APP WHILE A JOB HERE IS STILL OFF ──────────────────────
//   <CurrentAppRow screen="orders.layby" may={["receiveRow", "receiveScan"].map(mayWrite)} />
// screen: a key of registry.js that today's app has a place for (a sub-screen gives its parent's key).
// may: what mayWrite says for each job on the screen. Shown while any of them is off; gone by itself when all have passed.
import React from "react";
import { Group, Row } from "../kit";
import { openOldApp } from "../registry";

export function CurrentAppRow({ screen, may }) {
  if (may.every((x) => x === true)) return null;
  return (
    <Group footer="Some buttons here are switched off until they are tested. Do this job in the current app for now.">
      <Row icon="open" title="Open in the Current App" chevron data-act="current-app" onClick={() => openOldApp(screen)} />
    </Group>
  );
}

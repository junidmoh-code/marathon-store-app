// ─── A WAY TO TODAY'S APP WHILE A JOB HERE IS STILL OFF ──────────────────────
//   <CurrentAppRow screen="orders.layby" may={["receiveRow", "receiveScan"].map(mayWrite)} />
// screen: a key of registry.js that today's app has a place for (a sub-screen gives its parent's key).
// may: what mayWrite says for each job on the screen. Shown while any of them is off; gone by itself when all have passed.
// Off while a cart or an order on its way would be lost. The usual words keep their place then, so nothing moves.
import React from "react";
import { Group, Row } from "../kit";
import { CART_FIRST, useLeave } from "../screens/lead-exits";

const cell = { gridArea: "1 / 1" };
export function CurrentAppRow({ screen, may }) {
  const { held, leave } = useLeave();
  if (may.every((x) => x === true)) return null;
  return (
    <Group footer={<span style={{ display: "grid" }}><span style={held ? { ...cell, visibility: "hidden" } : cell}>Some buttons here are switched off until they are tested. Do this job in the current app for now.</span>{held && <span style={cell}>{CART_FIRST}</span>}</span>}>
      <Row icon="open" title="Open in the Current App" chevron disabled={held} data-act="current-app" onClick={() => leave(screen)} />
    </Group>
  );
}

// Junid (6 Dec 2026): "the screen moves under my finger". The two App.jsx lists that follow the stable-list rules
// (src/components/shared/useStableList.js — tested there) are too deep in App.jsx to render in a test, so their
// mounts are pinned here: the hub's Shop Refill (CR) Open list and the shop's Track requests page.
import { appSource } from "./testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const APP = appSource();
const body = (name) => {
  const at = APP.indexOf(`function ${name}(`);
  expect(at).toBeGreaterThan(-1);
  const next = APP.indexOf("\nfunction ", at + 10);
  return APP.slice(at, next === -1 ? undefined : next);
};

describe("stable lists mounted in App.jsx", () => {
  it("Shop Refill (CR) Open list: frozen order, acted cards kept greyed with the History card's own Undo, floating new-rows bar", () => {
    const tab = body("ClothingRefillsTab");
    expect(tab).toMatch(/useStableList\(view === "open" \? sortedActive : \[\]/);
    expect(tab).toMatch(/<StableRow key=\{batch\.batchKey\}/);
    expect(tab).toMatch(/<UndoCRButton key=\{rec\.batchKey\} batch=\{rec\} onUndo=\{onUndo\} \/>/);
    expect(tab).toMatch(/<NewRowsBar count=\{crList\.newCount\} onShow=\{crList\.showNew\}/);
    // Leaving a kept-alive pane starts the frozen order again.
    expect(tab).toMatch(/const crPaneShown = usePaneShown\(\);/);
    expect(tab).toMatch(/resetKey: `\$\{hubLabel\}\|\$\{storeFilter\}\|\$\{view\}\|\$\{crPaneShown \? "shown" : "hidden"\}`/);
    // The cards are drawn from the frozen list, never straight from the live feed.
    expect(tab).not.toMatch(/shownActive\]\s*\.sort\([^)]*\)\s*\.map\(/);
  });

  it("Track requests page: frozen order, floating new-rows bar", () => {
    const card = body("RefillTrackingCard");
    expect(card).toMatch(/useStableList\(groups, \{ getKey: \(g\) => g\.productId, resetKey: shop \}\)/);
    expect(card).toMatch(/tracked\.rows\.map\(/);
    expect(card).toMatch(/<NewRowsBar count=\{tracked\.newCount\}/);
    expect(card).toMatch(/<button onClick=\{tracked\.refresh\}/);
  });
});

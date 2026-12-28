// S95-DISPLAYSIGN (Junid, 17 Dec 2026): the display sign shows on a marked size
// whether it is in stock or out. An out size stays out (dashed, never a plain
// order); tapping it opens the last-pair pop-up whose button is the Display
// Partner line. This file pins the rule so nobody puts "never on an out size"
// back.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { quickAddSizeState } from "../assistant/assistantOrderModel";
import { displayMarkerFor, sectionMarkerUnits } from "./displayMarkerCore";
import { displayUnitsByCell } from "./displayPairCore";

const slot = (size, at = "2026-10-15T08:28:23.744Z") => ({ size, sizeKey: size, bookedHub: "hub1", at, source: "registration" });
const live = { "marathon-pe": { shox: slot("5") } };

// A tiny stand-in for App's sneakerDisplayInfo, built on the REAL marker core.
function gate({ outSizes = [], slots = live, sent = {} }) {
  const serving = displayUnitsByCell(slots, "hub1");
  const section = sectionMarkerUnits(slots, ["marathon-pe", "trophy"]);
  return {
    clothingOrder: false, hubQty: () => 0, deadForOrder: () => false, hubLabelFor: () => "Hub 1",
    sneakerLoading: () => false,
    sneakerOut: (p, sz) => outSizes.includes(sz),
    sneakerOutWhy: () => null,
    sneakerDisplayInfo: (p, sz, outSize = false) =>
      displayMarkerFor(`${p.id}::${sz}`, { servingMap: serving, sectionMap: section, sentMap: sent, outSize }),
  };
}
const P = { id: "shox", name: "Nike Shox Grey Volt" };

describe("S95 the sign on an out size", () => {
  it("out size with a live display: sign shows, size stays out and tappable for the note", () => {
    const r = quickAddSizeState(P, "5", gate({ outSizes: ["3", "4", "5", "6"] }));
    expect(r.out).toBe(true);
    expect(r.dInfo).toBeTruthy();
    expect(r.tappable).toBe(true);
  });
  it("out size without a display: no sign, same as today", () => {
    const r = quickAddSizeState(P, "6", gate({ outSizes: ["3", "4", "5", "6"] }));
    expect(r.out).toBe(true);
    expect(r.dInfo).toBeNull();
    expect(r.tappable).toBe(true);
  });
  it("display sold (slot cleared): the sign goes", () => {
    const r = quickAddSizeState(P, "5", gate({ outSizes: ["5"], slots: { "marathon-pe": { shox: { size: null, sizeKey: null, bookedHub: "hub1" } } } }));
    expect(r.out).toBe(true);
    expect(r.dInfo).toBeNull();
  });
  it("a sent-only marker is not trusted on an out size (it is never cleared by a sale)", () => {
    const sent = { "shox::5": { units: 1, stores: [], unverified: 0 } };
    expect(quickAddSizeState(P, "5", gate({ outSizes: ["5"], slots: {}, sent })).dInfo).toBeNull();
    // ...but an in-stock size keeps it, exactly as before
    expect(quickAddSizeState(P, "5", gate({ outSizes: [], slots: {}, sent })).dInfo).toBeTruthy();
  });
  it("in-stock marked size: unchanged (sign, orderable)", () => {
    const r = quickAddSizeState(P, "5", gate({ outSizes: [] }));
    expect(r.out).toBe(false);
    expect(r.dInfo).toBeTruthy();
  });
  it("a deactivated product and clothing get no sign", () => {
    expect(quickAddSizeState(P, "5", { ...gate({ outSizes: ["5"] }), deadForOrder: () => true }).dInfo).toBeNull();
    expect(quickAddSizeState(P, "5", { ...gate({ outSizes: ["5"] }), clothingOrder: true }).dInfo).toBeNull();
  });
});

const APP = appSource();
describe("S95 wiring pins", () => {
  it("no sign site hides the glyph on an out size any more", () => {
    expect(APP).not.toMatch(/dispInfo = !clothing && !out/);
    expect(APP).not.toMatch(/dInfo = !clothingOrder && !out/);
  });
  it("all three surfaces send an out marked size to the pop-up before the note", () => {
    expect(APP).toMatch(/out && snkOut && dispInfo && askAgedDisplay\(selected, s, \(\) => setNaNote\(\{ size: s, left: 0, snk: true \}\)\)/);
    expect(APP).toContain("out && snkOut && dInfo && onAgedDisplay?.(qv, sz, () => { setQv((cur) => cur || qv); setQvNa({ size: sz, left: 0, snk: true }); })");   // Escape may have closed the quick view: put it back
    expect(APP).toMatch(/snkTappable && dInfo && onAgedDisplay\?\.\(p, sz, \(\) => \{ openQv\(p\); setQvNa\(\{ size: sz, left: 0, snk: true \}\); \}\)/);
  });
  it("the out-size branch opens the last-pair pop-up and the button is the partner line, never a plain size line", () => {
    const body = APP.slice(APP.indexOf("const askAgedDisplay = (p, s, showAlternatives = null) => {"), APP.indexOf("const orderDisplayPair"));
    expect(body).toContain("sneakerOut(p, s)");
    expect(body).toContain("lastPair: true, outSize: true");
    const order = APP.slice(APP.indexOf("const orderDisplayPair"), APP.indexOf("// Display pairs sold today vs the target"));
    expect(order).toContain("requestDisplayPartner: true");
    expect(order).toContain("if (pr.openRequest) return;");
    expect(order).not.toMatch(/requestDisplayPartner: false/);
  });
  it("S108: the S95 branch carries showAlternatives; the render clears the prompt before calling it; orderDisplayPair ignores it", () => {
    const body = APP.slice(APP.indexOf("const askAgedDisplay = (p, s, showAlternatives = null) => {"), APP.indexOf("const orderDisplayPair"));
    const s95 = body.slice(0, body.indexOf("const last = lastPairFor"));
    expect(s95).toMatch(/openRequest: open,[\s\S]*showAlternatives,/);
    expect(APP).toContain("onShowAlternatives={() => { const pr = displaySellPrompt; setDisplaySellPrompt(null); pr?.showAlternatives?.(); }}");
    const order = APP.slice(APP.indexOf("const orderDisplayPair"), APP.indexOf("// Display pairs sold today vs the target"));
    expect(order).not.toContain("showAlternatives");
  });
  it("quickAdd refuses an out size before any pop-up, and the out hover tile is positioned for the glyph", () => {
    expect(APP).toContain("size && !sneakerOut(p, size) && askAgedDisplay(p, size)");
    expect(APP).toMatch(/hoverGridSizeChipStyle\(\{ out: true, tappable: snkTappable \}\), \.\.\.\(dInfo \? \{ position:"relative" \}/);
  });
});

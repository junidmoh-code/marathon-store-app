// The house-style chooser at the tap (Junid, 30 Nov 2026).
import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useLookAsk } from "./LookAsk";

const byId = (r, id) => r.root.findByProps({ "data-testid": id });
const has = (r, id) => r.root.findAllByProps({ "data-testid": id }).length > 0;
const text = (n) => (typeof n === "string" ? n : (n.children || []).map(text).join(""));

function Harness({ onReady, plateStatus }) {
  const { ask, sheet } = useLookAsk({ plateStatus });
  onReady(ask);
  return <div>{sheet}</div>;
}
async function mount(plateStatus = null) {
  let ask;
  let r;
  await act(async () => { r = TestRenderer.create(<Harness plateStatus={plateStatus} onReady={(a) => { ask = a; }} />); });
  return { r, ask: () => ask };
}

describe("the house-style chooser", () => {
  it("opens on the product's division and answers the pick", async () => {
    const { r, ask } = await mount();
    let got;
    await act(async () => { ask()({ defaultLook: "concrete", name: "Tee" }).then((v) => { got = v; }); });
    expect(byId(r, "look-ask-concrete").props["aria-pressed"]).toBe(true);
    expect(byId(r, "look-ask-marathon").props["aria-pressed"]).toBe(false);
    await act(async () => { byId(r, "look-ask-marathon").props.onClick(); });
    expect(got).toBe("marathon");
    expect(has(r, "look-ask")).toBe(false);
  });
  it("Cancel (or tapping outside) answers null — nothing is generated", async () => {
    const { r, ask } = await mount();
    let got = "unset";
    await act(async () => { ask()({}).then((v) => { got = v; }); });
    expect(byId(r, "look-ask-marathon").props["aria-pressed"]).toBe(true); // no division → Marathon
    await act(async () => { byId(r, "look-ask-cancel").props.onClick(); });
    expect(got).toBe(null);
    await act(async () => { ask()({}).then((v) => { got = v; }); });
    await act(async () => { byId(r, "look-ask").props.onClick(); });
    expect(got).toBe(null);
  });
  it("a batch says how many photos it is for", async () => {
    const { r, ask } = await mount();
    await act(async () => { ask()({ count: 12 }); });
    expect(text(r.toJSON())).toMatch(/House style for 12 photos/);
  });
  it("no approved plate: Concrete says 'Upload Concrete references first' and links House Styles", async () => {
    const plateStatus = vi.fn(async () => ({ ready: false, single: false, set: false }));
    const { r, ask } = await mount(plateStatus);
    await act(async () => { ask()({ defaultLook: "concrete" }); });
    expect(byId(r, "look-ask-concrete").props.disabled).toBe(true);
    expect(text(byId(r, "look-ask-concrete"))).toMatch(/Upload Concrete references first/);
    const link = byId(r, "look-ask-no-plates").findByType("a");
    expect(link.props.href).toBe("#house-styles/concrete");
    expect(byId(r, "look-ask-marathon").props["aria-pressed"]).toBe(true); // falls back to Marathon
  });
  it("a bag with no approved PLATE-BAG: Concrete is blocked and says what is missing; with one it is allowed", async () => {
    const { r, ask } = await mount(vi.fn(async () => ({ ready: true, single: true, set: true, bag: false })));
    await act(async () => { ask()({ defaultLook: "concrete", need: "bag" }); });
    expect(byId(r, "look-ask-concrete").props.disabled).toBe(true);
    expect(text(byId(r, "look-ask-plate-missing"))).toMatch(/PLATE-BAG is not approved yet/);
    const ok = await mount(vi.fn(async () => ({ ready: true, single: false, set: false, bag: true })));
    await act(async () => { ok.ask()({ defaultLook: "concrete", need: "bag" }); });
    expect(byId(ok.r, "look-ask-concrete").props.disabled).toBe(false);
    expect(byId(ok.r, "look-ask-concrete").props["aria-pressed"]).toBe(true);
  });
  it("plates unknown (not an owner): Concrete stays open; the server refuses if there is no plate", async () => {
    const { r, ask } = await mount(vi.fn(async () => null));
    await act(async () => { ask()({ defaultLook: "concrete" }); });
    expect(byId(r, "look-ask-concrete").props.disabled).toBe(false);
  });
});

describe("the chooser is on every Generate entry point", () => {
  // Every screen that calls a photo generator asks the house style at the tap.
  const ENTRY_POINTS = [
    "src/components/blackFriday/BlackFridayScreen.jsx",     // single, bulk, Failed-retry, long-press
    "src/components/newArrivals/NewArrivalsScreen.jsx",     // New Arrivals AI
    "src/components/shopify/AiStudioCard.jsx",              // AI Studio (Shopify product page)
    "src/components/bfCandidates/BfCandidatesScreen.jsx",   // BF Candidates Generate / Retry
    "src/screens/AiStudioView.jsx",                                          // Shopify Publisher's AI Photo Studio (batch + Regenerate)
  ];
  for (const f of ENTRY_POINTS) {
    it(f, () => {
      const src = readFileSync(resolve(process.cwd(), f), "utf8");
      // New Arrivals asks with the stage sheet (StageAsk — the house style is inside its Gemini row, 2 Dec 2026).
      expect(src).toMatch(/useLookAsk\(|useStageAsk\(/);
      expect(src).toMatch(/\{lookSheet\}/);
      expect(src).toMatch(/askLook\(|askStages\(/);
    });
  }
  it("no screen keeps the old session-wide switch", () => {
    for (const f of ENTRY_POINTS) {
      const src = readFileSync(resolve(process.cwd(), f), "utf8");
      expect(src).not.toMatch(/LookChooser|useGenLook|readLook\(/);
    }
  });
});

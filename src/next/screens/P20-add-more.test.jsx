// P20-add-more (S145-REDESIGN): the pieces the independent check added to products.add say what today's add flow says.
// Drawing only, no data: react-test-renderer, nothing leaves this process.
import React from "react";
import TestRenderer from "react-test-renderer";
import { describe, expect, it } from "vitest";
import { BARCODE_TYPED, DUP_ADD_CTA, HubsFooter, NEW_COLOURWAY, PickMark, PoseThumb, photoHeader } from "./P20-add-more.jsx";
import { SHOE_STEP } from "../../components/admin/photoGuides.js";

const text = (el) => { const r = TestRenderer.create(el); const s = JSON.stringify(r.toJSON()); r.unmount(); return s; };

describe("P20-add-more", () => {
  it("a choosable card says Tap, then Selected (StyleCodeGate's TAP / SELECTED)", () => {
    expect(text(<PickMark chosen={false} />)).toContain("Tap");
    expect(text(<PickMark chosen />)).toContain("Selected");
  });
  it("today's words for the new colourway and the resolved duplicate", () => {
    expect(NEW_COLOURWAY.toLowerCase()).toBe("none of these — it's a new colourway of this code");
    expect(DUP_ADD_CTA.toLowerCase()).toBe("add stock to it");
  });
  it("the photo heading says Required only when a step is required, with today's hint", () => {
    expect(photoHeader({ kind: "footwear", steps: [{ required: true }] })).toBe("Product Photo · Required · one photo: the shoe with its box");
    expect(photoHeader({ kind: "clothing", steps: [{ required: false }] })).toBe("Product Photo · optional");
  });
  it("the hubs footer shows the clothing rule and the error together", () => {
    const both = text(<HubsFooter tried hubsOk={false} clothing />);
    expect(both).toContain("Clothing cannot be stocked at Hub 1.");
    expect(both).toContain("Select at least one hub.");
    expect(text(<HubsFooter tried={false} hubsOk={false} clothing />)).not.toContain("Select at least one hub.");
    expect(TestRenderer.create(<HubsFooter tried={false} hubsOk clothing={false} />).toJSON()).toBe(null);
  });
  it("an empty photo step shows the pose outline; a taken one shows the photo", () => {
    const step = SHOE_STEP;
    expect(text(<PoseThumb step={step} src={null} />)).toContain("svg");
    expect(text(<PoseThumb step={step} src="https://example.invalid/p.jpg" />)).toContain("img");
  });
  it("the typed barcode box keeps today's example and spoken label", () => {
    expect(BARCODE_TYPED.placeholder).toBe("…or type the number, e.g. 6291106065114");
    expect(BARCODE_TYPED["aria-label"]).toBe("Printed barcode number from the box");
  });
});

// P22-photos-more (S145-REDESIGN): the words the independent check added to P22's screens say what today's screens say.
// Drawing only, no data: react-test-renderer, nothing leaves this process.
import React from "react";
import TestRenderer from "react-test-renderer";
import { describe, expect, it } from "vitest";
import {
  StudioLine, QUALITY_HINT, ENGINE_HINT, StyleHint, houseTag, upNextHeader, CONCRETE_SHOW, REMOVE_CONCRETE,
  KindsHint, kitSub, putIn, PLATES_INTRO, modelOptions, ORIGINAL_KEPT, GENERATED,
} from "./P22-photos-more.jsx";

const text = (el) => { const r = TestRenderer.create(el); const s = JSON.stringify(r.toJSON()); r.unmount(); return s; };

describe("P22-photos-more", () => {
  it("AI Studio's line: count, then the owner's or the photo_generation holder's subtitle", () => {
    expect(text(<StudioLine n={3} owner />)).toContain("Every AI tool in one place.");
    const holder = text(<StudioLine n={0} owner={false} />);
    expect(holder).toContain("Regenerate product photos. Every image is logged with its cost.");
    expect(holder).toContain("to review");
  });
  it("the Quality, Engine and Style hints are today's", () => {
    expect(QUALITY_HINT).toContain("Gemini ignores it");
    expect(ENGINE_HINT).toContain("Footwear to Gemini, else OpenAI");
    expect(text(<StyleHint house />)).toContain("Nano Banana Pro, about $0.14 an image");
    expect(text(<StyleHint house={false} />)).toContain("Classic white-background re-shoot.");
  });
  it("the House badge carries template and references", () => {
    expect(houseTag({ template: "clothing", refsUsed: 1 })).toBe("House · clothing template · 1 reference");
    expect(houseTag({})).toBe("House · ? template · 0 references");
  });
  it("Photo Replacement, Concrete and Style Kit words", () => {
    expect(upNextHeader(7)).toBe("Up Next · 7 · Tap Any One");
    expect(CONCRETE_SHOW.map(([, t]) => t)).toEqual(["Everything", "Concrete-only", "Marathon"]);
    expect(REMOVE_CONCRETE).toBe("Remove from Concrete");
    expect(text(<KindsHint />)).toContain("Labels only organise this grid.");
    expect(kitSub(0, "the house-style default")).toBe("No photos yet: its products use the house-style default");
    expect(kitSub(2, "x")).toBe(null);
    expect(putIn("Sneakers")).toBe("Put in Sneakers");
  });
  it("House Styles words: plates intro, per-image price, captions", () => {
    expect(PLATES_INTRO).toContain("PLATE-SINGLE");
    expect(PLATES_INTRO).toContain("plinth of PLATE-BAG");
    expect(modelOptions({ a: { label: "Fast", estimateUsd: 0.04 } }, (n) => `$${n}`)).toEqual([["a", "Fast · $0.04/image"]]);
    expect(modelOptions(null, String)).toEqual([]);
    expect([ORIGINAL_KEPT, GENERATED]).toEqual(["Original (kept)", "Generated"]);
  });
  it("draws with kit classes only, no inline style", () => {
    for (const el of [<StudioLine n={1} owner />, <StyleHint house />, <KindsHint />]) expect(text(el)).not.toContain("\"style\"");
  });
});

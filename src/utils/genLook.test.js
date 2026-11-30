import { describe, it, expect } from "vitest";
import { lookOf, styleField, defaultLookFor, defaultLookForAll, houseStyleOf, plateReadiness } from "./genLook";
import { buildGenerateRequest, STYLE_HOUSE } from "../components/shopify/aiStudioCore";

describe("the Marathon | Concrete look", () => {
  it("is Marathon unless exactly concrete", () => {
    expect(lookOf("concrete")).toBe("concrete");
    for (const v of [undefined, null, "", "house", "Concrete"]) expect(lookOf(v)).toBe("marathon");
  });
  it("only Concrete adds a style to a generate call (Marathon calls are unchanged)", () => {
    expect(styleField("marathon")).toEqual({});
    expect(styleField(null)).toEqual({});
    expect(styleField("concrete")).toEqual({ style: "concrete" });
  });
  it("the chooser starts on the product's division", () => {
    expect(defaultLookFor({ concreteProduct: true })).toBe("concrete");
    expect(defaultLookFor({ listOnConcrete: true })).toBe("concrete");
    expect(defaultLookFor({ concreteProduct: false, listOnConcrete: true })).toBe("marathon");
    expect(defaultLookFor({ division: "concrete" })).toBe("concrete");
    expect(defaultLookFor({ name: "Nike" })).toBe("marathon");
    expect(defaultLookFor(null)).toBe("marathon");
    expect(defaultLookForAll([{ concreteProduct: true }, { concreteProduct: true }])).toBe("concrete");
    expect(defaultLookForAll([{ concreteProduct: true }, {}])).toBe("marathon");
    expect(defaultLookForAll([])).toBe("marathon");
  });
  it("a saved photo's house style: houseStyle, else the older style mark", () => {
    expect(houseStyleOf({ houseStyle: "marathon" })).toBe("marathon");
    expect(houseStyleOf({ houseStyle: "concrete" })).toBe("concrete");
    expect(houseStyleOf({ style: "concrete" })).toBe("concrete");
    expect(houseStyleOf({})).toBe(null);
  });
  it("plates: ready when either is approved; unknown stays null", () => {
    expect(plateReadiness(null)).toBe(null);
    expect(plateReadiness({ single: { approved: null }, set: { approved: null } })).toEqual({ ready: false, single: false, set: false });
    expect(plateReadiness({ single: { approved: { url: "u" } }, set: {} })).toEqual({ ready: true, single: true, set: false });
  });
  it("AI Studio: Concrete sends style concrete with no preset, engine or note; Marathon is as before", () => {
    const c = buildGenerateRequest({ productId: "p1", style: STYLE_HOUSE, engine: "gemini", note: "make it red", look: "concrete", sourceUrl: "https://x" });
    expect(c).toEqual({ productIds: ["p1"], reprocess: true, quality: "medium", style: "concrete", sourceUrl: "https://x" });
    const m = buildGenerateRequest({ productId: "p1", style: STYLE_HOUSE, look: "marathon" });
    expect(m.style).toBe("house");
    expect(buildGenerateRequest({ productId: "p1" })).toEqual(buildGenerateRequest({ productId: "p1", look: "marathon" }));
  });
});

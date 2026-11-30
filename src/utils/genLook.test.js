import { describe, it, expect } from "vitest";
import { lookOf, styleField, defaultLookFor, defaultLookForAll, houseStyleOf, plateReadiness, concretePlateNeed, concreteBlockFor } from "./genLook";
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
    expect(plateReadiness({ single: { approved: null }, set: { approved: null } })).toEqual({ ready: false, single: false, set: false, bag: false });
    expect(plateReadiness({ single: { approved: { url: "u" } }, set: {} })).toEqual({ ready: true, single: true, set: false, bag: false });
    expect(plateReadiness({ bag: { approved: { url: "u" } } })).toEqual({ ready: true, single: false, set: false, bag: true });
  });
  it("the plate a product needs, and why Concrete is blocked for it", () => {
    expect(concretePlateNeed({ categoryKey: "bags" })).toBe("bag");
    expect(concretePlateNeed({ categoryKey: "caps-beanies" })).toBe("bag");
    expect(concretePlateNeed({ kind: "headwear" })).toBe("bag");
    expect(concretePlateNeed({ categoryKey: "pants" })).toBe("single");
    expect(concretePlateNeed({ categoryKey: "tracksuits" })).toBe("set");
    expect(concretePlateNeed({ categoryKey: "sneakers" })).toBe("footwear");
    expect(concretePlateNeed({ kind: "clothing" })).toBe(null);
    const r = { ready: true, single: true, set: false, bag: false };
    expect(concreteBlockFor(r, "bag")).toMatch(/PLATE-BAG is not approved yet/);
    expect(concreteBlockFor({ ...r, bag: true }, "bag")).toBe(null);
    expect(concreteBlockFor(r, "single")).toBe(null);
    expect(concreteBlockFor(r, "footwear")).toMatch(/no footwear plate/);
    expect(concreteBlockFor(null, "bag")).toBe(null);
    expect(concreteBlockFor(r, null)).toBe(null);
  });
  it("AI Studio: Concrete sends style concrete with no preset, engine or note; Marathon is as before", () => {
    const c = buildGenerateRequest({ productId: "p1", style: STYLE_HOUSE, engine: "gemini", note: "make it red", look: "concrete", sourceUrl: "https://x" });
    expect(c).toEqual({ productIds: ["p1"], reprocess: true, quality: "medium", style: "concrete", sourceUrl: "https://x" });
    const m = buildGenerateRequest({ productId: "p1", style: STYLE_HOUSE, look: "marathon" });
    expect(m.style).toBe("house");
    expect(buildGenerateRequest({ productId: "p1" })).toEqual(buildGenerateRequest({ productId: "p1", look: "marathon" }));
  });
});

import { isClothingProduct, startLookFor, plainFailure, lastHouseOf } from "./genLook";
describe("per-product house style helpers", () => {
  it("clothing only for Concrete — the generator's own garment rule", () => {
    expect(isClothingProduct({ kind: "clothing" })).toBe(true);
    expect(isClothingProduct({ kind: "sneakers" })).toBe(false);
    expect(isClothingProduct({ categoryKey: "shorts" })).toBe(true);
    expect(isClothingProduct({ categoryKey: "tracksuits" })).toBe(true);
    expect(isClothingProduct({ categoryKey: "caps", category: "Clothing" })).toBe(false); // a cap filed under Clothing
    expect(isClothingProduct({ division: "clothing", product: { categoryKey: "bags" } })).toBe(false); // NA item: its product decides
    expect(isClothingProduct({ category: "Clothing" })).toBe(true);
    expect(isClothingProduct({ category: "Footwear" })).toBe(false);
    expect(isClothingProduct(null)).toBe(true); // unknown: ask
    expect(isClothingProduct({ name: "x" })).toBe(true);
  });
  it("starts on the last house used, else the division", () => {
    expect(startLookFor({ houseStyle: "concrete" })).toBe("concrete");
    expect(startLookFor({ houseStyle: "marathon", concreteProduct: true })).toBe("marathon");
    expect(startLookFor({ concreteProduct: true })).toBe("concrete");
    expect(startLookFor({})).toBe("marathon");
  });
  it("plain failure words", () => {
    expect(plainFailure("No photo — the photo service is busy — tap again")).toBe("the photo service was busy — tap again");
    expect(plainFailure("")).toMatch(/no reason/);
    expect(plainFailure("this category has no Concrete plate (one-piece clothing and sets only)")).toMatch(/no plate for this kind/);
  });
  it("New Arrivals: the shown generation's house", () => {
    expect(lastHouseOf({ currentGen: "g1", generations: { g1: { houseStyle: "concrete", at: 1 }, g2: { houseStyle: "marathon", at: 2 } } })).toBe("concrete");
    expect(lastHouseOf({ generations: { g1: { houseStyle: "concrete", at: 1 }, g2: { style: "concrete", at: 2 } } })).toBe("concrete");
    expect(lastHouseOf({})).toBe(null);
  });
});
import { concreteCapable } from "./genLook";
describe("concreteCapable (with the plinth plate, #1049)", () => {
  it("garments and bags/caps/accessories yes, footwear no", () => {
    expect(concreteCapable({ categoryKey: "shorts" })).toBe(true);
    expect(concreteCapable({ categoryKey: "tracksuits" })).toBe(true);
    expect(concreteCapable({ categoryKey: "bags" })).toBe(true);
    expect(concreteCapable({ kind: "headwear" })).toBe(true);
    expect(concreteCapable({ categoryKey: "sneakers" })).toBe(false);
    expect(concreteCapable({ kind: "sneakers" })).toBe(false);
    expect(concreteCapable({ division: "footwear", product: { categoryKey: "boots" } })).toBe(false);
  });
});

import { describe, it, expect } from "vitest";
import { isFittedCap, fittedCapChoices, canAddFittedCapSize, fittedCapSizesValid } from "./fittedCapSizes";
describe("fitted cap sizes", () => {
  it("only 55 to 63 may be added", () => {
    for (const s of ["55", "59", "63", 57]) expect(canAddFittedCapSize(s)).toBe(true);
    for (const s of ["S", "M", "XL", "54", "64", "_", "7 1/4"]) expect(canAddFittedCapSize(s)).toBe(false);
  });
  it("old letters stay offered so they can be removed", () => {
    expect(fittedCapChoices(["S", "M"])).toEqual(["55","56","57","58","59","60","61","62","63","S","M"]);
    expect(fittedCapChoices([]).length).toBe(9);
  });
  it("add form check", () => {
    expect(fittedCapSizesValid(["55", "56"])).toBe(true);
    expect(fittedCapSizesValid(["S"])).toBe(false);
    expect(fittedCapSizesValid([])).toBe(false);
  });
  it("detects the category", () => {
    expect(isFittedCap({ categoryKey: "fitted-caps" })).toBe(true);
    expect(isFittedCap({ categoryKey: "caps-beanies" })).toBe(false);
  });
});

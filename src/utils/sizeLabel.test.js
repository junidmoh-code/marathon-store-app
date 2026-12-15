import { describe, it, expect } from "vitest";
import { formatSize, isHeadwear } from "./sizeLabel";

describe("formatSize — headwear shows no waist number", () => {
  it("clothing keeps S 30, M 32, L 34", () => {
    expect(formatSize("S")).toBe("S-30");
    expect(formatSize("M", { categoryKey: "t-shirts" })).toBe("M-32");
    expect(formatSize("L", { category: "Clothing", name: "Nike Tee" })).toBe("L-34");
    expect(formatSize("XL", null)).toBe("XL-36");
  });
  it("fitted caps and other headwear show the stored size alone", () => {
    for (const item of [
      { categoryKey: "fitted-caps" }, { categoryKey: "caps-beanies" }, { categoryKey: "visors" },
      { subcategory: "Caps & Hats" }, { category: "Caps & Hats" },
      { name: "New Era 59FIFTY Seattle Mariners cap navy", category: "Clothing" }, { name: "Beanie black" },
    ]) {
      expect(isHeadwear(item)).toBe(true);
      for (const s of ["S", "M", "L", "XL", "XXL", "XXXL"]) expect(formatSize(s, item)).toBe(s);
    }
    expect(formatSize("57", { categoryKey: "fitted-caps" })).toBe("57");
  });
  it("a known non-headwear category wins over the name", () => {
    expect(isHeadwear({ categoryKey: "t-shirts", name: "Beanie print tee" })).toBe(false);
    expect(isHeadwear({ name: "Capri pants" })).toBe(false);
    expect(isHeadwear(undefined)).toBe(false);
  });
  it("never changes the input value", () => {
    expect(formatSize("M", { categoryKey: "fitted-caps" })).toBe("M");
  });
});

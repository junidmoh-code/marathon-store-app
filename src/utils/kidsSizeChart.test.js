import { describe, it, expect } from "vitest";
import { KIDS_EU_TO_UK, isKidsSneaker, kidsSizePair, kidsBothLabel, kidsSizesOutsideChart } from "./kidsSizeChart";

const ROWS = [["24","5"],["25","6"],["26","7"],["27","8"],["28","9"],["29","10"],["30","11"],["31","12"],["32","13"],["33","1"],["34","2"],["35","2.5"]];
const kids = (sizes) => ({ categoryKey: "kids-shoes", productType: "sneaker", sizes });

describe("Junid's kids chart (pinned row by row)", () => {
  it("has exactly these 12 rows", () => {
    expect(Object.entries(KIDS_EU_TO_UK)).toEqual(ROWS);
  });
  it.each(ROWS)("EU %s shows as '%s / UK %s'", (eu, uk) => {
    expect(kidsBothLabel(eu, kids([eu]))).toBe(`${eu} / UK ${uk}`);
    expect(kidsBothLabel(uk, kids([uk]))).toBe(`${eu} / UK ${uk}`); // UK-stored kids grid
  });
  it("UK 11 is size 30; 2.5 stays text", () => {
    expect(kidsSizePair("30", kids(["30"]))).toEqual({ eu: "30", uk: "11" });
    expect(kidsSizePair("35", kids(["35"])).uk).toBe("2.5");
    expect(typeof kidsSizePair("35", kids(["35"])).uk).toBe("string");
  });
});

describe("adult safety", () => {
  const adult = { productType: "sneaker", category: "Footwear", sizes: ["3","4","5","6","7","8","9","10","11","12","13"] };
  it("adult product is not kids and gets no pair for any size", () => {
    expect(isKidsSneaker(adult)).toBe(false);
    for (const s of adult.sizes.concat(["1","2","2.5","30"])) expect(kidsBothLabel(s, adult)).toBeNull();
  });
  it("adult EU sizes 36+ are not kids", () => {
    expect(isKidsSneaker({ sizes: ["36","40","44"] })).toBe(false);
    expect(isKidsSneaker({ sizes: ["34","35","36"] })).toBe(false);
  });
  it("clothing waist sizes 28-34 are not kids sneakers", () => {
    expect(isKidsSneaker({ productType: "clothing", sizes: ["28","30","32"] })).toBe(false);
    expect(isKidsSneaker({ category: "Clothing", categoryKey: "kids-shoes", sizes: ["30"] })).toBe(false);
  });
  it("legacy kids sneaker without categoryKey is found by its EU run", () => {
    expect(isKidsSneaker({ productType: "sneaker", category: "Footwear", sizes: ["28","29","30"] })).toBe(true);
  });
  it("missing/odd products never throw", () => {
    expect(isKidsSneaker(null)).toBe(false);
    expect(kidsBothLabel("30", undefined)).toBeNull();
    expect(isKidsSneaker({ sizes: ["_"] })).toBe(false);
  });
});

describe("outside the chart", () => {
  it("shows stored size alone and is listed", () => {
    const p = kids(["23","30","36"]);
    expect(kidsBothLabel("23", p)).toBeNull();
    expect(kidsSizesOutsideChart(p)).toEqual(["23","36"]);
  });
});

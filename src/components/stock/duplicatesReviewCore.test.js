import { describe, it, expect } from "vitest";
import { visibleGroups, defaultKeeper, whatWillHappen, allStockFrom, bestMatch, matchLine, formatPrice } from "./duplicatesReviewCore";

const cell = (qty) => ({ qty });
const grp = (pids, strength = 0.5) => ({ pids, strength, pairs: { [pids.join("__")]: { confidence: 0.92, reason: "same shoe" } }, products: {} });

describe("visibleGroups", () => {
  const products = [
    { id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C", mergedInto: "a" },
    { id: "d", name: "D", deactivated: true }, { id: "e", name: "E" }, { id: "f", name: "F" },
  ];
  it("drops merged, deactivated and missing; sorts strongest first", () => {
    const out = visibleGroups({
      g1: grp(["a", "b"], 0.4), g2: grp(["a", "c"], 0.99), g3: grp(["a", "d"], 0.9),
      g4: grp(["a", "zzz"], 0.9), g5: grp(["e", "f"], 0.8),
    }, products);
    expect(out.map((g) => g.id)).toEqual(["g5", "g1"]);
  });
});

describe("visibleGroups prunes instead of dropping", () => {
  const products = [{ id: "a" }, { id: "b" }, { id: "c", mergedInto: "a" }, { id: "d", deactivated: true }];
  const g3 = (pids, pairs) => ({ pids, strength: 0.5, pairs, products: Object.fromEntries(pids.map((p) => [p, { name: p }])) });
  it("removes the merged pid and its pairs; keeps a group with ≥2 pids and a pair", () => {
    const out = visibleGroups({ g: g3(["a", "b", "c"], { a__b: { confidence: 1 }, a__c: { confidence: 1 }, b__c: { confidence: 1 } }) }, products);
    expect(out).toHaveLength(1);
    expect(out[0].pids).toEqual(["a", "b"]);
    expect(Object.keys(out[0].pairs)).toEqual(["a__b"]);
    expect(Object.keys(out[0].products)).toEqual(["a", "b"]);
  });
  it("drops the group when <2 pids remain or no pair is left among them", () => {
    expect(visibleGroups({ g: g3(["a", "c"], { a__c: {} }) }, products)).toHaveLength(0);
    expect(visibleGroups({ g: g3(["a", "b", "d"], { a__d: {}, b__d: {} }) }, products)).toHaveLength(0);
  });
  it("extraGone hides a pid the catalogue has not caught up on", () => {
    expect(visibleGroups({ g: g3(["a", "b"], { a__b: {} }) }, products, new Set(["b"]))).toHaveLength(0);
  });
});

describe("defaultKeeper", () => {
  const group = { pids: ["p_1700000000001", "p_1600000000001"] };
  it("a style code wins first", () => {
    const products = [{ id: "p_1700000000001", styleCode: "CT8527" }, { id: "p_1600000000001" }];
    const stock = { p_1600000000001: { hub1: { "5": cell(50) } } };
    expect(defaultKeeper(group, stock, products)).toBe("p_1700000000001");
  });
  it("then more stock", () => {
    const products = [{ id: "p_1700000000001" }, { id: "p_1600000000001" }];
    const stock = { p_1700000000001: { hub1: { "5": cell(9) } }, p_1600000000001: { hub1: { "5": cell(2) } } };
    expect(defaultKeeper(group, stock, products)).toBe("p_1700000000001");
  });
  it("then the older product", () => {
    const products = [{ id: "p_1700000000001" }, { id: "p_1600000000001" }];
    expect(defaultKeeper(group, {}, products)).toBe("p_1600000000001");
  });
});

describe("text and shapes", () => {
  it("what will happen: one line per non-keeper naming both", () => {
    const lines = whatWillHappen({ pids: ["a", "b", "c"] }, "a", (p) => p.toUpperCase());
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Keep A. B's stock moves into it at the same shops (nothing moves between shops)");
    expect(lines[0]).toContain("will scan as A");
  });
  it("allStock is { loc: { pid: cells } }", () => {
    expect(allStockFrom({ a: { hub1: { x: 1 } }, b: { hub1: { y: 2 }, central: { z: 3 } } }))
      .toEqual({ hub1: { a: { x: 1 }, b: { y: 2 } }, central: { b: { z: 3 } } });
  });
  it("match line and price", () => {
    expect(bestMatch(grp(["a", "b"])).confidence).toBe(0.92);
    expect(matchLine(grp(["a", "b"]))).toBe("Opus: same product · 92% sure — same shoe");
    expect(formatPrice(1299)).toBe("R 1 299");
    expect(formatPrice(null)).toBe("");
  });
});

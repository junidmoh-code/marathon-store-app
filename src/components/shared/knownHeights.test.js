import { describe, it, expect } from "vitest";
import { unknownOf } from "./knownHeights.js";

describe("knownHeights: which cards are still drawn once", () => {
  const card = (v) => ({ style: { contentVisibility: v } });
  it("the ones not known yet, in the list's order; a card with an open menu (it skips nothing) is left alone", () => {
    const a = card("auto"), b = card("auto"), open = card(""), c = card("auto");
    expect(unknownOf([a, open, b, c], new WeakSet([a]))).toEqual([b, c]);
    expect(unknownOf([a, open, b, c], new WeakSet([a, b, c]))).toEqual([]);
  });
});

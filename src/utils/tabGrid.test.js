import { describe, it, expect } from "vitest";
import { tabGrid } from "./tabGrid";
describe("tabGrid", () => {
  it("keeps four or fewer tabs on one row", () => {
    expect(tabGrid(4)).toEqual({ cols: 4, spans: [1, 1, 1, 1], rows: 1 });
    expect(tabGrid(3).rows).toBe(1);
  });
  it("puts five tabs on two rows, 3 over 2, each row filling the width", () => {
    expect(tabGrid(5)).toEqual({ cols: 6, spans: [2, 2, 2, 3, 3], rows: 2 });
    expect(tabGrid(6)).toEqual({ cols: 3, spans: [1, 1, 1, 1, 1, 1], rows: 2 });
    const g = tabGrid(7); expect(g.spans.slice(0, 4).reduce((a, b) => a + b)).toBe(g.cols); expect(g.spans.slice(4).reduce((a, b) => a + b)).toBe(g.cols);
  });
});

import { describe, it, expect } from "vitest";
import { nameMatchesFirst } from "./popularSneakers";
const P = (id, name) => ({ id, name });
const list = [P(1, "Air Jordan pink"), P(2, "Air Jordan 1 Low Pink Cream"), P(3, "Air Jordan 4 Retro White Vivid Pink"), P(4, "Jordan 4 pink"), P(5, "Jordan 4")];
describe("nameMatchesFirst", () => {
  it("exact name first, then all-words, then the rest, each in its own order", () => {
    expect(nameMatchesFirst(list, "Jordan 4 pink").map((p) => p.id)).toEqual([4, 3, 1, 2, 5]);
    expect(nameMatchesFirst(list, "  jordan   4 PINK ").map((p) => p.id)[0]).toBe(4);
  });
  it("a shorter query: its exact name leads, longer names holding it follow", () => {
    expect(nameMatchesFirst(list, "jordan 4").map((p) => p.id).slice(0, 3)).toEqual([5, 3, 4]);
  });
  it("matches whole words: 4 is not 14 or 2024, and the last word may be half typed", () => {
    const l = [P(1, "Air Jordan 14 Retro"), P(2, "Jordan 4 pink"), P(3, "Jordan 2024 pink"), P(4, "Jordan 4 Retro")];
    expect(nameMatchesFirst(l, "jordan 4 pin").map((p) => p.id)[0]).toBe(2);
    const r = nameMatchesFirst(l, "jordan 4").map((p) => p.id);
    expect(r.slice(0, 2).sort()).toEqual([2, 4]);
  });
  it("no query, a code, or nothing matching leaves the list alone", () => {
    expect(nameMatchesFirst(list, "")).toBe(list);
    expect(nameMatchesFirst(list, "00041624")).toBe(list);
    expect(nameMatchesFirst(list, "zzz")).toBe(list);
  });
});

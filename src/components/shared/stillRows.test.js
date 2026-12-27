// A long list that never moves by itself (Junid, 27 Dec 2026): what is on the screen keeps its place when heights turn out
// different, when rows come in above, and when the row he looks at is gone.
import { describe, it, expect } from "vitest";
import { debtAfter, heightGuess } from "./stillRows";
const sums = (h) => h.reduce((o, x) => [...o, o[o.length - 1] + x], [0]);
const at = (i, off, debt) => off[i] - debt; // where a row stands in the list as drawn
describe("the row on the screen stays where it is", () => {
  const keys = ["a", "b", "c", "d"], offsets = sums([150, 150, 150, 150]);
  it("a row above turns out taller", () => {
    const now = sums([210, 270, 150, 150]), debt = debtAfter({ keys, offsets, debt: 0, pin: 2 }, keys, now);
    expect(at(2, now, debt)).toBe(at(2, offsets, 0));
  });
  it("new rows above, on top of a difference already carried", () => {
    const k2 = ["n1", "n2", ...keys], now = sums([200, 200, 150, 150, 150, 150]);
    expect(at(4, now, debtAfter({ keys, offsets, debt: 40, pin: 2 }, k2, now))).toBe(at(2, offsets, 40));
  });
  it("the row itself is gone: the next one keeps its place", () => {
    const now = sums([150, 150, 150]);
    expect(at(2, now, debtAfter({ keys, offsets, debt: 0, pin: 2 }, ["a", "b", "d"], now))).toBe(at(3, offsets, 0));
  });
  it("the whole list is above the screen: what follows it stays", () => {
    const now = sums([210, 210, 210, 210]);
    expect(at(4, now, debtAfter({ keys, offsets, debt: 0, pin: 4 }, keys, now))).toBe(600);
  });
  it("the list begins on the screen: it simply grows downwards", () => { expect(debtAfter({ keys, offsets, debt: 0, pin: 0 }, keys, sums([300, 1, 1, 1]))).toBe(0); });
});
it("a row not drawn yet is as tall as those that look like it", () => {
  const g = heightGuess(new Map([["a", 200], ["b", 220], ["c", 300]]), (r) => r.k, [{ pid: "a", k: 1 }, { pid: "b", k: 1 }, { pid: "c", k: 2 }], 150);
  expect([g({ k: 1 }), g({ k: 2 }), g({ k: 3 })]).toEqual([210, 300, 240]);
  expect(heightGuess(new Map(), () => 1, [], 150)({})).toBe(150);
});

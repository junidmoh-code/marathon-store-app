// A long list that never moves by itself (Junid, 27 Dec 2026): what is on the screen keeps its place when heights turn out
// different, when rows come in above, and when the row he looks at is gone.
import { describe, it, expect } from "vitest";
import { debtAfter, firstWithRoom, heightLearner, trickle } from "./stillRows";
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
  const g = heightLearner((r) => r.k, 150);
  expect(g.guess({ k: 1 })).toBe(150);
  g.add({ k: 1 }, 200); g.add({ k: 1 }, 220); g.add({ k: 2 }, 300);
  expect([g.guess({ k: 1 }), g.guess({ k: 2 }), g.guess({ k: 3 })]).toEqual([210, 300, 240]);
});

// A phone that has to draw many cards at once paints them too late: on film the photo stood alone (27 Dec 2026).
it("rows are added a few at a time, those on the screen at once", () => {
  expect(trickle(null, [0, 20], [3, 8], 4)).toEqual([3, 8, true]);              // first the screen
  expect(trickle([3, 8], [0, 20], [3, 8], 4)).toEqual([0, 12, true]);           // then four at each end
  expect(trickle([0, 12], [0, 20], [3, 8], 0)).toEqual([0, 12, true]);          // none in the same frame again
  expect(trickle([0, 20], [0, 20], [3, 8], 4)).toEqual([0, 20, false]);         // done: nothing more to come
  expect(trickle([0, 12], [6, 30], [10, 18], 0)).toEqual([6, 18, true]);        // the screen is never short of a row
  expect(trickle([0, 12], [90, 120], [95, 101], 4)).toEqual([95, 101, true]);   // far away: from there on
});
it("rows that came in above are not drawn before the page has room for them (after Refresh the cards stepped down 271 px, twice)", () => {
  const offsets = sums([271, 271, 200, 200, 200, 200]);
  for (const debt of [542, 300, 14, 0, -40]) for (const from of [0, 1, 2, 3]) {
    const s = firstWithRoom(offsets, from, 6, debt);
    expect(at(s, offsets, debt)).toBeGreaterThanOrEqual(0);        // nothing is pushed down
    expect(s === from || at(s - 1, offsets, debt) < 0).toBe(true); // and no more rows are left out than that
  }
  expect(firstWithRoom([0, 50, 90], 0, 2, 500)).toBe(1);           // never an empty list
});

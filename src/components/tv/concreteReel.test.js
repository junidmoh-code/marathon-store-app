// The reel of the Concrete TV: who is in the light, who comes next, and never
// the same order twice in a window.
import { test, expect } from "vitest";
import { advance, emptyReel, reelRows, rowIdentity, LIT_LONG, LIT_SHORT, PLAIN, REST_MS, TURN_MS, FADE_MS } from "./concreteReel";
import { buildColumn } from "./queueBoardRows";

const SEATS = { LIT_LONG, LIT_SHORT, PLAIN };
const many = (n) => Array.from({ length: n }, (_, i) => `n${n - i}`); // newest first

// Runs a reel the way the board does, checking every single frame.
function run(seats, ids) {
  let f = advance(emptyReel(), ids, seats);
  const lit = [];
  const check = () => {
    const { state } = f;
    const here = state.items.map((it) => it.id);
    expect(new Set(here).size, `twice in the window: ${here}`).toBe(here.length);
    expect(here.length).toBeLessThanOrEqual(seats.max - seats.min + 3);
    if (state.phase === "rest" && ids.length) {
      expect(state.items.filter((it) => it.slot === 0 && it.on).map((it) => it.id)).toEqual([state.cur]);
      if (lit.at(-1) !== state.cur) lit.push(state.cur);
    }
  };
  check();
  return {
    lit, get state() { return f.state; }, get ms() { return f.ms; },
    tick(times = 1) { for (let i = 0; i < times && f.ms !== null; i++) { f = advance(f.state, ids, seats); check(); } return this; },
    untilRest() { let i = 0; do { this.tick(); } while (f.state.phase !== "rest" && f.ms !== null && ++i < 20); expect(f.state.phase).toMatch(/rest|idle/); return this; },
    set(next) { ids = next; if (f.state.phase === "rest" || (f.state.phase === "idle" && f.ms === null)) { f = advance(f.state, ids, seats, { timer: false }); check(); } return this; },
  };
}

for (const [name, seats] of [["incoming", LIT_LONG], ["ready", LIT_SHORT]]) {
  test(`${name}: the newest starts in the light and the reel goes round everyone, newest to oldest`, () => {
    for (const n of [2, 3, 4, 5, 6, 30]) {
      const ids = many(n), r = run(seats, ids);
      for (let i = 0; i < n; i++) r.untilRest();
      expect(r.lit, `${n} orders`).toEqual([...ids, ids[0]]);
    }
  });
}

test("one order rests in the light; none leaves the window empty; neither keeps a timer", () => {
  for (const seats of [LIT_LONG, LIT_SHORT, PLAIN]) {
    const one = run(seats, ["a"]);
    expect(one.state.items.map((it) => [it.id, it.slot])).toEqual([["a", 0]]);
    expect(one.ms).toBe(null);
    const none = run(seats, []);
    expect(none.state.items).toEqual([]);
    expect(none.ms).toBe(null);
  }
});

test("a new order takes the light next, then the next newest, and so on round", () => {
  for (const n of [1, 2, 3, 4, 8]) for (const seats of [LIT_LONG, LIT_SHORT]) {
    const ids = many(n), r = run(seats, ids);
    if (n > 1) r.untilRest(); // somewhere in the round
    r.set(["NEW", ...ids]).untilRest();
    expect(r.state.cur).toBe("NEW");
    const from = r.lit.length;
    for (let i = 0; i < n; i++) r.untilRest();
    expect(r.lit.slice(from), `${n} waiting`).toEqual(ids);
  }
});

test("several at once: newest first, each gets its turn", () => {
  const ids = many(5), r = run(LIT_LONG, ids);
  r.untilRest().set(["N3", "N2", "N1", ...ids]);
  for (let i = 0; i < 4; i++) r.untilRest();
  expect(r.lit.slice(-4)).toEqual(["N3", "N2", "N1", "n5"]);
});

test("an order that arrives in the middle of a turn waits for the turn to finish, then takes the light", () => {
  const ids = many(6), r = run(LIT_LONG, ids);
  r.tick(); // the rest is over: turning
  expect(r.state.phase).toBe("turn");
  const before = r.state;
  r.set(["NEW", ...ids]);
  expect(r.state).toBe(before); // not interrupted
  r.untilRest();
  expect(r.state.cur).toBe("NEW");
});

test("an order that leaves while lit fades, and the next moves in", () => {
  for (const n of [2, 3, 4, 7]) {
    const ids = many(n), r = run(LIT_LONG, ids);
    r.set(ids.slice(1));
    expect(r.state.items.find((it) => it.id === ids[0]).on).toBe(false);
    expect(r.state.items.find((it) => it.id === ids[0]).slot).toBe(0); // where it was
    r.untilRest();
    expect(r.state.cur).toBe(ids[1]);
    expect(r.state.items.some((it) => it.id === ids[0])).toBe(false);
  }
});

test("the last order leaves: an empty window; and one that comes later is lit", () => {
  for (const seats of Object.values(SEATS)) {
    const r = run(seats, ["a"]);
    r.set([]).tick(3);
    expect(r.state.items).toEqual([]);
    expect(r.ms).toBe(null);
    r.set(["b"]);
    if (r.ms !== null) r.untilRest();
    expect(r.state.items.filter((it) => it.on).map((it) => [it.id, it.slot])).toEqual([["b", 0]]);
  }
});

test("OUT OF STOCK: up to three stand still, newest on top; more than three go round", () => {
  for (const n of [1, 2, 3]) {
    const r = run(PLAIN, many(n));
    expect(r.ms).toBe(null);
    expect(r.state.items.map((it) => it.id)).toEqual(many(n));
  }
  for (const n of [4, 5, 30]) {
    const ids = many(n), r = run(PLAIN, ids);
    for (let i = 0; i < n; i++) r.untilRest();
    expect(r.lit).toEqual([...ids, ids[0]]);
  }
  const r = run(PLAIN, many(4));
  r.untilRest().set(["n4", "n3", "n1"]).tick(6);
  expect(r.state.items.filter((it) => it.on).sort((a, b) => a.slot - b.slot).map((it) => it.id)).toEqual(["n4", "n3", "n1"]);
  r.set(["NEW", "n4", "n3"]).tick(6);
  expect(r.state.items.filter((it) => it.on).sort((a, b) => a.slot - b.slot).map((it) => it.id)).toEqual(["NEW", "n4", "n3"]);
});

test("orders coming and going at random for a day: always someone in the light, never anyone twice", () => {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const seats of Object.values(SEATS)) {
    let ids = [], n = 0; const r = run(seats, ids);
    for (let i = 0; i < 6000; i++) {
      const x = rnd();
      if (x < 0.12) ids = [`o${++n}`, ...ids];
      else if (x < 0.24 && ids.length) ids = ids.filter((_, k) => k !== Math.floor(rnd() * ids.length));
      if (x < 0.24) r.set(ids);
      r.tick();
    }
    r.set(ids = ["last", ...ids]).tick(12);
    expect(r.state.items.some((it) => it.id === "last") || ids.length > 5).toBe(true);
  }
});

test("a number rests about four seconds in the light, and the turn is slow", () => {
  const r = run(LIT_LONG, many(8));
  expect(r.ms).toBe(REST_MS);
  let rest = 0; r.tick(); expect(r.ms).toBe(TURN_MS); r.tick();
  while (r.state.phase !== "turn") { rest += r.ms; r.tick(); }
  expect(rest).toBeGreaterThanOrEqual(REST_MS - 2 * FADE_MS);
  expect(rest).toBeLessThanOrEqual(REST_MS + FADE_MS);
});

test("an order keeps its identity when its position changes; the same number on two days is two orders", () => {
  const at = (id, m, extra) => ({ id, status: "incoming", createdAt: new Date(Date.UTC(2026, 11, 27, 9, m)).toISOString(), ...extra });
  const before = reelRows(buildColumn([at("C041", 1), at("P038", 2)], "incoming", 0));
  const later = reelRows(buildColumn([at("C041", 1), at("P038", 2), at("L-361", 3, { isLayby: true })], "incoming", 0));
  expect(later.map((r) => r.number)).toEqual(["L-361", "P038", "C041"]);
  expect(later.slice(1)).toEqual(before);
  expect(rowIdentity({ key: "071:123::4" })).not.toBe(rowIdentity({ key: "071:999::4" }));
});

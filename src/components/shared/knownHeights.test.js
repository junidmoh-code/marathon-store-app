import { describe, it, expect } from "vitest";
import { unknownOf, roomKey, roomFor, learnRoom } from "./knownHeights.js";

describe("knownHeights: which cards are still drawn once", () => {
  const card = (v) => ({ style: { contentVisibility: v } });
  it("the ones not known yet, in the list's order; a card with an open menu (it skips nothing) is left alone", () => {
    const a = card("auto"), b = card("auto"), open = card(""), c = card("auto");
    expect(unknownOf([a, open, b, c], new WeakSet([a]))).toEqual([b, c]);
    expect(unknownOf([a, open, b, c], new WeakSet([a, b, c]))).toEqual([]);
  });
});

describe("knownHeights: the room held for a card not drawn yet", () => {
  it("its height of last time, for the same card, columns and list; else the guess", () => {
    const k = roomKey("queue", 1, "o1");
    expect(roomFor(k)).toBe("auto 240px");
    learnRoom(k, 154); learnRoom(roomKey("queue", 1, "o2"), 0);
    expect(roomFor(k)).toBe("auto 154px");
    expect(roomFor(roomKey("queue", 2, "o1"))).toBe("auto 240px"); expect(roomFor(roomKey("queue", 1, "o2"))).toBe("auto 240px");
  });
});

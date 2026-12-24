import { describe, it, expect } from "vitest";
import { concreteMirror, concreteCount, isPineDesignerRow, PINE_DESTS } from "./pineDesignerCore";
import { groupHub3Cards, sendLines, initialChoice } from "./hub3PullCore";
import { sourceQueueLists } from "./firstBatchCore";

const MIRROR = {
  a: { source: "hub2", productId: "g", size: "7", qty: 2, createdAt: "2026-12-05T20:00:00Z" },
  b: { source: "hub2", productId: "g", size: "6", qty: 1, createdAt: "2026-12-05T20:00:00Z" },
  c: { source: "hub1", productId: "p", size: "9", qty: 1, createdAt: "2026-12-05T20:00:00Z" },
};

describe("Concrete tab (Pine designer move, Junid 5 Dec 2026)", () => {
  it("each hub sees only its own rows, shaped as cards going to Hub 3", () => {
    expect(Object.keys(concreteMirror(MIRROR, "hub2")).sort()).toEqual(["a", "b"]);
    expect(concreteCount(MIRROR, "hub1")).toBe(1);
    expect(concreteCount(MIRROR, "hub3")).toBe(0);
    const cards = groupHub3Cards(concreteMirror(MIRROR, "hub2"), new Set(), PINE_DESTS);
    expect(cards).toHaveLength(1);
    expect(cards[0].dest).toBe("hub3");
    expect(cards[0].lines.map((l) => l.size)).toEqual(["6", "7"]);
  });
  it("the Hub 3 tab's own grouping is unchanged (Hub 1 / Hub 2 only by default)", () => {
    expect(groupHub3Cards(concreteMirror(MIRROR, "hub2"))).toHaveLength(0);
  });
  it("send all / fewer / reject turns into one line per size; the start is capped by the hub's count", () => {
    const [card] = groupHub3Cards(concreteMirror(MIRROR, "hub2"), new Set(), PINE_DESTS);
    const choice = initialChoice(card, (l) => (l.size === "7" ? 1 : 5));
    expect(sendLines(card, choice)).toEqual([{ requestId: "b", send: 1 }, { requestId: "a", send: 1 }]);
  });
  it("a Pine designer row never lands on a Source pick list", () => {
    const row = { status: "open", productId: "g", requestingLocation: "hub3", createdFrom: { via: "pine_designer" } };
    expect(isPineDesignerRow(row)).toBe(true);
    expect(sourceQueueLists(row, new Set())).toBe(false);
    expect(sourceQueueLists({ ...row, createdFrom: { engine: true } }, new Set())).toBe(true);
  });
});

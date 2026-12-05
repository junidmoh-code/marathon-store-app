import { describe, it, expect } from "vitest";
import { groupHub3Cards, initialChoice, stepChoice, sendLines, countByDest, pickSubTab } from "./hub3PullCore";

const mirror = {
  a: { dest: "hub1", productId: "p1", size: "8", qty: 2, createdAt: "2026-12-05T10:00" },
  b: { dest: "hub1", productId: "p1", size: "6", qty: 1, createdAt: "2026-12-05T09:00" },
  c: { dest: "hub2", productId: "p1", size: "7", qty: 1, createdAt: "2026-12-05T11:00" },
  d: { dest: "central", productId: "p2", size: "7", qty: 1 },
};

describe("Hub 3 tab core", () => {
  it("one card per product and destination, sizes in order, oldest first, hidden ids gone", () => {
    const cards = groupHub3Cards(mirror);
    expect(cards.map((c) => c.key)).toEqual(["p1|hub1", "p1|hub2"]);
    expect(cards[0].lines.map((l) => l.size)).toEqual(["6", "8"]);
    expect(groupHub3Cards(mirror, new Set(["a", "b"])).map((c) => c.key)).toEqual(["p1|hub2"]);
  });
  it("full amount by default; stepper stays within 0..asked; 0 rejects", () => {
    const card = groupHub3Cards(mirror)[0];
    let ch = initialChoice(card);
    expect(sendLines(card, ch)).toEqual([{ requestId: "b", send: 1 }, { requestId: "a", send: 2 }]);
    ch = stepChoice(ch, card.lines[1], +1);
    expect(ch.a).toBe(2);
    ch = stepChoice(stepChoice(stepChoice(ch, card.lines[1], -1), card.lines[1], -1), card.lines[1], -1);
    expect(ch.a).toBe(0);
    expect(sendLines(card, ch)[1]).toEqual({ requestId: "a", send: 0 });
  });
});

describe("stepper cap at Hub 3's count", () => {
  it("starts at the count when lower, and + stops there", () => {
    const card = groupHub3Cards({ a: { dest: "hub1", productId: "p1", size: "8", qty: 3 } })[0];
    const ch = initialChoice(card, () => 1);
    expect(ch.a).toBe(1);
    expect(stepChoice(ch, card.lines[0], +1, 1).a).toBe(1);
    expect(stepChoice(ch, card.lines[0], +1).a).toBe(2);
  });
});

describe("Hub 1 / Hub 2 sub-tabs", () => {
  const m = { a: { dest: "hub1", productId: "p", size: "8", qty: 1 }, b: { dest: "hub1", productId: "q", size: "9", qty: 2 }, c: { dest: "hub2", productId: "p", size: "7", qty: 1 } };
  it("counts each hub's open sizes, adding up to the tab badge, minus answered ones", () => {
    expect(countByDest(m)).toEqual({ hub1: 2, hub2: 1 });
    expect(countByDest(m, new Set(["a"]))).toEqual({ hub1: 1, hub2: 1 });
  });
  it("shows the tapped hub; before any tap, the first hub with anything asked", () => {
    expect(pickSubTab("hub2", { hub1: 2, hub2: 0 })).toBe("hub2");
    expect(pickSubTab(null, { hub1: 0, hub2: 3 })).toBe("hub2");
    expect(pickSubTab(null, { hub1: 1, hub2: 3 })).toBe("hub1");
    expect(pickSubTab(null, { hub1: 0, hub2: 0 })).toBe("hub1");
  });
});

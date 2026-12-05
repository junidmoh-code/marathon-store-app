// withoutUnverified — the one subtraction every website quantity path makes (Junid, 5 Dec 2026).
import { describe, it, expect } from "vitest";
import { withoutUnverified, unverifiedStands } from "./pickableStock.mjs";
import { networkTotals } from "./inventory.mjs";

const tree = () => ({ central: { p1: { "8": { qty: 3 }, "9": { qty: 1 } } }, hub2: { p1: { "8": { qty: 2 } } } });

describe("withoutUnverified", () => {
  it("takes the marked units off that cell only", () => {
    const { tree: t, hidden } = withoutUnverified(tree(), "p1", { "8": { central: { qty: 2, at: 1 } } });
    expect(t.central.p1["8"].qty).toBe(1);
    expect(t.central.p1["9"].qty).toBe(1);
    expect(t.hub2.p1["8"].qty).toBe(2);
    expect(hidden).toEqual([{ loc: "central", sizeKey: "8", qty: 2, why: "unverified" }]);
    expect(networkTotals(t, "p1", ["8", "9"])["8"]).toBe(3);
  });
  it("never below 0, and the input tree is never mutated", () => {
    const src = tree();
    const { tree: t } = withoutUnverified(src, "p1", { "9": { central: { qty: 5, at: 1 } } });
    expect(t.central.p1["9"].qty).toBe(0);
    expect(src.central.p1["9"].qty).toBe(1);
  });
  it("no node, or a node for absent cells → the same tree object", () => {
    const src = tree();
    expect(withoutUnverified(src, "p1", null).tree).toBe(src);
    expect(withoutUnverified(src, "p1", { "10": { central: { qty: 1, at: 1 } } }).tree).toBe(src);
  });
  it("a shelf check after the mark ends it; one before does not", () => {
    expect(unverifiedStands({ qty: 2, at: 1000 }, { qty: 2, checkedAt: new Date(2000).toISOString() })).toBe(0);
    expect(unverifiedStands({ qty: 2, at: 3000 }, { qty: 2, checkedAt: new Date(2000).toISOString() })).toBe(2);
    expect(unverifiedStands({ qty: 0, at: 1 }, { qty: 2 })).toBe(0);
  });
});

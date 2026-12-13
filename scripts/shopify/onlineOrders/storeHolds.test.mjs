// A store customer order's reserved unit is never routed to a website order (S76-WEBSTOCK, Junid 13 Dec 2026).
import { describe, it, expect } from "vitest";
import { mergeStoreHolds } from "./poll.mjs";
import { availableAt } from "./routing.mjs";

describe("mergeStoreHolds + availableAt", () => {
  const web = { o1: { qty: 1, ref: "#1801", locs: { hub2: 1 } } };
  const store = { o042_1: { qty: 1, ref: "#042", locs: { hub2: 1 }, kind: "store_order" } };
  it("both kinds of hold come off the shelf they sit on", () => {
    const free = availableAt({ stockQty: { hub2: 2, trophy: 1 }, holdsCell: mergeStoreHolds(web, store), orderId: "o9" });
    expect(free.hub2).toBe(0);
    expect(free.trophy).toBe(1);
  });
  it("a website order's own rows are still its own; a store hold never is", () => {
    const free = availableAt({ stockQty: { hub2: 2 }, holdsCell: mergeStoreHolds(web, store), orderId: "o1" });
    expect(free.hub2).toBe(1);
    const sneaky = availableAt({ stockQty: { hub2: 1 }, holdsCell: mergeStoreHolds(null, store), orderId: "o042_1" });
    expect(sneaky.hub2).toBe(0);
  });
  it("no store holds → the website cell exactly as it was", () => {
    expect(mergeStoreHolds(web, null)).toBe(web);
    expect(mergeStoreHolds(null, null)).toBe(null);
  });
});

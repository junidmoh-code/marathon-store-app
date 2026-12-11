// S68 (Junid, 11 Dec 2026): while a display request is open the shoe leaves
// the Display Register list and nothing raises a second one — including the
// new-stock requests, which name a division and no shop (#005, #012, #013).
import { describe, it, expect } from "vitest";
import { hasOpenDisplayRequest, otherOpenDisplayRequests, requestClashKeys } from "./displayRowCore";
import { wallRequestsFor, withIndexedRequests, WALL_WALK_STATUS } from "./displayRequestCore";

const NOW = Date.parse("2026-12-11T09:00:00.000Z");
const division = { id: "005", productId: "p1", requestDisplayPartner: true, destShop: null, displayDivision: 2,
  status: WALL_WALK_STATUS, createdAt: "2026-12-11T05:54:00.000Z", displayRefillScheduledAt: "2026-12-11T05:54:00.000Z", displayRefillStatus: null };
const shop = { ...division, id: "090", destShop: "trophy", displayDivision: null };
const requested = (orders, store) => wallRequestsFor(orders, store, NOW).filter((r) => r.state === "requested").map((r) => r.productId);

describe("a division request covers both shops of its division", () => {
  it("takes the shoe off Marathon PE's and Trophy's lists, not Concrete's", () => {
    expect(requested([division], "marathon-pe")).toEqual(["p1"]);
    expect(requested([division], "trophy")).toEqual(["p1"]);
    expect(requested([division], "concrete")).toEqual([]);
  });

  it("comes back once Refilled or Stock Depleted", () => {
    for (const status of ["refilled", "stockDepleted"]) {
      const done = { ...division, displayRefillStatus: status, displayRefilledAt: "2026-12-11T08:00:00.000Z", displayRefillStockDepletedAt: "2026-12-11T08:00:00.000Z" };
      expect(requested([done], "trophy")).toEqual([]);
      expect(hasOpenDisplayRequest([done], { store: "trophy", productId: "p1" })).toBe(false);
    }
  });

  it("blocks a shop's request, and a shop's request blocks re-opening the division's", () => {
    expect(hasOpenDisplayRequest([division], { store: "marathon-pe", productId: "p1" })).toBe(true);
    expect(hasOpenDisplayRequest([division], { store: "concrete", productId: "p1" })).toBe(false);
    expect(otherOpenDisplayRequests([shop], { store: null, division: 2, productId: "p1", exceptId: "005" }).map((o) => o.id)).toEqual(["090"]);
  });

  it("one shop's request does not block the other shop of the division", () => {
    expect(hasOpenDisplayRequest([shop], { store: "marathon-pe", productId: "p1" })).toBe(false);
  });

  it("an order never blocks itself", () => {
    expect(hasOpenDisplayRequest([division], { division: 2, productId: "p1", exceptId: "005" })).toBe(false);
  });

  it("the keys", () => {
    expect(requestClashKeys({ store: "trophy" })).toEqual(["trophy", "division_2"]);
    expect(requestClashKeys({ division: 2 }).sort()).toEqual(["division_2", "marathon-pe", "trophy"]);
    expect(requestClashKeys({})).toEqual([]);
  });
});

describe("the mirror fills what a shop-bound feed cannot hold", () => {
  const index = { division_2: { p1: { "005": { open: true, at: division.createdAt, hub: "hub2" } } } };

  it("hides the shoe and blocks a second request", () => {
    const merged = withIndexedRequests([], index);
    expect(requested(merged, "trophy")).toEqual(["p1"]);
    expect(hasOpenDisplayRequest(merged, { store: "trophy", productId: "p1" })).toBe(true);
  });

  it("an order the device holds wins over the mirror (a just-closed one stays closed)", () => {
    const merged = withIndexedRequests([{ ...division, displayRefillStatus: "refilled" }], index);
    expect(hasOpenDisplayRequest(merged, { store: "trophy", productId: "p1" })).toBe(false);
  });

  it("a newer order under a reused number is not hidden by yesterday's closed one", () => {
    const old = { ...shop, id: "005", productId: "zz", createdAt: "2026-12-10T05:00:00.000Z", displayRefillStatus: "refilled" };
    expect(hasOpenDisplayRequest(withIndexedRequests([old], index), { store: "trophy", productId: "p1" })).toBe(true);
  });

  it("nothing mirrored hands back the same list", () => {
    const orders = [shop];
    expect(withIndexedRequests(orders, {})).toBe(orders);
  });
});

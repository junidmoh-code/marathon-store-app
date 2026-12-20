import { describe, it, expect } from "vitest";
import { withoutBehindLegs, BEHIND_GRACE_MS } from "../servingDecision";

const legs = ["products", "stock", "orders"];
describe("a copy that is behind does not answer the product list", () => {
  it("keeps everything while caught up, or inside the grace", () => {
    expect(withoutBehindLegs(legs, { behind: false, behindSince: null, now: 1e9 })).toEqual(legs);
    expect(withoutBehindLegs(legs, { behind: true, behindSince: 1e9 - BEHIND_GRACE_MS, now: 1e9 })).toEqual(legs);
  });
  it("reads products live once it has been behind longer than the grace", () => {
    expect(withoutBehindLegs(legs, { behind: true, behindSince: 1e9 - BEHIND_GRACE_MS - 1, now: 1e9 })).toEqual(["stock", "orders"]);
  });
  it("does not touch any other leg (refill, orders, stock keep their own rules)", () => {
    expect(withoutBehindLegs(["stock", "refills"], { behind: true, behindSince: 0, now: 1e9 })).toEqual(["stock", "refills"]);
  });
});

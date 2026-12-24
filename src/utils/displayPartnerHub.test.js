// S99: a Display Partner request from a Pine or Concrete device goes to Hub 3, as a normal order does.
import { describe, it, expect } from "vitest";
import { normalizeNetwork } from "./networkRegistry";
import { placementHub } from "./sectionRouting";

const NET = normalizeNetwork(null);
const SHOE = { id: "p1", name: "Nike Shox", categoryKey: "sneakers" };
describe("S99 where a Display Partner request lands", () => {
  for (const shop of ["concrete", "marathon-pine"]) {
    it(`${shop} → hub3`, () => expect(placementHub(NET, shop, SHOE, () => null)).toBe("hub3"));
  }
  it("Marathon shops keep the product's own hub (legacy rule, untouched)", () => {
    expect(placementHub(NET, "trophy", SHOE, () => "hub2")).toBe("hub2");
    expect(placementHub(NET, "marathon-pe", SHOE, () => "hub1")).toBe("hub1");
  });
});

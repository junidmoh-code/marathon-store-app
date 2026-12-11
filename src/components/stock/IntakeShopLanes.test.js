import { describe, it, expect, vi } from "vitest";
vi.mock("../../firebase", () => ({ database: {}, auth: {}, functions: {} }));
vi.mock("./RefillQueue", () => ({ default: () => null }));
vi.mock("./useStock", () => ({ useRefillRequests: () => [] }));
const { isIntakeShopRow } = await import("./IntakeShopLanes");

const row = (over = {}) => ({ id: "r1", productId: "p1", size: "M", qty: 2, status: "open", requestingLocation: "trophy",
  createdFrom: { firstBatch: true, intake: true, solveId: "in_p1", source: "central", hub: "hub2" }, ...over });

describe("S66 intake shop lanes: only open intake rows for Marathon PE / Trophy", () => {
  it("lists an open intake row for Trophy and Marathon PE", () => {
    expect(isIntakeShopRow(row())).toBe(true);
    expect(isIntakeShopRow(row({ requestingLocation: "marathon-pe" }))).toBe(true);
  });
  it("never an ordinary first batch, a closed row, another shop, or a fully covered row", () => {
    expect(isIntakeShopRow(row({ createdFrom: { firstBatch: true, solveId: "fb_1" } }))).toBe(false);
    expect(isIntakeShopRow(row({ status: "fulfilled" }))).toBe(false);
    expect(isIntakeShopRow(row({ requestingLocation: "concrete" }))).toBe(false);
    expect(isIntakeShopRow(row({ transferCover: { m1: 2 }, transferCoverQty: 2 }))).toBe(false);
  });
});

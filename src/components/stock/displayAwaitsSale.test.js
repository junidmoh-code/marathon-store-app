// S34 (Junid, 9 Dec 2026): sending a display partner raises nothing and leaves
// the wall's record standing; only the till's sale does (displayOnSale.js).
import { describe, it, expect } from "vitest";
import { awaitsDisplaySale, isOpenDisplayRequest } from "./displayRowCore";
import { slotsAfterOrderExits } from "./displayPairCore";

const PARTNER = { id: "101", requestDisplayPartner: true, displayPairRequest: false, destShop: "trophy", productId: "p1",
  size: "8", status: "ready", createdAt: "2026-12-09T08:00:00.000Z", displayAwaitsSale: true };

describe("awaitsDisplaySale", () => {
  it("is a customer partner order — not a wall walk, division request or pull", () => {
    expect(awaitsDisplaySale(PARTNER)).toBe(true);
    expect(awaitsDisplaySale({ ...PARTNER, wallWalk: true, status: "display_request" })).toBe(false);
    expect(awaitsDisplaySale({ ...PARTNER, destShop: null, displayDivision: 2 })).toBe(false);
    expect(awaitsDisplaySale({ ...PARTNER, displayPairRequest: true })).toBe(false);
    expect(awaitsDisplaySale({ ...PARTNER, requestDisplayPartner: false })).toBe(false);
  });
  it("a sent, unsold partner is not a scheduled refill task", () => {
    expect(PARTNER.displayRefillScheduledAt).toBeUndefined();
    expect(isOpenDisplayRequest({ ...PARTNER, status: "collected" })).toBe(false);
  });
});

describe("the slot replay follows the SALE, not the request", () => {
  const SLOTS = { trophy: { p1: { size: "8", sizeKey: "8", bookedHub: "hub1", source: "registration", at: "2026-12-01T08:00:00.000Z" } } };
  const NOW = Date.parse("2026-12-09T12:00:00.000Z");
  it("a partner sent but not sold leaves the display standing", () => {
    const out = slotsAfterOrderExits(SLOTS, [PARTNER], NOW);
    expect(out.trophy.p1.sizeKey).toBe("8");
  });
  it("the till's sale (displaySoldAt) clears it", () => {
    const sold = { ...PARTNER, status: "collected", displaySoldAt: "2026-12-09T09:00:00.000Z" };
    expect(slotsAfterOrderExits(SLOTS, [sold], NOW).trophy.p1.sizeKey).toBeNull();
  });
  it("an order placed before S34 (no displayAwaitsSale) still clears at placement", () => {
    const { displayAwaitsSale, ...legacy } = PARTNER;
    expect(displayAwaitsSale).toBe(true);
    expect(slotsAfterOrderExits(SLOTS, [legacy], NOW).trophy.p1.sizeKey).toBeNull();
  });
});

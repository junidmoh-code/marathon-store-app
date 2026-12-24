import { describe, it, expect } from "vitest";
import {
  agedDisplayPair, displayPullLine, sastDayKey, displaySaleEntryPath, countDisplaySales, DISPLAY_SELL_TARGET,
} from "./displaySellCore";

const NOW = Date.parse("2026-12-10T10:00:00.000Z");
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();
const slots = (over = {}) => ({
  "marathon-pe": { p1: { productId: "p1", size: "9.5", sizeKey: "9_5", bookedHub: "hub1", at: daysAgo(15), ...over } },
});

describe("agedDisplayPair", () => {
  it("offers a hub1 display that has stood 14 days or more", () => {
    expect(agedDisplayPair(slots(), { store: "marathon-pe", productId: "p1", size: "9.5", nowMs: NOW }))
      .toMatchObject({ store: "marathon-pe", size: "9.5", days: 15 });
    expect(agedDisplayPair(slots({ at: daysAgo(14) }), { store: "marathon-pe", productId: "p1", size: "9.5", nowMs: NOW }))
      .toMatchObject({ days: 14 });
  });
  it("not before 14 days", () => {
    expect(agedDisplayPair(slots({ at: daysAgo(13.9) }), { store: "marathon-pe", productId: "p1", size: "9.5", nowMs: NOW })).toBeNull();
  });
  it("only the size on the wall, matched as a key", () => {
    expect(agedDisplayPair(slots(), { store: "marathon-pe", productId: "p1", size: " 9.5 ", nowMs: NOW })).not.toBeNull();
    expect(agedDisplayPair(slots(), { store: "marathon-pe", productId: "p1", size: "10", nowMs: NOW })).toBeNull();
  });
  it("only this shop's own wall", () => {
    expect(agedDisplayPair(slots(), { store: "trophy", productId: "p1", size: "9.5", nowMs: NOW })).toBeNull();
  });
  it("never a hub2-booked, cleared, or undated slot", () => {
    expect(agedDisplayPair(slots({ bookedHub: "hub2" }), { store: "marathon-pe", productId: "p1", size: "9.5", nowMs: NOW })).toBeNull();
    expect(agedDisplayPair(slots({ sizeKey: null }), { store: "marathon-pe", productId: "p1", size: "9.5", nowMs: NOW })).toBeNull();
    expect(agedDisplayPair(slots({ at: null }), { store: "marathon-pe", productId: "p1", size: "9.5", nowMs: NOW })).toBeNull();
    expect(agedDisplayPair(null, { store: "marathon-pe", productId: "p1", size: "9.5", nowMs: NOW })).toBeNull();
  });
});

describe("the pull line and the daily counter", () => {
  it("the line is a display-pair pull on the named wall", () => {
    expect(displayPullLine({ id: "p1" }, "9.5", "marathon-pe")).toEqual({
      product: { id: "p1" }, size: "9.5", requestDisplay: false, requestDisplayPartner: true,
      displayPairRequest: true, displayPairStore: "marathon-pe",
    });
  });
  it("days are SAST days", () => {
    expect(sastDayKey(Date.parse("2026-12-10T21:59:00Z"))).toBe("2026-12-10");
    expect(sastDayKey(Date.parse("2026-12-10T22:01:00Z"))).toBe("2026-12-11");
  });
  it("entry paths refuse unsafe ids", () => {
    expect(displaySaleEntryPath(NOW, "PE123")).toBe("settings/displaySellDaily/2026-12-10/o_PE123");
    expect(displaySaleEntryPath(NOW, "a/b")).toBeNull();
    expect(displaySaleEntryPath(NOW, "")).toBeNull();
  });
  it("counts entries that were not cancelled; target is 10", () => {
    expect(countDisplaySales({ a: { at: 1 }, b: { cancelled: true }, c: { at: 2 } })).toBe(2);
    expect(countDisplaySales(null)).toBe(0);
    expect(DISPLAY_SELL_TARGET).toBe(10);
  });
});

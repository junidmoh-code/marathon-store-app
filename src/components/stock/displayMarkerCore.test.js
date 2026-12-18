import { describe, it, expect } from "vitest";
import { sectionMarkerUnits, divisionSentUnits, displayMarkerFor, lastPairDisplay, displaySentPath, DISPLAY_SENT_MAX_AGE_MS } from "./displayMarkerCore";
import { displayUnitsByCell } from "./displayPairCore";

const slot = (size, bookedHub, at = "2026-12-12T07:35:52.112Z") => ({ size, sizeKey: String(size).replace(".", "_"), bookedHub, at, source: "registration" });
const NOW = Date.parse("2026-12-12T12:00:00.000Z");

describe("S70 marker sources", () => {
  it("#2828 shape: a PE registration at hub1 marks size 3 through the serving map", () => {
    const slots = { "marathon-pe": { p2828: slot("3", "hub1") } };
    const m = displayMarkerFor("p2828::3", { servingMap: displayUnitsByCell(slots, "hub1"), sectionMap: {}, sentMap: {} });
    expect(m.units).toBe(1);
  });
  it("a registered slot with NO hub still marks (it drew nothing before)", () => {
    const slots = { "marathon-pe": { p1: slot("7", null) } };
    expect(displayUnitsByCell(slots, "hub1")["p1::7"]).toBeUndefined();
    const sec = sectionMarkerUnits(slots, ["marathon-pe", "trophy"]);
    expect(displayMarkerFor("p1::7", { servingMap: displayUnitsByCell(slots, "hub1"), sectionMap: sec, sentMap: {} }).units).toBe(1);
  });
  it("a slot booked at another hub marks; another side's wall never does", () => {
    const slots = { trophy: { p1: slot("8", "hub2") }, concrete: { p2: slot("6", "hub3") } };
    const sec = sectionMarkerUnits(slots, ["marathon-pe", "trophy"]);
    expect(sec["p1::8"].stores).toEqual(["trophy"]);
    expect(sec["p2::6"]).toBeUndefined();
  });
  it("cleared slots never mark", () => {
    const slots = { "marathon-pe": { p1: { size: null, sizeKey: null, bookedHub: "hub1" } } };
    expect(sectionMarkerUnits(slots, ["marathon-pe"])).toEqual({});
  });
  it("a sent division display marks until a shop of the division registers it", () => {
    const sent = { division_2: { p9: { productId: "p9", size: "6", sizeKey: "6", at: "2026-12-12T10:30:25.989Z" } } };
    const stores = ["marathon-pe", "trophy"];
    expect(divisionSentUnits(sent, { division: 2, slots: {}, divisionStores: stores, nowMs: NOW })["p9::6"].units).toBe(1);
    const registered = { trophy: { p9: slot("6", "hub2", "2026-12-12T10:31:00.000Z") } };
    expect(divisionSentUnits(sent, { division: 2, slots: registered, divisionStores: stores, nowMs: NOW })).toEqual({});
    // S107: a wall registered at or after the send, at ANOTHER size, is the division's one display: it cancels the sent pair
    const otherSize = { trophy: { p9: slot("5", "hub2", "2026-12-12T10:31:00.000Z") } };
    expect(divisionSentUnits(sent, { division: 2, slots: otherSize, divisionStores: stores, nowMs: NOW })).toEqual({});
    // ...but an OLDER wall does not hide a newer send whose slot write never landed
    const olderWall = { trophy: { p9: slot("5", "hub2", "2026-12-12T07:35:52.112Z") } };
    expect(divisionSentUnits(sent, { division: 2, slots: olderWall, divisionStores: stores, nowMs: NOW })["p9::6"].units).toBe(1);
    // another division's entry is not this side's
    expect(divisionSentUnits(sent, { division: 1, slots: {}, divisionStores: ["concrete"], nowMs: NOW })).toEqual({});
  });
  it("a sent entry older than two weeks stops marking", () => {
    const at = new Date(NOW - DISPLAY_SENT_MAX_AGE_MS - 1000).toISOString();
    const sent = { division_2: { p9: { size: "6", sizeKey: "6", at } } };
    expect(divisionSentUnits(sent, { division: 2, slots: {}, divisionStores: ["trophy"], nowMs: NOW })).toEqual({});
  });
  it("the path refuses unsafe segments", () => {
    expect(displaySentPath(2, "p1")).toBe("settings/displaySent/division_2/p1");
    expect(displaySentPath(2, "a/b")).toBeNull();
    expect(displaySentPath(null, "p1")).toBeNull();
  });
});

describe("S70 last pair is the display", () => {
  const slots = { "marathon-pe": { p1: slot("6", "hub1") }, trophy: { p1: slot("7", "hub1") } };
  const base = { slots, store: "marathon-pe", productId: "p1", size: "6", hub: "hub1" };
  it("hub holds 1 and this shop's display is that size → last pair", () => {
    expect(lastPairDisplay({ ...base, cellQty: 1 })).toEqual({ store: "marathon-pe", size: "6", hub: "hub1" });
  });
  it("more than one unit → behaves as today (no prompt)", () => {
    expect(lastPairDisplay({ ...base, cellQty: 2 })).toBeNull();
  });
  it("another shop's display, another size, or another hub → not last pair", () => {
    expect(lastPairDisplay({ ...base, size: "7", cellQty: 1 })).toBeNull();
    expect(lastPairDisplay({ ...base, store: "trophy", cellQty: 1 })).toBeNull();
    expect(lastPairDisplay({ ...base, hub: "hub2", cellQty: 1 })).toBeNull();
  });
  it("a display with no hub booked counts at the serving hub", () => {
    const s2 = { "marathon-pe": { p1: slot("5.5", null) } };
    expect(lastPairDisplay({ slots: s2, store: "marathon-pe", productId: "p1", size: "5.5", hub: "hub2", cellQty: 1 })).not.toBeNull();
  });
  it("zero units is not a last pair (the ✕ governs)", () => {
    expect(lastPairDisplay({ ...base, cellQty: 0 })).toBeNull();
  });
});

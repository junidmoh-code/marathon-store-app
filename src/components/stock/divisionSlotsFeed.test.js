import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { divisionSlotShops, divisionSlotPath, combineDivisionSlots } from "./divisionSlotsFeed";
import { sectionMarkerUnits, displayMarkerFor } from "./displayMarkerCore";

describe("S99 the per-division slot feed", () => {
  it("a Section 2 device (Marathon PE / Trophy) opens NO listener", () => {
    expect(divisionSlotShops(["marathon-pe", "trophy"], { onSection2Hubs: true })).toEqual([]);
  });
  it("a Pine or Concrete device reads exactly its division's two shops, never the whole node", () => {
    expect(divisionSlotShops(["marathon-pine", "concrete"])).toEqual(["concrete", "marathon-pine"]);
    expect(divisionSlotPath("concrete")).toBe("settings/displaySlots/concrete");
    expect(divisionSlotPath("")).toBeNull();
    expect(divisionSlotPath("a/b")).toBeNull();
    expect(divisionSlotPath(undefined)).toBeNull();
  });
  it("the device's own shop is never dropped", () => {
    expect(divisionSlotShops(["a", "b", "z"], { ownShop: "z" })).toEqual(["a", "z"]);
  });
  it("unsafe or missing ids and extra shops are dropped", () => {
    expect(divisionSlotShops(["a/b", "x", "y", "z"])).toEqual(["x", "y"]);
    expect(divisionSlotShops(null)).toEqual([]);
  });
  it("not settled until BOTH shops answered; an error settles as an error", () => {
    const shops = ["concrete", "marathon-pine"];
    expect(combineDivisionSlots(shops, [{ value: {}, settled: true }, { value: null, settled: false }]).settled).toBe(false);
    const ok = combineDivisionSlots(shops, [{ value: { p1: { sizeKey: "5" } }, settled: true }, { value: null, settled: true }]);
    expect(ok).toEqual({ value: { concrete: { p1: { sizeKey: "5" } }, "marathon-pine": {} }, settled: true, error: false });
    expect(combineDivisionSlots(shops, [{ settled: true, error: true }, { settled: false }])).toEqual({ value: null, settled: true, error: true });
  });
  it("a display stored under EITHER shop marks the size on both shops' devices", () => {
    const slots = combineDivisionSlots(["concrete", "marathon-pine"], [
      { value: {}, settled: true },
      { value: { p1: { size: "8", sizeKey: "8", bookedHub: "hub3", at: "2026-12-17T10:00:00Z" } }, settled: true },
    ]).value;
    const sec = sectionMarkerUnits(slots, ["concrete", "marathon-pine"]);
    expect(displayMarkerFor("p1::8", { servingMap: null, sectionMap: sec, sentMap: {}, outSize: true }).stores).toEqual(["marathon-pine"]);
  });
});

const APP = appSource();
describe("S99 wiring pins", () => {
  it("the two per-shop reads are shared usePathState listeners, off on Section 2, and the whole node is still Section 2 only", () => {
    expect(APP).toContain("usePathState(divisionSlotPath(slotShops[0]))");
    expect(APP).toContain("usePathState(divisionSlotPath(slotShops[1]))");
    expect(APP).toContain("const displaySlotsState = useDisplaySlotsState(onSection2Hubs);");
  });
  it("the repair writer still reads only the Section 2 whole-node feed", () => {
    expect(APP).toContain("const repairs = displaySlotRepairs(displaySlots, ordersForExits);");
  });
});

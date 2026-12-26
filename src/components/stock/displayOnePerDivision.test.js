// S107-DOUBLEDISPLAY: one display per product per division; the sign shows its current size only.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { oneDisplayPerDivision, sectionMarkerUnits, divisionSentUnits, displayMarkerFor } from "./displayMarkerCore";

const sec = (s) => ({ "marathon-pe": 2, trophy: 2, concrete: 1, "marathon-pine": 1 }[s] ?? null);
const sl = (size, at) => ({ size, sizeKey: String(size), at, source: "registration" });
const PE_AT = "2026-12-17T08:44:06.634Z", TR_AT = "2026-11-11T12:38:56.353Z";

describe("oneDisplayPerDivision", () => {
  it("Marathon PE 4 (newer) + Trophy 6 (older) -> only PE 4 marks", () => {
    const slots = { "marathon-pe": { p1: sl("4", PE_AT) }, trophy: { p1: sl("6", TR_AT) } };
    const out = oneDisplayPerDivision(slots, sec);
    expect(out.trophy.p1).toBeUndefined();
    expect(out["marathon-pe"].p1.sizeKey).toBe("4");
    const m = sectionMarkerUnits(out, ["marathon-pe", "trophy"]);
    expect(Object.keys(m)).toEqual(["p1::4"]);
    expect(slots.trophy.p1).toBeTruthy(); // input untouched
  });
  it("concrete + marathon-pine behave the same", () => {
    const out = oneDisplayPerDivision({ concrete: { p1: sl("6", TR_AT) }, "marathon-pine": { p1: sl("4", PE_AT) } }, sec);
    expect(out.concrete.p1).toBeUndefined();
    expect(Object.keys(sectionMarkerUnits(out, ["concrete", "marathon-pine"]))).toEqual(["p1::4"]);
  });
  it("different divisions both keep theirs", () => {
    const out = oneDisplayPerDivision({ "marathon-pe": { p1: sl("4", PE_AT) }, concrete: { p1: sl("6", TR_AT) } }, sec);
    expect(out["marathon-pe"].p1).toBeTruthy(); expect(out.concrete.p1).toBeTruthy();
  });
  it("tie goes to the greater store id; missing at loses; non-live and unknown stores pass through", () => {
    const tie = oneDisplayPerDivision({ "marathon-pe": { p1: sl("4", PE_AT) }, trophy: { p1: sl("6", PE_AT) } }, sec);
    expect(tie["marathon-pe"].p1).toBeUndefined(); expect(tie.trophy.p1).toBeTruthy();
    const noAt = oneDisplayPerDivision({ "marathon-pe": { p1: { size: "4", sizeKey: "4" } }, trophy: { p1: sl("6", TR_AT) } }, sec);
    expect(noAt["marathon-pe"].p1).toBeUndefined();
    const cleared = { size: null, sizeKey: null, prevSize: "6" };
    const pass = oneDisplayPerDivision({ "marathon-pe": { p1: sl("4", PE_AT) }, trophy: { p1: cleared }, mystery: { p1: sl("9", TR_AT) } }, sec);
    expect(pass.trophy.p1).toBe(cleared); expect(pass.mystery.p1.sizeKey).toBe("9");
  });
  it("a sent marker at 6 with a live PE slot at 4 gives no sent unit", () => {
    const sent = { division_2: { p1: { size: "6", sizeKey: "6", at: "2026-12-16T00:00:00.000Z" } } };
    const slots = { "marathon-pe": { p1: sl("4", PE_AT) } };
    expect(divisionSentUnits(sent, { division: 2, slots, divisionStores: ["marathon-pe", "trophy"], nowMs: Date.parse("2026-12-18T00:00:00Z") })).toEqual({});
  });
  it("displayMarkerFor: size 6 -> null, size 4 -> the unit (out size or not)", () => {
    const slots = oneDisplayPerDivision({ "marathon-pe": { p1: sl("4", PE_AT) }, trophy: { p1: sl("6", TR_AT) } }, sec);
    const sectionMap = sectionMarkerUnits(slots, ["marathon-pe", "trophy"]);
    for (const outSize of [false, true]) {
      expect(displayMarkerFor("p1::6", { servingMap: {}, sectionMap, sentMap: {}, outSize })).toBeNull();
      expect(displayMarkerFor("p1::4", { servingMap: {}, sectionMap, sentMap: {}, outSize })).toBeTruthy();
    }
  });
  it("App.jsx wraps displaySlotsLive with oneDisplayPerDivision", () => {
    const src = appSource();
    expect(src).toMatch(/const displaySlotsLive = useMemo\(\s*\(\) => oneDisplayPerDivision\(\s*slotsAfterOrderExits\(/);
  });
});

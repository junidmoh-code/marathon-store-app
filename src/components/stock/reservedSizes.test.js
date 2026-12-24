import { describe, it, expect } from "vitest";
import { reservedByHubFromCells, mergeReservedPromised, reservedCellInfo, reservedSizeNote } from "./reservedSizes";
import { cellAvailability, promisedKey } from "./availabilityCore";
import { sneakerBlockNoteText } from "../assistant/assistantOrderModel";

const AT = Date.UTC(2026, 11, 18, 5, 31);
const cells = { "p1/4": { web: { k1: { qty: 1, locs: { hub1: 1 }, ref: "#3678", at: AT } }, store: null } };

describe("reserved sizes in the grid", () => {
  it("maps units per hub and size", () => {
    const m = reservedByHubFromCells(cells);
    expect(m.hub1[promisedKey("p1", "4")]).toMatchObject({ held: 1, readyHeld: 0 });
    expect(m.hub2).toBeUndefined();
  });
  it("2 units, 1 reserved -> 1 free; 1 unit, 1 reserved -> 0", () => {
    const m = reservedByHubFromCells(cells).hub1;
    const merged = mergeReservedPromised({}, m);
    const mk = (qty) => ({ p1: { "4": { qty } } });
    expect(cellAvailability({ cells: mk(2), promised: merged, productId: "p1", size: "4" })).toBe(1);
    expect(cellAvailability({ cells: mk(1), promised: merged, productId: "p1", size: "4" })).toBe(0);
  });
  it("ready holds overlap ready promises: max, not sum", () => {
    const m = { [promisedKey("p1", "4")]: { held: 0, readyHeld: 1, holders: [] } };
    expect(mergeReservedPromised({ [promisedKey("p1", "4")]: 1 }, m)[promisedKey("p1", "4")]).toBe(1);
    const m2 = { [promisedKey("p1", "4")]: { held: 1, readyHeld: 1, holders: [] } };
    expect(mergeReservedPromised({ [promisedKey("p1", "4")]: 1 }, m2)[promisedKey("p1", "4")]).toBe(2);
  });
  it("identity is stable when nothing is reserved", () => {
    const base = { a: 1 };
    expect(mergeReservedPromised(base, undefined)).toBe(base);
    expect(mergeReservedPromised(base, {})).toBe(base);
  });
  it("note names the holder", () => {
    const info = reservedCellInfo(reservedByHubFromCells(cells).hub1, "p1", "4", 1);
    expect(info.allHeld).toBe(true);
    const w = { booked: 1, available: 0, hubLabel: "Hub 1", reservedHolders: info.holders };
    expect(sneakerBlockNoteText("4", w)).toBe("Size 4 at Hub 1 is reserved for website order #3678 since 18 Dec 07:31 \u2014 it can't be used for a new order.");
    expect(reservedSizeNote("4", "Hub 1", [])).toMatch(/another customer order/);
    expect(sneakerBlockNoteText("4", { booked: 1, available: 0, hubLabel: "Hub 1" })).toMatch(/20-minute hold/);
  });
});

// S76-WEBSTOCK (Junid, 13 Dec 2026): a unit reserved for a website order or for
// another store customer order can never fill a new customer order.
import { describe, it, expect } from "vitest";
import { findSubmitShortfall, submitShortfallMessage, reservedUnitsAt } from "./orderSubmitGuard";

const PID = "p1";
const cell = (qty) => () => Promise.resolve({ qty });
const line = { hub: "hub2", productId: PID, size: "9", label: "Runner" };

describe("reservedUnitsAt", () => {
  it("adds website and store holds at the one hub, ready store rows apart", () => {
    const web = { o1: { qty: 1, locs: { hub2: 1 } }, o2: { qty: 1, locs: { hub1: 1 } } };
    const store = {
      o042_1: { qty: 1, locs: { hub2: 1 }, status: "incoming", kind: "store_order" },
      o043_1: { qty: 1, locs: { hub2: 1 }, status: "ready", kind: "store_order" },
    };
    expect(reservedUnitsAt(web, store, "hub2")).toEqual({ held: 2, readyHeld: 1 });
    expect(reservedUnitsAt(web, store, "hub1")).toEqual({ held: 1, readyHeld: 0 });
    expect(reservedUnitsAt(null, null, "hub2")).toEqual({ held: 0, readyHeld: 0 });
  });
  it("a released row (fulfilled in Shopify, not yet packed) is still held", () => {
    expect(reservedUnitsAt({ o1: { qty: 1, locs: { hub2: 1 }, released: 1 } }, null, "hub2").held).toBe(1);
  });
});

describe("findSubmitShortfall with heldFor", () => {
  it("one on the shelf, reserved for a website order → refused, and says reserved", async () => {
    const r = await findSubmitShortfall({ lines: [line], readCell: cell(1), heldFor: async () => ({ held: 1, readyHeld: 0 }) });
    expect(r).toMatchObject({ reason: "short", have: 0, reserved: true });
    expect(submitShortfallMessage(r)).toMatch(/reserved for another customer order/);
  });
  it("two on the shelf, one reserved → the order places", async () => {
    const r = await findSubmitShortfall({ lines: [line], readCell: cell(2), heldFor: async () => ({ held: 1, readyHeld: 0 }) });
    expect(r).toBeNull();
  });
  it("ready holds and ready promises are the same orders: the larger counts, not the sum", async () => {
    const r = await findSubmitShortfall({ lines: [line], readCell: cell(2), promisedFor: () => 1, heldFor: async () => ({ held: 0, readyHeld: 1 }) });
    expect(r).toBeNull();
    const r2 = await findSubmitShortfall({ lines: [line], readCell: cell(2), promisedFor: () => 0, heldFor: async () => ({ held: 0, readyHeld: 2 }) });
    expect(r2).toMatchObject({ have: 0, reserved: true });
  });
  it("a failed hold read counts nothing (the cell read still stands)", async () => {
    const r = await findSubmitShortfall({ lines: [line], readCell: cell(1), heldFor: () => Promise.reject(new Error("permission_denied")) });
    expect(r).toBeNull();
  });
  it("out of stock with no holds keeps the old message", async () => {
    const r = await findSubmitShortfall({ lines: [line], readCell: cell(0), heldFor: async () => ({ held: 0, readyHeld: 0 }) });
    expect(r.reserved).toBe(false);
    expect(submitShortfallMessage(r)).toMatch(/out of stock/);
  });
});

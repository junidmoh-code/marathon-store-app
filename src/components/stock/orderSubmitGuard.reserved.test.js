// S76-WEBSTOCK (Junid, 13 Dec 2026): a unit reserved for a website order or for
// another store customer order can never fill a new customer order.
import { describe, it, expect } from "vitest";
import { findSubmitShortfall, submitShortfallMessage, reservedUnitsAt, formatHolderSince, reservedHoldersPhrase } from "./orderSubmitGuard";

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
    expect(reservedUnitsAt(web, store, "hub2")).toMatchObject({ held: 2, readyHeld: 1 });
    expect(reservedUnitsAt(web, store, "hub1")).toMatchObject({ held: 1, readyHeld: 0 });
    expect(reservedUnitsAt(null, null, "hub2")).toMatchObject({ held: 0, readyHeld: 0, holders: [] });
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

describe("S115 holders", () => {
  const AT = Date.UTC(2026, 11, 18, 5, 31); // 07:31 Johannesburg
  const web = { "19102202101909": { qty: 1, locs: { hub1: 1 }, ref: "#3678", at: AT } };
  it("formats in Johannesburg time, 24h", () => {
    expect(formatHolderSince(AT)).toBe("18 Dec 07:31");
    expect(formatHolderSince(0)).toBe("");
  });
  it("reservedUnitsAt names holders and channels", () => {
    const store = { o326_1: { qty: 1, locs: { hub1: 1 }, ref: "#326", createdAt: "2026-12-18T06:00:00.000Z", status: "incoming" } };
    const r = reservedUnitsAt({ ...web, "exchange-9": { locs: { hub1: 1 }, ref: "X1", at: AT }, "whatsapp-7": { locs: { hub1: 1 }, ref: "W1", at: AT }, o9: { locs: { hub2: 1 }, ref: "#9", at: AT } }, store, "hub1");
    expect(r.holders.map((h) => [h.ref, h.channel])).toEqual([["#3678", "website"], ["X1", "exchange"], ["W1", "WhatsApp order"], ["#326", "shop order"]]);
    expect(r.holders[3].sinceMs).toBe(Date.parse("2026-12-18T06:00:00.000Z"));
  });
  it("phrase: one, several, none", () => {
    expect(reservedHoldersPhrase([{ ref: "#3678", channel: "website", sinceMs: AT }])).toBe("website order #3678 since 18 Dec 07:31");
    expect(reservedHoldersPhrase([{ ref: "#3678", channel: "website", sinceMs: AT }, { ref: "#326", channel: "shop order", sinceMs: AT }]))
      .toBe("website order #3678 (since 18 Dec 07:31) and shop order #326 (since 18 Dec 07:31)");
    expect(reservedHoldersPhrase([])).toBe("");
  });
  it("the refusal message names the order; without holders the old sentence stays", async () => {
    const heldFor = async (hub) => ({ ...reservedUnitsAt(web, null, hub) });
    const r = await findSubmitShortfall({ lines: [{ ...line, hub: "hub1", label: "Nike air force 1 Givenchy blue and white", size: "4" }], readCell: cell(1), heldFor });
    expect(submitShortfallMessage(r, (h) => (h === "hub1" ? "Hub 1" : h))).toBe("Nike air force 1 Givenchy blue and white size 4 at Hub 1 is reserved for website order #3678 since 18 Dec 07:31 \u2014 remove it from the cart to place the rest. Nothing was placed.");
    const r2 = await findSubmitShortfall({ lines: [line], readCell: cell(1), heldFor: async () => ({ held: 1, readyHeld: 0 }) });
    expect(submitShortfallMessage(r2)).toMatch(/reserved for another customer order/);
  });
});

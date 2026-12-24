// Order Tracking covers TODAY's store orders only; website orders across days;
// never a refill line (Junid, 9 Dec 2026, S46).
import { describe, test, expect } from "vitest";
import { trackableOrders, lookupOrderByNumber, rankOrdersForNumber } from "./orderNumberLookup";

const NOW = Date.parse("2026-12-10T08:00:00Z");            // 10:00 SAST, 10 Dec
const today = (h) => `2026-12-10T${String(h).padStart(2, "0")}:00:00Z`;
const orders = [
  { id: "200", createdAt: "2026-12-09T12:00:00Z", status: "ready", destShop: "marathon-pe" },        // yesterday's #200
  { id: "P200", createdAt: today(7), status: "incoming", destShop: "marathon-pine" },                  // today's Pine #200
  { id: "012", createdAt: today(6), status: "collected", destShop: "marathon-pe" },
  { id: "R024-1", createdAt: today(7), status: "incoming", customerName: "Shop Refill" },
  { id: "R023-2", createdAt: "2026-12-08T17:00:00Z", status: "incoming", customerName: "Shop Refill" },
  { id: "FBQ", channel: "online", createdAt: "2026-12-07T09:00:00Z", status: "ready" },             // website, 3 days old
  { id: "001", createdAt: "2026-12-09T21:59:59Z", status: "ready" },                                   // 23:59:59 SAST yesterday
  { id: "002", createdAt: "2026-12-09T22:00:00Z", status: "ready" },                                   // 00:00 SAST today
];

describe("trackableOrders", () => {
  const ids = trackableOrders(orders, NOW).map((o) => o.id);
  test("today's store orders stay, yesterday's go", () => {
    expect(ids).toContain("P200");
    expect(ids).toContain("012");
    expect(ids).not.toContain("200");
  });
  test("the day boundary is midnight SAST", () => {
    expect(ids).not.toContain("001");
    expect(ids).toContain("002");
  });
  test("website orders stay trackable across days", () => expect(ids).toContain("FBQ"));
  test("refill lines never show, today's or older", () => {
    expect(ids).not.toContain("R024-1");
    expect(ids).not.toContain("R023-2");
  });
  test("a search for a number that also existed yesterday returns only today's", () => {
    const list = trackableOrders(orders, NOW);
    const res = lookupOrderByNumber(list, "200", { nowMs: NOW });
    expect(res.kind).toBe("one");
    expect(res.options[0].order.id).toBe("P200");
    expect(rankOrdersForNumber(list, "200", { nowMs: NOW }).map((o) => o.id)).toEqual(["P200"]);
  });
  test("a number only yesterday had finds nothing", () => {
    const only = [{ id: "300", createdAt: "2026-12-09T12:00:00Z", status: "ready" }];
    expect(lookupOrderByNumber(trackableOrders(only, NOW), "300", { nowMs: NOW }).kind).toBe("none");
  });
});

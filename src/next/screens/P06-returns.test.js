// P06-track Returns: today's list and search rules on made-up orders (no real names or numbers).
import { describe, expect, it } from "vitest";
import { lastThreeDays, searchReturns } from "./P06-returns.jsx";
import * as lift from "./P06-returns-lift";

const DAYS = ["2026-01-03", "2026-01-02", "2026-01-01"];
const at = (day, h = 10) => `${day}T${String(h - 2).padStart(2, "0")}:00:00.000Z`;   // SA is UTC+2
const O = [
  { id: "001", status: "ready", readyAt: at("2026-01-03", 9), customerName: "Test Customer A" },
  { id: "002", status: "collected", readyAt: at("2026-01-02"), customerName: "Test Customer B" },
  { id: "003", status: "incoming", createdAt: at("2026-01-03"), customerName: "Test Customer C" },
  { id: "004", status: "ready", readyAt: at("2025-12-30"), customerName: "Test Customer D" },
  { id: "005", status: "ready", updatedAt: at("2026-01-01"), customerName: "Test Customer E" },
  { id: "006", status: "ready", readyAt: at("2026-01-03", 11), customerName: "Test Customer A" },
];

describe("Returns list", () => {
  it("keeps Ready and Collected of the last 3 SA days, newest first", () => {
    expect(lastThreeDays(O, DAYS).map((o) => o.id)).toEqual(["006", "001", "002", "005"]);
  });
  it("search by customer name or the order key; empty search keeps all", () => {
    const l = lastThreeDays(O, DAYS);
    expect(searchReturns(l, "customer a").map((o) => o.id)).toEqual(["006", "001"]);
    expect(searchReturns(l, "  ").length).toBe(4);
    expect(searchReturns(l, "nobody")).toEqual([]);
  });
  it("a number uses the one lookup rule", () => {
    expect(searchReturns(lastThreeDays(O, DAYS), "2").map((o) => o.id)).toEqual(["002"]);
  });
  it("the Returned split uses the lifted pieces from the engine core (no copy of App.jsx)", async () => {
    const core = await import("../../engine/core");
    expect(lift.returnedCompositeKeySet).toBe(core.returnedCompositeKeySet); expect(lift.orderSaleDate).toBe(core.orderSaleDate);
  });
});

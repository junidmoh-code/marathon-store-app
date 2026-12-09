// Junid, 9 Dec 2026 — a new-stock display request names no shop: it can be sent,
// opens no shop's display row, and is registered to a shop at "On the wall".
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { displayRequestBadge, isDivisionDisplayRequest, isOpenDisplayRequest, requestStoreFor, openRowPlan, unregisteredDisplayCandidates, openRowsFor } from "./displayRowCore";
import { displaySlotStoreFor } from "./displayPairCore";
import { wallWalkOrder } from "./displayRequestCore";

const require = createRequire(import.meta.url);
const { divisionOrder } = require("../../../functions/displayOnArrival/displayOnArrival.js");

const product = { id: "p1", name: "Dunk Panda", categoryKey: "sneakers" };
const order = divisionOrder({ orderId: "051", division: 2, hub: "hub1", product, nowIso: "2026-12-09T08:00:00.000Z", movementId: "mv1" });

describe("store-less new-stock display request", () => {
  it("is open, names no shop, and reads 'Display refill'", () => {
    expect(isDivisionDisplayRequest(order)).toBe(true);
    expect(isOpenDisplayRequest(order)).toBe(true);
    expect(requestStoreFor(order)).toBe(null);
    expect(order.customerName).toBe("Display refill");
  });

  it("Send resolves it without writing any shop's display row (size stays on the order)", () => {
    // App.jsx setDisplayRefillStatus opens a row only when displaySlotStoreFor(order) is a shop;
    // null takes the plain order-patch branch, which records displayRefillSize + displayRefilledBy (the hub).
    expect(displaySlotStoreFor(order)).toBe(null);
    const sent = { ...order, displayRefillStatus: "refilled", displayRefillSize: "8", displayRefilledBy: "hub1" };
    expect(isOpenDisplayRequest(sent)).toBe(false);
  });

  it("the sent pair is then registered to the shop that confirms 'On the wall'", () => {
    const cells = { p1: { "8": { qty: 1 } } };              // the pair stays booked at the hub
    const cand = unregisteredDisplayCandidates({ cells, rows: {}, store: "trophy", hub: "hub1", productsById: { p1: product } });
    expect(cand.map((c) => c.productId)).toContain("p1");
    const plan = openRowPlan({ rows: {}, store: "trophy", productId: "p1", productName: "Dunk Panda", size: "8", bookedHub: "hub1", rowId: "r1", at: "2026-12-09T09:00:00.000Z" });
    expect(plan.ok).toBe(true);
    const rows = {};
    for (const [path, v] of Object.entries(plan.updates)) {
      const m = path.match(/^settings\/displayRows\/([^/]+)\/([^/]+)\/([^/]+)$/);
      if (m) ((rows[m[1]] ||= {})[m[2]] ||= {})[m[3]] = v;
    }
    expect(openRowsFor(rows, "trophy", "p1")).toHaveLength(1);
  });

  it("the after-sale / wall-walk shop request is unchanged: it keeps its shop", () => {
    const shop = wallWalkOrder({ orderId: "052", store: "trophy", hub: "hub1", product, nowIso: "2026-12-09T08:00:00.000Z", by: null });
    expect(isDivisionDisplayRequest(shop)).toBe(false);
    expect(requestStoreFor(shop)).toBe("trophy");
    expect(displaySlotStoreFor(shop)).toBe("trophy");
    const partner = { requestDisplayPartner: true, destShop: "marathon-pe", displayRefillScheduledAt: "x", displayRefillStatus: null };
    expect(isDivisionDisplayRequest(partner)).toBe(false);
  });

  it("the Display Refill card badge reads 'Display refill', never a shop, for these", () => {
    const names = { trophy: "Trophy", "marathon-pe": "Marathon PE" };
    expect(displayRequestBadge(order, (id) => names[id])).toBe("Display refill");
    const shop = wallWalkOrder({ orderId: "052", store: "trophy", hub: "hub1", product, nowIso: "2026-12-09T08:00:00.000Z", by: null });
    expect(displayRequestBadge(shop, (id) => names[id])).toBe("Wall · Trophy");
  });
});

// Website orders are on NO TV board (Junid, 30 Nov 2026) — and nowhere else is
// touched. Fixtures are the real record shapes: hubOrderRecord
// (scripts/shopify/onlineOrders/orderModel.mjs) for a website hub order, the
// Assistant's walk-in order for a till order.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { isWebsiteOrder, tvBoardOrders, tvDivisionForSection } from "./tvBoardOrders";
import { boardShowsOrder } from "./sharedOrders";
import { normalizeNetwork } from "./networkRegistry";
import { hubOrderRecord } from "../../scripts/shopify/onlineOrders/orderModel.mjs";

// The real registry's seed: Section 1 = Marathon Pine + Concrete (Hub 3),
// Section 2 = Marathon PE + Trophy (Hub 1, Hub 2).
const NETWORK = normalizeNetwork(null);

const websiteHubOrder = hubOrderRecord({
  key: "KQZ", onlineOrderId: "6123456789", lineIndex: 0, section: null, nowIso: "2026-11-30T08:00:00.000Z",
  orderNumber: 1768, unit: 0,
  line: { pid: "p1", title: "AF1", size: "8", isFootwear: true, source: { locationId: "hub2" } },
});
const tillMarathon = { id: "071", status: "incoming", customerName: "Thabo", placedStore: "marathon-pe", destShop: "marathon-pe", placedAtHub: "hub1" };
const tillTrophy = { id: "072", status: "ready", customerName: "Ayesha", placedStore: "trophy", destShop: "trophy", placedAtHub: "hub2" };
const tillPine = { id: "P014", status: "incoming", customerName: "Lee", placedStore: "marathon-pine", destShop: "marathon-pine", placedAtHub: "hub3" };
const tillConcrete = { id: "C003", status: "ready", customerName: "Sam", placedStore: "concrete", destShop: "concrete", placedAtHub: "hub3" };
const shopRefill = { id: "R123-x", status: "incoming", customerName: "Shop Refill", placedStore: "marathon-pe" };
const ALL = [websiteHubOrder, tillMarathon, tillTrophy, tillPine, tillConcrete, shopRefill];
const ids = (list) => list.map((o) => o.id).sort();

describe("a website hub order shows on neither TV board", () => {
  it("the real record is a website hub order with no shop of its own", () => {
    expect(websiteHubOrder.channel).toBe("online");
    expect(websiteHubOrder.customerName).toBe("Shopify");
    expect(ids(tvBoardOrders([websiteHubOrder], NETWORK, 2))).toEqual([]);   // Marathon board
    expect(ids(tvBoardOrders([websiteHubOrder], NETWORK, 1))).toEqual([]);   // Concrete board
  });
  it("an older row missing channel is still caught by onlineOrderId, or by its code key", () => {
    const { channel: _c, ...noChannel } = websiteHubOrder;
    expect(isWebsiteOrder(noChannel)).toBe(true);
    const { onlineOrderId: _o, ...bare } = noChannel;
    expect(isWebsiteOrder(bare)).toBe(true);                     // key "KQZ" is a website code
    expect(isWebsiteOrder({ ...bare, id: "KQZ-2-1" })).toBe(true);
    for (const id of ["071", "P014", "C003", "L-45", "R123-x", "KIZ", "KQZA"]) expect(isWebsiteOrder({ ...bare, id })).toBe(false);
  });
  it("each signal works on its own", () => {
    expect(isWebsiteOrder({ id: "080", channel: "online" })).toBe(true);           // channel alone
    expect(isWebsiteOrder({ id: "080", onlineOrderId: "6123" })).toBe(true);       // order link alone
    expect(isWebsiteOrder({ id: "QGZ" })).toBe(true);                              // code key alone
    expect(isWebsiteOrder({ id: "080", channel: "till", onlineOrderId: "" })).toBe(false);
  });
  it("the name 'Shopify' alone is NOT the signal", () => {
    expect(isWebsiteOrder({ ...tillMarathon, customerName: "Shopify" })).toBe(false);
  });
  it("in-app DISPLAY and kiosk both go through the same filter, so the voice never sees it either", () => {
    const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
    const tv = app.slice(app.indexOf("function TvWithAutoCollect("), app.indexOf("function TvOnlyShell("));
    expect(tv).toContain("() => tvBoardOrders(ordersRaw, boardNetwork, section)");
    // the announce effect walks `orders` — the filtered list — never ordersRaw
    expect(tv).toMatch(/for \(const o of \(orders \|\| \[\]\)\) \{\s*const phraseTok = ANNOUNCE_PHRASE\[o\.status\];/);
    expect(tv.slice(tv.indexOf("const ANNOUNCE_PHRASE"))).not.toContain("ordersRaw");
  });
});

describe("till orders still show, on the correct board", () => {
  it("Marathon board: Marathon PE + Trophy", () => {
    expect(ids(tvBoardOrders(ALL, NETWORK, 2))).toEqual(["071", "072"]);
  });
  it("Concrete board: Pine + Concrete", () => {
    expect(ids(tvBoardOrders(ALL, NETWORK, 1))).toEqual(["C003", "P014"]);
  });
  it("the look follows the board's division", () => {
    expect(tvDivisionForSection(1)).toBe("concrete");
    expect(tvDivisionForSection("1")).toBe("concrete");
    expect(tvDivisionForSection(2)).toBe("marathon");
    expect(tvDivisionForSection(null)).toBe("marathon");
  });
});

describe("every other surface is unaffected", () => {
  it("boardShowsOrder (used off the TV) still keeps the website order where it always was", () => {
    expect(boardShowsOrder(NETWORK, 2, websiteHubOrder)).toBe(true);
  });
  it("only the TV board calls tvBoardOrders", () => {
    const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
    const uses = app.split("tvBoardOrders(").length - 1;
    expect(uses).toBe(1);
    const at = app.indexOf("tvBoardOrders(");
    // the function that contains the one call is the TV board's
    expect(app.slice(app.lastIndexOf("\nfunction ", at)).startsWith("\nfunction TvWithAutoCollect(")).toBe(true);
  });
  it("the website-order key helpers other screens use are untouched", async () => {
    const m = await import("./tvOrdersRange");
    expect(m.keyInTvOnlineOrdersRange("KQZ")).toBe(true);
    expect(m.TV_ONLINE_ORDER_KEY_RANGES).toHaveLength(2);
  });
});

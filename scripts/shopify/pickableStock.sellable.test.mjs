// The website-sellable step (S76-WEBSTOCK, Junid 13 Dec 2026) — pickableStock.mjs sellableQty / sellableTree / sellableFor.
import { describe, it, expect } from "vitest";
import { sellableQty, sellableTree, sellableFor, sellableRulesFrom, cellTouchMs, holdUnitsAt, rulesFrom, SELLABLE_DEFAULT } from "./pickableStock.mjs";
import { networkTotals } from "./inventory.mjs";

const DAY = 864e5;
const NOW = Date.parse("2026-12-13T10:00:00Z");
const ago = (d) => new Date(NOW - d * DAY).toISOString();
const R = sellableRulesFrom(null);
const q = (o) => sellableQty({ nowMs: NOW, touchMs: NOW - DAY, ...o }, R);

describe("sellableRulesFrom", () => {
  it("absent config = the spec defaults, switched ON", () => {
    expect(R).toEqual({ single: true, staleDays: 30, centralDays: 14, centralLocations: ["central"], buffer: { hub2: 1, "marathon-pe": 1 } });
    expect(rulesFrom(null).sellable).toEqual(R);
    expect(SELLABLE_DEFAULT.staleDays).toBe(30);
  });
  it("every threshold and switch lives in the one config node", () => {
    expect(sellableRulesFrom({ off: true })).toBeNull();
    const r = sellableRulesFrom({ singleOff: true, staleDays: 21, centralDays: 7, buffer: { hub2: 2, trophy: 1, bad: "x" } });
    expect(r).toEqual({ single: false, staleDays: 21, centralDays: 7, centralLocations: ["central"], buffer: { hub2: 2, trophy: 1 } });
    expect(sellableRulesFrom({ staleOff: true, centralOff: true })).toMatchObject({ staleDays: null, centralDays: null });
    expect(sellableRulesFrom({ staleDays: 0, centralDays: "x" })).toMatchObject({ staleDays: 30, centralDays: 14 });
    expect(rulesFrom({ sellable: { off: true } }).sellable).toBeNull();
  });
});

describe("sellableQty — one cell", () => {
  it("a, exactly one on hand counts 0", () => {
    expect(q({ loc: "trophy", qty: 1 })).toEqual({ sellable: 0, why: "single" });
    expect(q({ loc: "trophy", qty: 2 })).toEqual({ sellable: 2, why: null });
  });
  it("b, stale: no movement in 30 days counts 0; a cell with no stamp is untouched", () => {
    expect(q({ loc: "trophy", qty: 5, touchMs: NOW - 31 * DAY })).toEqual({ sellable: 0, why: "stale" });
    expect(q({ loc: "trophy", qty: 5, touchMs: NOW - 29 * DAY })).toEqual({ sellable: 5, why: null });
    expect(q({ loc: "trophy", qty: 5, touchMs: null })).toEqual({ sellable: 0, why: "stale" });
  });
  it("c, Central counts 0 unless scanned or counted in the last 14 days", () => {
    expect(q({ loc: "central", qty: 9, touchMs: NOW - 15 * DAY })).toEqual({ sellable: 0, why: "central_unscanned" });
    expect(q({ loc: "central", qty: 9, touchMs: NOW - 13 * DAY })).toEqual({ sellable: 9, why: null });
    expect(q({ loc: "hub1", qty: 9, touchMs: NOW - 15 * DAY })).toEqual({ sellable: 9, why: null });
  });
  it("d, Hub 2 and Marathon PE subtract 1 BEFORE the other rules", () => {
    expect(q({ loc: "hub2", qty: 1 })).toEqual({ sellable: 0, why: "buffer" });
    expect(q({ loc: "hub2", qty: 2 })).toEqual({ sellable: 0, why: "single" }); // 2 − 1 = 1 → the lone-piece rule
    expect(q({ loc: "marathon-pe", qty: 3 })).toEqual({ sellable: 2, why: "buffer" });
    expect(q({ loc: "hub3", qty: 2 })).toEqual({ sellable: 2, why: null });
  });
  it("e, reserved units come off first, and the rules judge what is left", () => {
    expect(q({ loc: "trophy", qty: 3, customer: 1 })).toEqual({ sellable: 2, why: "customer_order" });
    expect(q({ loc: "trophy", qty: 2, customer: 1 })).toEqual({ sellable: 0, why: "single" });
    expect(q({ loc: "trophy", qty: 1, customer: 1 })).toEqual({ sellable: 0, why: "customer_order" });
    expect(q({ loc: "trophy", qty: 4, held: 1, customer: 1 })).toEqual({ sellable: 2, why: "customer_order" });
    expect(q({ loc: "trophy", qty: 0 })).toEqual({ sellable: 0, why: null });
  });
  it("never below 0, and rules off still takes reserved units", () => {
    expect(q({ loc: "trophy", qty: 1, customer: 3 }).sellable).toBe(0);
    expect(sellableQty({ loc: "trophy", qty: 1, customer: 0, nowMs: NOW }, null)).toEqual({ sellable: 1, why: null });
    expect(sellableQty({ loc: "trophy", qty: 2, customer: 1, nowMs: NOW }, null)).toEqual({ sellable: 1, why: null });
  });
});

describe("cellTouchMs / holdUnitsAt", () => {
  it("the later of updatedAt and checkedAt", () => {
    expect(cellTouchMs({ updatedAt: ago(40), checkedAt: ago(2) })).toBe(NOW - 2 * DAY);
    expect(cellTouchMs({ updatedAt: ago(3) })).toBe(NOW - 3 * DAY);
    expect(cellTouchMs({ qty: 1 })).toBeNull();
    expect(cellTouchMs(4)).toBeNull();
  });
  it("only the units held at that location; a released row is still on its shelf, so still held", () => {
    const cell = { a: { qty: 2, locs: { trophy: 1, hub2: 1 } }, b: { qty: 1, locs: { trophy: 1 }, released: 1 }, c: { qty: 1, locs: { trophy: 1 } } };
    expect(holdUnitsAt(cell, "trophy")).toBe(3);
    expect(holdUnitsAt(cell, "hub2")).toBe(1);
    expect(holdUnitsAt(null, "hub2")).toBe(0);
  });
});

describe("a released hold (architect review, S76)", () => {
  it("2 on the shelf, 1 fulfilled in Shopify but not packed: the lone free piece counts 0", () => {
    const tree = { trophy: { p: { 9: { qty: 2, updatedAt: new Date(Date.parse("2026-12-13T10:00:00Z") - 864e5).toISOString() } } } };
    const web = { 9: { o1: { qty: 1, locs: { trophy: 1 }, released: 1 } } };
    const { tree: out } = sellableTree(tree, "p", web, null, sellableRulesFrom(null), Date.parse("2026-12-13T10:00:00Z"));
    // The held unit stays in the cell (onlineHoldAdjustment takes the released unit off the total); nothing else is offered.
    expect(out.trophy.p[9].qty).toBe(1);
  });
});

describe("sellableTree — the website total", () => {
  const tree = () => ({
    trophy: { p1: { "8": { qty: 3, updatedAt: ago(2) }, "9": { qty: 1, updatedAt: ago(2) } } },
    hub2: { p1: { "8": { qty: 3, updatedAt: ago(2) } } },
    central: { p1: { "8": { qty: 4, updatedAt: ago(20) }, "9": { qty: 6, updatedAt: ago(20), checkedAt: ago(1) } } },
  });
  it("sums what each location may sell", () => {
    const { tree: t, hidden } = sellableTree(tree(), "p1", null, null, R, NOW);
    expect(networkTotals(t, "p1", ["8", "9"])).toEqual({ "8": 3 + 2, "9": 6 });
    expect(hidden).toEqual(expect.arrayContaining([
      { loc: "trophy", sizeKey: "9", qty: 1, why: "single" },
      { loc: "hub2", sizeKey: "8", qty: 1, why: "buffer" },
      { loc: "central", sizeKey: "8", qty: 4, why: "central_unscanned" },
    ]));
  });
  it("website-held units stay counted (the push takes them off once, against Shopify's committed)", () => {
    const web = { "8": { "#1801": { qty: 1, locs: { trophy: 1 } } } };
    const { tree: t } = sellableTree(tree(), "p1", web, null, R, NOW);
    // trophy: 3 on hand, 1 held → 2 free → 2 sellable; the held unit stays → cell 3.
    expect(t.trophy.p1["8"].qty).toBe(3);
    const web2 = { "8": { "#1801": { qty: 2, locs: { trophy: 2 } } } };
    // 3 − 2 = 1 free → lone piece off; the 2 held stay → cell 2 (the push then takes the 2 off → 0 offered).
    expect(sellableTree(tree(), "p1", web2, null, R, NOW).tree.trophy.p1["8"].qty).toBe(2);
  });
  it("store customer-order holds come off for good", () => {
    const cust = { "8": { "o123": { qty: 1, locs: { trophy: 1 } } } };
    const { tree: t } = sellableTree(tree(), "p1", null, cust, R, NOW);
    expect(t.trophy.p1["8"].qty).toBe(2);
    const { tree: t2 } = sellableTree(tree(), "p1", null, cust, null, NOW); // rules off: the hold still counts
    expect(t2.trophy.p1["8"].qty).toBe(2);
    expect(t2.trophy.p1["9"].qty).toBe(1);
  });
  it("never mutates the input", () => {
    const src = tree();
    sellableTree(src, "p1", null, null, R, NOW);
    expect(src.trophy.p1["9"].qty).toBe(1);
  });
});

describe("sellableFor — fails closed", () => {
  it("an unreadable customer-order hold node throws (no push this tick)", async () => {
    const get = async () => { throw new Error("permission denied"); };
    await expect(sellableFor(get, {}, "p1", null, rulesFrom(null), NOW)).rejects.toThrow("permission denied");
  });
  it("reads exactly /customer_order_holds/{pid}", async () => {
    const seen = [];
    const get = async (p) => { seen.push(p); return null; };
    await sellableFor(get, { trophy: { p1: { "8": { qty: 2, updatedAt: ago(1) } } } }, "p1", null, rulesFrom(null), NOW);
    expect(seen).toEqual(["customer_order_holds/p1"]);
  });
});

describe("desiredFor — the sellable step is the last one on the push path", async () => {
  const { desiredFor } = await import("./inventorySync.mjs");
  const { forgetPickableRules } = await import("./pickableStock.mjs");
  const db = (store) => ({ ref: (path) => ({ get: async () => ({ val: () => path.split("/").reduce((n, p) => (n == null ? undefined : n[p]), store) ?? null }) }) });
  const fresh = (d) => ({ qty: d.qty, updatedAt: new Date(Date.now() - d.days * DAY).toISOString() });
  const store = (extra = {}) => ({
    shopify_sync: { P: { shopifyProductId: "gid://shopify/Product/1", variants: { 8: { shopifyVariantId: "v8" }, 9: { shopifyVariantId: "v9" } } } },
    products: { P: { category: "Clothing" } },
    stock: {
      trophy: { P: { 8: fresh({ qty: 3, days: 1 }), 9: fresh({ qty: 1, days: 1 }) } },
      hub2: { P: { 8: fresh({ qty: 2, days: 1 }) } },
      central: { P: { 9: fresh({ qty: 5, days: 20 }) } },
    },
    ...extra,
  });
  it("defaults on: lone piece, Hub 2 buffer and unscanned Central are not offered", async () => {
    forgetPickableRules();
    const r = await desiredFor(db(store()), "P", ["trophy", "hub2", "central"]);
    expect(r.totals).toEqual({ 8: 3, 9: 0 });
    expect(r.hidden.map((h) => h.why).sort()).toEqual(["central_unscanned", "single", "single"]);
  });
  it("a store customer order's unit is never offered", async () => {
    forgetPickableRules();
    const r = await desiredFor(db(store({ customer_order_holds: { P: { 8: { "o-123": { qty: 1, locs: { trophy: 1 } } } } } })), "P", ["trophy", "hub2", "central"]);
    expect(r.totals["8"]).toBe(2);
  });
  it("the kill switch puts back the raw count (holds still apply)", async () => {
    forgetPickableRules();
    const r = await desiredFor(db(store({ config: { onlineOrders: { pickable: { sellable: { off: true } } } } })), "P", ["trophy", "hub2", "central"]);
    expect(r.totals).toEqual({ 8: 5, 9: 6 });
  });
});

// Reserved for online (Junid, 5 Dec 2026): a sent unit is off its shelf (`out`), still this customer's (`qty`), and
// the website pool adds it back so the website shows the same sellable number as before. functions/lib/online-reserve.cjs.
import { describe, it, expect } from "vitest";
import { holdRowsFor, sameHold } from "./onlineOrders/orderModel.mjs";
import { withoutForeignHolds, foreignBySize, ownOutBySize, planProduct } from "./inventorySync.mjs";

const pair = (over = {}) => ({ pid: "dunk", sizeKey: "11C", size: "11C", qty: 1, title: "Kids SB Dunk", source: { locationId: "hub2", status: "handed" }, ...over });

describe("holdRowsFor with reserveOut", () => {
  it("a sent unit is out, not at the shelf; the row still holds it", () => {
    const order = { status: "ready", ref: "#2611", lines: [pair(), pair(), pair({ source: { locationId: "hub2", status: "pick" } })],
      reserveOut: { 0: { pid: "dunk", sizeKey: "11C", loc: "hub2", qty: 1 }, 1: { pid: "dunk", sizeKey: "11C", loc: "hub2", qty: 1 } } };
    expect(holdRowsFor(order)["dunk/11C"]).toEqual({ qty: 3, ref: "#2611", locs: { hub2: 1 }, out: 2 });
  });
  it("every unit out → no locs at all", () => {
    const order = { status: "ready", ref: "#1", lines: [pair()], reserveOut: { 0: { pid: "dunk", sizeKey: "11C", loc: "hub2", qty: 1 } } };
    expect(holdRowsFor(order)["dunk/11C"]).toEqual({ qty: 1, ref: "#1", out: 1 });
  });
  it("a stale mirror (line swapped or moved) is ignored", () => {
    const order = { status: "ready", ref: "#1", lines: [pair({ source: { locationId: "hub1", status: "handed" } })], reserveOut: { 0: { pid: "dunk", sizeKey: "11C", loc: "hub2", qty: 1 } } };
    expect(holdRowsFor(order)["dunk/11C"]).toEqual({ qty: 1, ref: "#1", locs: { hub1: 1 } });
  });
  it("sameHold sees a change in out", () => {
    expect(sameHold({ qty: 1, ref: "a", locs: { hub2: 1 } }, { qty: 1, ref: "a", out: 1 })).toBe(false);
    expect(sameHold({ qty: 1, ref: "a", out: 1 }, { qty: 1, ref: "a", out: 1 })).toBe(true);
  });
});

describe("the website number stays the true sellable number", () => {
  // Hub 2 had 3, one order of 1. Before: app 3, reserved 1, committed 1 → push 3, Shopify sells 2.
  const committed = new Map([["inv11", 1]]);
  const map = { variants: { "11C": { shopifyInventoryItemId: "inv11" } } };
  const plan = (totals, holds) => planProduct({ map, variants: [], baseline: new Map([["inv11", 0]]), totals: withoutForeignHolds(totals, holds), reserved: { "11C": 1 }, committed });
  it("before the send and after it, the same number is pushed", () => {
    const before = { "11C": { o1: { qty: 1, ref: "#1", locs: { hub2: 1 } } } };
    const after = { "11C": { o1: { qty: 1, ref: "#1", out: 1 } } };
    expect(plan({ "11C": 3 }, before).known[0].quantity).toBe(3);
    expect(plan({ "11C": 2 }, after).known[0].quantity).toBe(3);
  });
  it("another store's sent unit is not hidden twice; this store's out is added back", () => {
    const holds = { "11C": { a: { qty: 2, out: 1, store: "concrete" }, b: { qty: 1, out: 1 } } };
    expect(foreignBySize(holds)).toEqual({ "11C": 1 });
    expect(ownOutBySize(holds)).toEqual({ "11C": 1 });
    expect(withoutForeignHolds({ "11C": 4 }, holds)).toEqual({ "11C": 4 });
    expect(withoutForeignHolds({}, holds)).toEqual({ "11C": 0 });
  });
});

describe("reserveOut as RTDB hands it back: a SPARSE array (live, 5 Dec 2026)", () => {
  it("only lines 1 and 3 out → holdRowsFor does not throw and marks exactly those out", () => {
    const lines = [0, 1, 2, 3].map((i) => ({ pid: `p${i}`, size: "9", sizeKey: "9", qty: 1, title: "t", source: { status: "handed", locationId: "hub1" } }));
    const reserveOut = [];
    reserveOut[1] = { pid: "p1", sizeKey: "9", loc: "hub1", qty: 1, gen: 0 };
    reserveOut[3] = { pid: "p3", sizeKey: "9", loc: "hub1", qty: 1, gen: 0 };
    const rows = holdRowsFor({ id: "o", orderNumber: 7, status: "ready", lines, reserveOut });
    expect(rows["p1/9"].out).toBe(1);
    expect(rows["p3/9"].out).toBe(1);
    expect(rows["p0/9"].out).toBeUndefined();
    expect(rows["p0/9"].locs).toEqual({ hub1: 1 });
  });
});

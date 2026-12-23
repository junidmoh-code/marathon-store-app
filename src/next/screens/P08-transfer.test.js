// P08-transfer: who gets Set Qty and Adjust inside stock.setqty (the checks of StockView.jsx lines 96-104).
import { describe, expect, it } from "vitest";
import { mayWrite, stockWho, WRITE_JOBS } from "../packages/P08-transfer.js";
import P08 from "../packages/P08-transfer.js";
import { takeIn } from "../packages.js";

const app = (over) => ({ isSuperAdmin: false, permRecord: {}, hasPermission: () => false, ...over });

describe("stockWho", () => {
  it("the owner acts as admin: Set Qty and Adjust", () => {
    expect(stockWho(app({ isSuperAdmin: true, permRecord: { stockRole: "warehouse" } }))).toEqual({ actorRole: "admin", isAdmin: true, canStock: true });
  });
  it("stockRole admin: both", () => {
    expect(stockWho(app({ permRecord: { stockRole: "admin" } }))).toEqual({ actorRole: "admin", isAdmin: true, canStock: true });
  });
  it("stockRole warehouse: Set Qty only", () => {
    expect(stockWho(app({ permRecord: { stockRole: "warehouse" } }))).toEqual({ actorRole: "warehouse", isAdmin: false, canStock: true });
  });
  it("the stock_add permission without a stock role: Set Qty only, and no role is claimed", () => {
    expect(stockWho(app({ permRecord: { stockRole: "store" }, hasPermission: (p) => p === "stock_add" }))).toEqual({ actorRole: "store", isAdmin: false, canStock: true });
    expect(stockWho(app({ hasPermission: (p) => p === "stock_add" }))).toEqual({ actorRole: null, isAdmin: false, canStock: true });
  });
  it("a store role without stock_add: neither", () => {
    expect(stockWho(app({ permRecord: { stockRole: "store" } }))).toEqual({ actorRole: "store", isAdmin: false, canStock: false });
  });
  it("before sign-in is known: neither", () => {
    expect(stockWho(null)).toEqual({ actorRole: null, isAdmin: false, canStock: false });
  });
});

describe("the package", () => {
  it("is taken in without problems, with one host for stock.setqty and one for stock.transfer", () => {
    const out = takeIn({ "./packages/P08-transfer.js": { default: P08 } }, { screens: {}, hosts: [], problems: [] });
    expect(out.problems).toEqual([]);
    expect(Object.keys(out.screens).sort()).toEqual(["stock.setqty", "stock.transfer"]);
    expect(out.hosts).toHaveLength(2);
    expect(out.hosts[0].for.test("stock.setqty")).toBe(true);
    expect(out.hosts[0].for.test("stock.transfer")).toBe(false);
    expect(out.hosts[1].for.test("stock.transfer")).toBe(true);
    expect(out.hosts[1].for.test("stock.setqty")).toBe(false);
  });
});

describe("the write switch (no mock: the off case)", () => {
  it("every write job of P08 is off until it has passed: Set Qty save, Adjust, Transfer confirm and retry, the print sheet", () => {
    expect(WRITE_JOBS).toEqual(["setqty-save", "adjust-apply", "transfer-confirm", "transfer-retry", "print-barcodes"]);
    expect(WRITE_JOBS.map((j) => mayWrite(j))).toEqual([false, false, false, false, false]);
  });
});

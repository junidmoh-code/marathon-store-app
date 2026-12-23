import { readFileSync } from "node:fs"; import { describe, expect, it } from "vitest";
import { screenForRole, stockTabOf, tabFor } from "./links";

describe("the Stock tab a device was left on", () => {
  it("opens the same job as today, for an admin and for anyone else", () => {
    const at = (tab, admin) => screenForRole("stock", tabFor("stock", tab, admin));
    expect([at("adjust", true), at("adjust", false), at("setqty", false), at("history", false), at("transfer", true)]).toEqual(["stock.setqty", "stock.transfer", "stock.setqty", "stock.movements", "stock.transfer"]);
    expect(tabFor("source", "adjust", false)).toBe("adjust");
  });
  it("is saved by every Stock screen that was a tab, except Set Quantity, which saves its own", () => {
    expect(["stock.transfer", "stock.transit", "stock.excess", "stock.movements", "stock.count.session", "stock.count.review", "stock.duplicates", "stock.displays.records"].map(stockTabOf)).toEqual(["transfer", "intransit", "excess", "history", "count", "recount", "duplicates", "displayrecs"]);
    expect(["stock.setqty", "stock.home", "stock.locator", "shop.browse", "", undefined].map(stockTabOf)).toEqual([null, null, null, null, null, null]);
  });
  it("today's rule is still what this copies", () => {
    expect(readFileSync(new URL("../components/stock/StockView.jsx", import.meta.url), "utf8")).toMatch(/ADMIN_ONLY_TABS = new Set\(\["adjust"/);
  });
});

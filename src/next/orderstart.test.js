import { readFileSync } from "node:fs"; import { describe, expect, it } from "vitest";
import { orderStarts } from "./orderstart";
const run = (steps) => { let was = false; return steps.map(([inShop, top, held = false]) => (was = orderStarts({ inShop, top, held, was })) || held); };

describe("the order engine", () => {
  it("starts with Order and every screen that works with it", () => {
    for (const k of ["shop.browse", "shop.label", "shop.settings", "shop.pick", "shop.home", "shop.stock", "shop.refill.tracking"]) expect(run([[true, k]]), k).toEqual([true]);
  });
  it("does not start for a check, a slip or the re-tag list opened by itself, and starts on going back to Order", () => {
    for (const k of ["shop.checks", "shop.checks.settings", "shop.cardslip", "shop.retag"]) expect(run([[true, k], [true, "shop.browse"]]), k).toEqual([false, true]);
  });
  it("stays when one of those is opened from Order, and in another tab only while a cart holds it", () => {
    expect(run([[true, "shop.browse"], [true, "shop.checks"], [false, "stock.home"], [true, "shop.checks"]])).toEqual([true, true, false, false]);
    expect(run([[true, "shop.browse"], [false, "stock.home", true], [true, "shop.cardslip", true], [true, "shop.cardslip", false]])).toEqual([true, true, true, true]);
  });
  it("is what the frame asks", () => {
    const app = readFileSync(new URL("./App.jsx", import.meta.url), "utf8");
    expect(app).toContain("const orderOn = useOrderStart(inShop, top, !!held.shop);"); expect(app).toContain('{orderOn && access.canOpen("shop.browse") && <ShopHost ');
    expect(app.match(/<ShopHost/g)).toHaveLength(1);
  });
});

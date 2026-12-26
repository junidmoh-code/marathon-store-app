// S86 (Junid, 16 Dec 2026): a customer's display-partner order is never dropped
// because some other display request is open for the shoe.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { refusedDisplayLines, refusedLinesMessage } from "./partnerCheckout";
import { hasOpenDisplayRequest } from "./displayRowCore";

const AF1 = { id: "p1", name: "Nike air force 1 Givenchy blue and white" };
const partner = (size = "7", product = AF1) => ({ product, size, requestDisplayPartner: true });
const pull = (store = "marathon-pe") => ({ product: AF1, size: "3", requestDisplayPartner: true, displayPairRequest: true, displayPairStore: store });
const run = (lines, orders = []) => refusedDisplayLines(lines, {
  storeOf: (l) => l.displayPairStore || "marathon-pe",
  hasOpen: (l) => hasOpenDisplayRequest(orders, { store: l.displayPairStore || "marathon-pe", productId: l.product.id }),
}).refused;

const OTHER_CUSTOMER = { id: "777", requestDisplayPartner: true, destShop: "marathon-pe", productId: "p1", status: "ready", displayAwaitsSale: true };
const NEW_STOCK = { id: "003", requestDisplayPartner: true, destShop: null, displayDivision: 2, productId: "p1", status: "display_request", displayRefillScheduledAt: "2026-12-16T06:00:00Z" };
const SOLD_REFILL = { ...OTHER_CUSTOMER, id: "778", status: "collected", displayRefillScheduledAt: "2026-12-16T06:00:00Z" };

describe("a customer's partner order", () => {
  for (const [name, order] of Object.entries({ OTHER_CUSTOMER, NEW_STOCK, SOLD_REFILL })) {
    it(`goes through with an open request: ${name}`, () => {
      // The request really is open — this is the case that used to refuse.
      expect(hasOpenDisplayRequest([order], { store: "marathon-pe", productId: "p1" })).toBe(true);
      expect(run([partner()], [order]).size).toBe(0);
    });
  }
  it("two sizes on one order both go; the same size twice goes once", () => {
    expect(run([partner("7"), partner("8")]).size).toBe(0);
    const twice = [partner("7"), partner("7")];
    const refused = run(twice);
    expect([...refused]).toEqual([[twice[1], "repeat"]]);
    expect(refusedLinesMessage(refused)).toMatch(/placed once/);
  });
});

describe("what still holds", () => {
  it("a pull is refused while its wall has an open request", () => {
    const refused = run([pull()], [NEW_STOCK]);
    expect([...refused.values()]).toEqual(["open_request"]);
    expect(run([pull()], []).size).toBe(0);
    expect(run([pull(), pull()], []).size).toBe(1);
  });
  it("a pull after a partner of the same shoe in this cart is refused, the partner goes", () => {
    const lines = [partner("7"), pull()];
    expect([...run(lines)]).toEqual([[lines[1], "open_request"]]);
    expect(run([partner("7"), pull("trophy")]).size).toBe(0);
  });
  it("ordinary lines are never looked at, and nothing refused says nothing", () => {
    expect(run([{ product: AF1, size: "7" }], [NEW_STOCK]).size).toBe(0);
    expect(refusedLinesMessage(new Map())).toBe("");
  });
  it("checkout uses this rule and the old message is gone", () => {
    const APP = appSource();
    expect(APP).toContain("refusedDisplayLines(customerCart, {");
    expect(APP).not.toContain("A display partner is already on its way");
  });
});

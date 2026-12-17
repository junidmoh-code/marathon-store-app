// The website price a swap / the POS Replace screen uses IS the price the Shopify push sets (S90-PACKFIX, 17 Dec 2026):
// functions/lib/web-price-rule.mjs websitePriceFor must equal priceSync's settleUplift + shopifyPriceFor for every product shape.
import { describe, it, expect } from "vitest";
import { fakeDb } from "./onlineOrders/fakeDb.testutil.mjs";
import { settleUplift, shopifyPriceFor } from "./priceSync.mjs";
import { websitePriceFor, upliftPathFor } from "../../functions/lib/web-price-rule.mjs";

const RULE = { base: 40, share: 0.1, feePct: 0.05, roundTo: 10, noStockPct: 0.1, hold: { HELD: true } };
const products = {
  PLAIN: { retailPrice: 350, stockPrice: 300 },
  NOSTOCK: { retailPrice: 350 },
  SPECIAL: { retailPrice: 250, stockPrice: 300 }, // on special: the app price is the special price, was R400
  HELD: { retailPrice: 350, stockPrice: 300 },
  TYPO: { retailPrice: 100, stockPrice: 4000 }, // an uplift larger than the price is a typo: webUpliftOf drops it
};
const tree = (rule) => ({ products, specials: { SPECIAL: { wasPrice: 400 } }, shopify_web_uplift: { ...(rule ? { _rule: rule } : {}), PLAIN: 25, NOSTOCK: 30, SPECIAL: 20, HELD: 15, TYPO: 500 } });

for (const [label, rule] of [["a valid rule in force", RULE], ["no rule: the stored uplifts stand", null], ["an invalid rule is ignored", { base: -1 }]]) {
  describe(label, () => {
    for (const pid of Object.keys(products)) {
      it(`${pid}: same cents as the Shopify push`, async () => {
        const f = fakeDb(tree(rule));
        const uplift = await settleUplift(f.db, pid, products[pid], { commit: false });
        const want = Math.round(Number(shopifyPriceFor(products[pid], uplift)) * 100);
        const get = async (p) => (await f.db.ref(p).get()).val();
        const got = await websitePriceFor(get, pid);
        expect(got.cents).toBe(want);
      });
    }
  });
}

describe("the exact case and the edges", () => {
  it("R350 in the store + R30 uplift = R380 on the website", async () => {
    const f = fakeDb({ products: { A: { retailPrice: 350 } }, shopify_web_uplift: { A: 30 } });
    const r = await websitePriceFor(async (p) => (await f.db.ref(p).get()).val(), "A");
    expect(r).toEqual({ cents: 38000, retailCents: 35000, upliftRands: 30, source: "stored" });
  });
  it("no retail price → null (never a price)", async () => {
    const f = fakeDb({ products: { A: {} } });
    expect(await websitePriceFor(async (p) => (await f.db.ref(p).get()).val(), "A")).toBeNull();
  });
  it("Concrete has its own uplift node", () => {
    expect(upliftPathFor("concrete")).toBe("shopify_web_uplift_concrete");
    expect(upliftPathFor(undefined)).toBe("shopify_web_uplift");
  });
});

import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { intakeDistributes } from "./intakeKinds";
const require = createRequire(import.meta.url);
const ia = require("../../../functions/lib/intake-autosolve.cjs");

describe("S67 intakeDistributes — the wizard is skipped exactly where the intake pop-up distributes", () => {
  const cases = [
    { category: "Footwear", productType: "sneaker" },
    { category: "Footwear" },
    { category: "Clothing", productType: "clothing" },
    { category: "Footwear", productType: "clothing" },
    { category: "Accessories", productType: "accessory" },
    { category: "Perfume" },
    { productType: "clothing" },
    null,
  ];
  it("matches the server's sneaker / clothing tests", () => {
    for (const p of cases) expect(intakeDistributes(p)).toBe(!!p && (ia.isSneaker(p) || ia.isClothingProduct(p)));
  });
  it("S66 (15 Dec): every category with a name — sneakers, clothing, accessories, perfume, iPhone — opens the pop-up; no category at all does not", () => {
    expect(intakeDistributes({ category: "Footwear", productType: "sneaker" })).toBe(true);
    expect(intakeDistributes({ category: "Clothing" })).toBe(true);
    expect(intakeDistributes({ category: "Accessories" })).toBe(true);
    expect(intakeDistributes({ category: "Perfume", subcategory: "Perfume", categoryKey: "perfumes" })).toBe(true);
    expect(intakeDistributes({ category: "Accessories", subcategory: "iPhone", categoryKey: "iphone" })).toBe(true);
    expect(intakeDistributes({ name: "no category" })).toBe(false);
  });
  it("EVERY taxonomy category, and one added later, saves into a product the pop-up distributes (client and server agree)", async () => {
    const { TAXONOMY_SEED, legacyFor } = await import("../../utils/productTaxonomy.js");
    const later = { ...TAXONOMY_SEED, cats: { ...TAXONOMY_SEED.cats, "added-later": { key: "added-later", label: "Added later", top: "clothing", sizeMode: "one", sizes: ["_"], legacy: { category: "Accessories", subcategory: null, productType: null }, active: true } } };
    for (const key of Object.keys(later.cats)) {
      const legacy = legacyFor(later, key);
      if (!legacy) continue;   // a retired category takes no new product
      const p = Object.fromEntries(Object.entries({ categoryKey: key, ...legacy }).filter(([, v]) => v != null));
      expect([key, intakeDistributes(p)]).toEqual([key, true]);
      expect([key, ia.isSneaker(p) || ia.isClothingProduct(p)]).toEqual([key, true]);
    }
  });
});

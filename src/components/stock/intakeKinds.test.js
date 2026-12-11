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
  it("sneakers and clothing yes, accessories no", () => {
    expect(intakeDistributes({ category: "Footwear", productType: "sneaker" })).toBe(true);
    expect(intakeDistributes({ category: "Clothing" })).toBe(true);
    expect(intakeDistributes({ category: "Accessories" })).toBe(false);
  });
});

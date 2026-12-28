import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { clothingSizeKey, alternativesForSize } from "./alternativesCore.js";

describe("size alternatives for clothing (Junid, 25 Dec 2026)", () => {
  it("the same size written two ways is one size; different sizes stay apart", () => {
    expect(clothingSizeKey("m")).toBe(clothingSizeKey("Medium"));
    expect(clothingSizeKey("XXL")).toBe(clothingSizeKey("2XL"));
    expect(clothingSizeKey("32.0")).toBe(clothingSizeKey("32"));
    expect(clothingSizeKey("Free Size")).toBe("one");
    expect(new Set(["S", "M", "L", "XL", "32", "34"].map((s) => clothingSizeKey(s))).size).toBe(6);
    expect(clothingSizeKey("10", { kidsGrid: true })).not.toBe(clothingSizeKey("10"));
    expect(clothingSizeKey("")).toBeNull();
  });
  it("a medium offers the other mediums on hand, never the item itself or one without a medium", () => {
    const P = [["a", "Kairo Tee", ["S", "M"]], ["b", "Kairo Hoodie", ["M", "L"]], ["c", "Velo Tee", ["L"]], ["d", "Velo Cap", ["M"]]].map(([id, name, sizes]) => ({ id, name, sizes, brand: name.split(" ")[0], category: "clothing" }));
    const held = { "b|M": 2, "c|L": 5, "d|M": 0 };
    const r = alternativesForSize({ sourceProduct: P[0], neighbours: null, requestedSize: "M", candidates: P, sizeKey: clothingSizeKey, resolveProduct: (id) => P.find((p) => p.id === id), sizesOf: (p) => p.sizes, availabilityKnown: () => true, sizeAvailable: (p, s) => (held[`${p.id}|${s}`] || 0) > 0, isSellable: () => true });
    expect(r.rows.map((x) => x.product.id)).toEqual(["b"]);
    expect(r.rows[0].matchedSize).toBe("M");
  });
  it("the order screen asks the clothing rule for clothing, on the phone sheet and the popup alike", () => {
    const app = appSource();
    expect(app).toContain("if (isClothing(product)) return clothingAlternatives(product, size);");
    expect(app.split("<AvailableAt ").length - 1).toBeGreaterThanOrEqual(2);
  });
});

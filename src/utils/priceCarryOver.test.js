import { describe, it, expect } from "vitest";
import { draftsFor, kindOf, outOfLineWithKind } from "./priceCarryOver";

const T = 1797516962586;
const cap = (i, price, extra = {}) => ({ id: `p${T + i * 1000}`, name: "Lacoste Cap", brand: "Lacoste", categoryKey: "caps-beanies", stockPrice: price, ...extra });
const hat = { id: `p${T}`, name: "Lacoste Hat", brand: "Lacoste", categoryKey: "caps-beanies", stockPrice: 0, retailPrice: 0 };
const sibs = (n, price = 150) => Array.from({ length: n }, (_, i) => cap(i + 1, price));

describe("draftsFor", () => {
  it("never carries A's prices into B", () => {
    const A = { id: "p1", stockPrice: 650, retailPrice: 750 };
    const B = { id: "p2", stockPrice: 0, retailPrice: null };
    expect(draftsFor(A)).toEqual({ cost: "650", retail: "750" });
    expect(draftsFor(B)).toEqual({ cost: "", retail: "" });
    expect(draftsFor({ ...B, retailPrice: 180 })).toEqual({ cost: "", retail: "180" });
  });
});

describe("kindOf", () => {
  it("uses brand, else first word of name", () => {
    expect(kindOf({ brand: " Lacoste ", categoryKey: "c" })).toBe("lacoste|c");
    expect(kindOf({ name: "Nike Air", categoryKey: "s" })).toBe("nike|s");
  });
});

describe("outOfLineWithKind", () => {
  it("flags 650 among 7 Lacoste caps at 150", () => {
    const r = outOfLineWithKind({ product: hat, stockPrice: 650, products: [hat, ...sibs(7)] });
    expect(r).toEqual({ median: 150, count: 7, kindLabel: "Lacoste caps-beanies" });
  });
  it("accepts 150", () => {
    expect(outOfLineWithKind({ product: hat, stockPrice: 150, products: [hat, ...sibs(7)] })).toBeNull();
  });
  it("needs 2 siblings", () => {
    expect(outOfLineWithKind({ product: hat, stockPrice: 650, products: [hat, ...sibs(1)] })).toBeNull();
  });
  it("ignores other brand, category, or >24h away", () => {
    const other = [
      cap(1, 150, { brand: "Nike" }), cap(2, 150, { categoryKey: "sneakers" }),
      cap(3, 150, { id: `p${T + 25 * 3600 * 1000}` }), cap(4, 150, { id: `p${T - 25 * 3600 * 1000}` }),
    ];
    expect(outOfLineWithKind({ product: hat, stockPrice: 650, products: [hat, ...other] })).toBeNull();
  });
  it("sneaker at 650 among sneakers at 650 is fine", () => {
    const sn = (i, id) => ({ id: id || `p${T + i}`, brand: "Nike", categoryKey: "sneakers", stockPrice: 650 });
    expect(outOfLineWithKind({ product: sn(0), stockPrice: 650, products: [sn(0), sn(1), sn(2), sn(3)] })).toBeNull();
  });
});

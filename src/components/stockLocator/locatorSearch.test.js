import { describe, it, expect } from "vitest";
import { locatorSearch } from "./locatorSearch";

const P = [
  { id: "1", name: "Nike Air Force 1 '07 White" },
  { id: "2", name: "Nike Air Max 90" },
  { id: "3", name: "Adidas Samba OG" },
  { id: "4", name: "Jordan 4 Retro Metallic Gold" },
  { id: "5", name: "Dior Sauvage EDP 100ml" },
  { id: "6", name: "Essentials Hoodie Grey" },
  { id: "7", name: "Yishanhou Gray T-Shirt" },
  { id: "8", name: "Yishanhou Gray T-Shirt" },
  { id: "9", name: "Label Thing", barcodes: { _: "00041487" } },
  { id: "10", name: "Sized Thing", barcodes: { "8": "999888777" } },
];
const names = (r) => r.items.map((p) => p.name);
const has = (r, s) => names(r).some((n) => n.includes(s));

describe("locatorSearch", () => {
  it("empty", () => expect(locatorSearch(P, "  ").kind).toBe("empty"));
  for (const q of ["air force", "AIR-FORCE", "force air", "  nike   air  "]) {
    it(`finds Air Force for "${q}"`, () => expect(has(locatorSearch(P, q), "Air Force")).toBe(true));
  }
  it("typos", () => {
    expect(has(locatorSearch(P, "nke air frce"), "Air Force")).toBe(true);
    expect(has(locatorSearch(P, "jrdan 4"), "Jordan")).toBe(true);
  });
  it("no brand, brand only, partial", () => {
    expect(has(locatorSearch(P, "sauvage"), "Dior")).toBe(true);
    const nike = locatorSearch(P, "nike");
    expect(names(nike).filter((n) => n.startsWith("Nike"))).toHaveLength(2);
    expect(has(locatorSearch(P, "samba"), "Samba")).toBe(true);
  });
  it("label number is exact and first", () => {
    const r = locatorSearch(P, "41487");
    expect(r.kind).toBe("code");
    expect(r.items[0].id).toBe("9");
    expect(r.exact.id).toBe("9");
  });
  it("per-size barcode", () => {
    const r = locatorSearch(P, "999888777");
    expect(r.exact.id).toBe("10");
  });
  it("garbage -> none", () => expect(locatorSearch(P, "zzqx").kind).toBe("none"));
  it("misspelt brand still reaches Dior", () => {
    const r = locatorSearch(P, "sauvaje dior");
    expect(["results", "suggest"]).toContain(r.kind);
    expect(has(r, "Dior")).toBe(true);
  });
  it("airmx suggests Air Max", () => {
    const r = locatorSearch(P, "airmx");
    expect(["results", "suggest"]).toContain(r.kind);
    expect(has(r, "Air Max")).toBe(true);
  });
  it("twins both returned", () => {
    const r = locatorSearch(P, "yishanhou");
    expect(r.items.map((p) => p.id).sort()).toEqual(["7", "8"]);
  });
  it("caps at limit and reports total", () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: `m${i}`, name: `Nike Shoe ${i}` }));
    const r = locatorSearch(many, "nike");
    expect(r.items).toHaveLength(30);
    expect(r.total).toBe(50);
  });
  it("skips deleted", () => expect(locatorSearch([{ id: "x", name: "Gone Shoe", deleted: true }], "gone").kind).toBe("none"));
});

describe("substitute-review fixes", () => {
  const cat = [
    { id: "nb", name: "New Balance 990v6 Grey" },
    { id: "cap", name: "Random Cap", barcodes: { _: "00000990" } },
    { id: "dior", name: "Dior Sauvage EDP", printedBarcode: "3348901250146" },
    { id: "sku", name: "Plain Tee", sku: "ABC123" },
    { id: "lab", name: "Lab Shoe", barcodes: { _: "00041487" } },
  ];
  it("a short number that is also a model name lists both and opens neither", () => {
    const r = locatorSearch(cat, "990");
    expect(r.exact).toBe(null);
    expect(r.items.map((p) => p.id)).toEqual(expect.arrayContaining(["nb", "cap"]));
  });
  it("a 1-3 digit label number never auto-opens", () => {
    expect(locatorSearch([{ id: "x", name: "X", barcodes: { _: "00000005" } }], "5").exact).toBe(null);
  });
  it("a whole label number with no name match opens its product", () => {
    expect(locatorSearch(cat, "41487").exact?.id).toBe("lab");
  });
  it("a perfume box's printed barcode finds and opens the product", () => {
    const r = locatorSearch(cat, "3348901250146");
    expect(r.items[0].id).toBe("dior");
    expect(r.exact?.id).toBe("dior");
  });
  it("a code typed in lower case still finds it", () => {
    const r = locatorSearch(cat, "abc123");
    expect(r.items.map((p) => p.id)).toContain("sku");
    expect(r.exact?.id).toBe("sku");
  });
});

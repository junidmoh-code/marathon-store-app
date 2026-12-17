import { describe, expect, it } from "vitest";
import { codeMatchesQuery, labelNumberFirst, numberRank, searchProducts } from "./productSearch";

const P = [
  { id: "n", name: "Aaa 41487 Runner", barcodes: { _: "00000001" } },
  { id: "s", name: "Bbb", barcodes: { _: "00000002", 8: "00041487" } },
  { id: "l", name: "Zzz", barcodes: { _: "00041487" } },
  { id: "x", name: "Ccc", barcodes: { _: "00414870" } },
];
describe("a product's label number finds it first (Junid, 17 Dec 2026)", () => {
  it("with or without the zeros, whatever its name", () => {
    for (const q of ["41487", "00041487", " #41487 "]) expect(searchProducts(P, q)[0].id).toBe("l");
    expect(searchProducts([{ id: "six", name: "Six", barcodes: { _: "00123456" } }, { id: "seven", name: "Seven", barcodes: { _: "01234567" } }], "1234567").map((p) => p.id)).toEqual(["seven"]);
    expect(searchProducts(P, "41487", { limit: 1 })[0].id).toBe("l");
  });
  it("finds a short number the 3-digit rule would miss", () => {
    expect(codeMatchesQuery({ id: "a", name: "A", barcodes: { _: "00000012" } }, "12")).toBe(true);
  });
  it("keeps every result the search already gave", () => {
    expect(searchProducts(P, "41487").map((p) => p.id).sort()).toEqual(["l", "n", "s", "x"]);
  });
  it("only moves the numbered product, and only for a whole number", () => {
    expect(labelNumberFirst(P, "41487").map((p) => p.id)).toEqual(["l", "s", "n", "x"]);
    expect(labelNumberFirst(P, "4148")).toBe(P);
    expect(labelNumberFirst(P, "air 41487")).toBe(P);
    expect(numberRank({ barcodes: ["00000007"] }, "7")).toBe(1);
    expect(numberRank(null, "7")).toBe(0);
  });
});

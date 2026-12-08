import { describe, it, expect } from "vitest";
import { filterCandidates } from "./displayRowCore";
import { codeMatchesQuery } from "../../utils/productSearch";

// Display check search (Junid, 8 Dec 2026): name OR barcode, partial included.
describe("display check search by barcode", () => {
  const list = [
    { productId: "a", productName: "Air Force 1", product: { id: "a", name: "Air Force 1", barcodes: { "9": "00123456" } } },
    { productId: "b", productName: "Samba", product: { id: "b", name: "Samba", barcodes: { "8": "00999111" } } },
  ];
  const run = (q) => filterCandidates(list, { q, alsoMatch: (p) => codeMatchesQuery(p, q) }).map((c) => c.productId);
  it("a full code finds the shoe", () => expect(run("00123456")).toEqual(["a"]));
  it("part of a code finds the shoe", () => expect(run("0012")).toEqual(["a"]));
  it("a name still works", () => expect(run("samba")).toEqual(["b"]));
  it("no alsoMatch = names only, as before", () => expect(filterCandidates(list, { q: "0012" })).toEqual([]));
});

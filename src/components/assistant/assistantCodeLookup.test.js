import { describe, it, expect } from "vitest";
import { assistantCodeHits } from "./assistantCodeLookup";

const P = [
  { id: "a", name: "A", barcode: "6001234567890", sku: "NK-AF1-W", barcodes: { "7": "111222333", "8": "111222444" } },
  { id: "b", name: "B", barcodes: { _: "00041487" } },
  { id: "c", name: "C", barcode: 98765, barcodes: "oops" },
  { id: "d", name: "D", sku: "AB" },
];
const ids = (l) => l.map((p) => p.id);

describe("assistantCodeHits", () => {
  it("exact barcode", () => expect(ids(assistantCodeHits(P, "6001234567890"))).toEqual(["a"]));
  it("exact sku (needs a digit in the query)", () => expect(ids(assistantCodeHits(P, "NK-AF1-W"))).toEqual(["a"]));
  it("per-size barcode", () => expect(ids(assistantCodeHits(P, "111222444"))).toEqual(["a"]));
  it("3+ char substring matches", () => expect(ids(assistantCodeHits(P, "222333"))).toEqual(["a"]));
  it("2-char substring does not match", () => expect(assistantCodeHits(P, "12")).toEqual([]));
  it("label number found by the number without zeros, ranked first", () => {
    const list = [{ id: "x", name: "X", sku: "41487-9" }, ...P];
    expect(ids(assistantCodeHits(list, "41487"))[0]).toBe("b");
  });
  it("no digit -> []", () => expect(assistantCodeHits(P, "nike")).toEqual([]));
  it("non-object barcodes ignored, numeric barcode stringified", () => {
    expect(ids(assistantCodeHits(P, "98765"))).toEqual(["c"]);
  });
});

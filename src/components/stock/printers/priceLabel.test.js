import { describe, it, expect } from "vitest";
import { formatPrice, wrapText, tsplPriceLabel, priceLabelHtml, phomemoFrame, printPriceLabels, toJob } from "./priceLabel";

describe("price labels", () => {
  it("formats rands", () => {
    expect(formatPrice("1299")).toBe("R 1,299");
    expect(formatPrice("R 1,299")).toBe("R 1,299");
    expect(formatPrice("89,50")).toBe("R 89.50");
    expect(formatPrice("")).toBe("");
    expect(formatPrice("abc")).toBe("");
  });
  it("breaks a word too wide for the label", () => {
    expect(wrapText("ab abcdefgh", (t) => t.length <= 4)).toEqual(["ab", "abcd", "efgh"]);
  });
  it("writes TSPL with name, price and copies, no barcode", () => {
    const t = tsplPriceLabel({ name: 'Nike "Air" Max', price: "R 1,299" }, 3);
    expect(t).toContain('"R 1,299"');
    expect(t).toContain("PRINT 1,3");
    expect(t).not.toContain("BARCODE");
    expect(t).not.toContain('"Air"');
  });
  it("makes one escaped system-print page per copy", () => {
    const h = priceLabelHtml([{ name: "<b>", price: "R 5", copies: 4 }, { name: "Bag", price: "R 300", copies: 1 }]);
    expect(h.match(/<section/g)).toHaveLength(5);
    expect(h).not.toContain("<b>");
  });
  it("frames the Phomemo raster like phomemo.js", () => {
    const f = [...phomemoFrame({ bytesPerRow: 48, height: 1, mono: new Uint8Array(48) })];
    expect(f.slice(0, 19)).toEqual([27, 78, 13, 5, 27, 78, 4, 15, 31, 17, 10, 29, 118, 48, 0, 48, 0, 1, 0]);
    expect(f.slice(-4)).toEqual([31, 240, 5, 0]);
  });
  it("refuses a bad quantity before touching a printer", async () => {
    const good = { name: "x", price: "5", count: "1" };
    for (const lines of [[], [{ ...good, count: "0" }], [good, { ...good, price: "" }]]) {
      expect((await printPriceLabels({ lines, transport: "phomemo" })).ok).toBe(false);
    }
    expect(toJob({ name: " Bag ", price: "300", count: "1" })).toEqual({ name: "Bag", price: "R 300", copies: 1 });
  });
});

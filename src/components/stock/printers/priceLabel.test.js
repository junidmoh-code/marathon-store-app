import { describe, it, expect } from "vitest";
import { formatPrice, wrapText, tsplPriceLabel, priceLabelHtml, phomemoFrame, printPriceLabels } from "./priceLabel";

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
    const h = priceLabelHtml({ name: "<b>", price: "R 5" }, 4);
    expect(h.match(/<section/g)).toHaveLength(4);
    expect(h).not.toContain("<b>");
  });
  it("frames the Phomemo raster like phomemo.js", () => {
    const f = [...phomemoFrame({ bytesPerRow: 48, height: 1, mono: new Uint8Array(48) })];
    expect(f.slice(0, 19)).toEqual([27, 78, 13, 5, 27, 78, 4, 15, 31, 17, 10, 29, 118, 48, 0, 48, 0, 1, 0]);
    expect(f.slice(-4)).toEqual([31, 240, 5, 0]);
  });
  it("refuses a bad quantity before touching a printer", async () => {
    const res = await printPriceLabels({ name: "x", price: "5", count: 0, transport: "phomemo" });
    expect(res.ok).toBe(false);
  });
});

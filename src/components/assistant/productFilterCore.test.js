import { describe, it, expect } from "vitest";
import {
  sameFilterResult, applyProductFilter, emptyFilter, toggleBrand, toggleSize, setRange, setPriceBox, clearPrice, activeCount, priceBounds,
  brandOptions, sizeOptions, defaultSizeOrder,
} from "./productFilterCore";
import { retailPriceOf } from "../../utils/retailPrice";
import { sizesOf } from "./assistantOrderModel";
import { kidsBothLabel } from "../../utils/kidsSizeChart";
import { formatSize } from "../../utils/sizeLabel";

const P = (id, brand, price, sizes, extra = {}) => ({ id, name: `${brand} ${id}`, brand, retailPrice: price, sizes, ...extra });
const LIST = [
  P("a", "Nike", 450, ["7", "8"]),
  P("b", "Nike", 450, ["9"]),
  P("c", "Jordan", 450, ["8"]),
  P("d", "Adidas", 800, ["8", "9"]),
  P("e", "Nike", null, ["8"]),
  P("f", "Nike", 450, ["8"]),   // size 8 out, on display
  P("g", "Nike", 450, ["8"]),   // size 8 out, NOT on display
  P("h", "Puma", 300, ["8", "10"]),
];
const labelOf = (p, sz) => kidsBothLabel(sz, p) ?? (sz === "Free Size" ? "One size" : formatSize(sz, p));
// Stand-in for the size sheet's own gate: f8 out + sign, g8 out no sign, everything else in stock.
const sizeState = (p, sz) => {
  if (p.id === "f" && sz === "8") return { out: true, loading: false, dInfo: { units: 1 } };
  if (p.id === "g" && sz === "8") return { out: true, loading: false, dInfo: null };
  return { out: false, loading: false, dInfo: null };
};
const run = (filter, list = LIST, st = sizeState) => applyProductFilter(list, filter, { retailPriceOf, sizesOf, labelOf, sizeState: st });
const ids = (r) => r.list.map((p) => p.id);
const F = (over) => ({ ...emptyFilter(), ...over });

describe("S100 filter — each alone and combined", () => {
  it("no filter: the SAME list, same order, same reference", () => {
    const r = run(emptyFilter());
    expect(r.list).toBe(LIST);
    expect(r.active).toBe(false);
  });
  it("brand only (one or more)", () => {
    expect(ids(run(toggleBrand(emptyFilter(), "Jordan")))).toEqual(["c"]);
    expect(ids(run(toggleBrand(toggleBrand(emptyFilter(), "Jordan"), "Adidas")))).toEqual(["c", "d"]);
  });
  it("price only: one box is an exact price; products with no price drop out", () => {
    expect(ids(run(setPriceBox(emptyFilter(), "from", "450")))).toEqual(["a", "b", "c", "f", "g"]);
    expect(ids(run(setPriceBox(emptyFilter(), "to", "450")))).toEqual(["a", "b", "c", "f", "g"]);
    expect(ids(run(setPriceBox(emptyFilter(), "from", "300")))).toEqual(["h"]);
  });
  it("price: both boxes make a range, inclusive; a tapped range works", () => {
    let f = setPriceBox(setPriceBox(emptyFilter(), "from", "300"), "to", "500");
    expect(ids(run(f))).toEqual(["a", "b", "c", "f", "g", "h"]);
    expect(ids(run(setRange(emptyFilter(), "500-800")))).toEqual(["d"]);
    expect(ids(run(setRange(emptyFilter(), "1200+")))).toEqual([]);
    expect(ids(run(setRange(emptyFilter(), "u300")))).toEqual([]);
    // tapping the active range again clears it; typing in a box drops the range
    expect(priceBounds(setRange(setRange(emptyFilter(), "u300"), "u300").price)).toBeNull();
    expect(setPriceBox(setRange(emptyFilter(), "u300"), "from", "5").price.range).toBeNull();
  });
  it("size only (any of the sizes tapped)", () => {
    expect(ids(run(toggleSize(emptyFilter(), "10")))).toEqual(["h"]);
    expect(ids(run(toggleSize(toggleSize(emptyFilter(), "7"), "10")))).toEqual(["a", "h"]);
  });
  it("all three, and all three with typed text", () => {
    const f = toggleSize(setPriceBox(toggleBrand(emptyFilter(), "Nike"), "from", "450"), "8");
    expect(ids(run(f))).toEqual(["a", "f"]);                       // g has no 8 to order or show
    const typed = LIST.filter((p) => /nike/i.test(p.name) && p.id !== "a");   // the typed search narrowed the list first
    expect(ids(run(f, typed))).toEqual(["f"]);
  });
  it("price 450 with size 8: only shoes at 450 with an 8 to order or on display", () => {
    const f = toggleSize(setPriceBox(emptyFilter(), "from", "450"), "8");
    const r = run(f);
    expect(ids(r)).toEqual(["a", "c", "f"]);
    expect(r.lastPairIds.has("f")).toBe(true);                      // last pair, carries the sign
    expect(r.lastPairIds.has("a")).toBe(false);
  });
  it("a size that is out and not on display does not match", () => {
    expect(ids(run(toggleSize(emptyFilter(), "8")))).not.toContain("g");
  });
  it("a product with an orderable size AND a display-only one is a normal match", () => {
    const st = (p, sz) => (sz === "8" ? { out: true, loading: false, dInfo: {} } : { out: false, loading: false, dInfo: null });
    const r = run(toggleSize(toggleSize(emptyFilter(), "8"), "9"), [P("x", "Nike", 450, ["8", "9"])], st);
    expect(ids(r)).toEqual(["x"]);
    expect(r.lastPairIds.size).toBe(0);
  });
  it("stock still loading: not a miss and not a match, and the caller is told", () => {
    const st = () => ({ out: false, loading: true, dInfo: null });
    const r = run(toggleSize(emptyFilter(), "8"), LIST, st);
    expect(r.list).toEqual([]);
    expect(r.loading).toBe(true);
  });
});

describe("S100 filter — chips, options, labels", () => {
  it("clear one chip, clear all, and the button's count", () => {
    let f = toggleSize(setPriceBox(toggleBrand(emptyFilter(), "Nike"), "from", "450"), "8");
    expect(activeCount(f)).toBe(3);
    f = toggleBrand(f, "Nike");
    expect(activeCount(f)).toBe(2);
    f = clearPrice(f);
    expect(activeCount(f)).toBe(1);
    expect(activeCount(emptyFilter())).toBe(0);
  });
  it("brands: only those on the screen, most common first, none for unbranded", () => {
    expect(brandOptions(LIST)).toEqual([["Nike", 5], ["Adidas", 1], ["Jordan", 1], ["Puma", 1]]);
    expect(brandOptions([{ id: "z", brand: null }])).toEqual([]);
  });
  it("sizes: from the products on screen, in size order", () => {
    expect(sizeOptions(LIST, { sizesOf, labelOf }).map((o) => o.label)).toEqual(["7", "8", "9", "10"]);
    expect(defaultSizeOrder(["XL", "S", "10", "M", "9", "One size"])).toEqual(["9", "10", "S", "M", "XL", "One size"]);
    expect(defaultSizeOrder(["XL-36", "S-30", "L-34", "M-32"])).toEqual(["S-30", "M-32", "L-34", "XL-36"]);
  });
  it("kids sizes follow the existing EU / UK labels", () => {
    const kid = P("k", "Nike", 450, ["30", "31"], { name: "Nike Kids Dunk" });
    const labels = sizeOptions([kid], { sizesOf, labelOf }).map((o) => o.label);
    expect(labels[0]).toBe(kidsBothLabel("30", kid) ?? "30");
    const r = run(toggleSize(emptyFilter(), labels[0]), [kid]);
    expect(ids(r)).toEqual(["k"]);
  });
  it("customer clothing: letter sizes filter the same way", () => {
    const tee = P("t", "Nike", 300, ["S", "M", "L"], { productType: "clothing" });
    const labels = sizeOptions([tee], { sizesOf, labelOf }).map((o) => o.label);   // what staff see (e.g. "Medium")
    expect(labels).toHaveLength(3);
    expect(ids(run(toggleSize(emptyFilter(), labels[1]), [tee]))).toEqual(["t"]);
  });
});

describe("S100 stability and typing", () => {
  it("the same products in the same order are the same result (no new list for a stock tick)", () => {
    const f = toggleBrand(emptyFilter(), "Nike");
    expect(sameFilterResult(run(f), run(f))).toBe(true);
    expect(sameFilterResult(run(f), run(toggleBrand(emptyFilter(), "Jordan")))).toBe(false);
  });
  it("the box keeps what is typed; a thousands comma means 1200, a decimal comma means 449.99", () => {
    expect(setPriceBox(emptyFilter(), "from", "1,200").price.from).toBe("1,200");
    expect(setPriceBox(emptyFilter(), "from", "449,").price.from).toBe("449,");
    expect(priceBounds(setPriceBox(emptyFilter(), "from", "1,200").price).min).toBe(1200);
    expect(priceBounds(setPriceBox(emptyFilter(), "from", "449,99").price).min).toBe(449.99);
  });
});

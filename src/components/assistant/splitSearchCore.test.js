import { describe, it, expect } from "vitest";
import { parseLeft, parsePrice, brandFromTyped, applySplit, sameSplitResult, sizeMatches, emptySplit, warmBrands } from "./splitSearchCore";

const retailPriceOf = (p) => (p.retailPrice ?? p.price ?? null);
const sizesOf = (p) => p.sizes || [];
const labelOf = (p, sz) => sz;
const mk = (id, name, brand, price, sizes = ["5", "6", "7"]) => ({ id, name, brand, retailPrice: price, sizes });
const LIST = [
  mk("a", "Nike Dunk Low", "Nike", 450),
  mk("b", "Nike Air Max 90", "Nike", 650),
  mk("c", "Adidas Samba OG", "Adidas", 450),
  mk("d", "Air Jordan 1 Low", "Jordan", 520),
  mk("e", "Trust Runner", "Trust", 480),
  mk("f", "Yishanhou1261 Slide", "Yishanhou1261", 430),
  mk("g", "Nike Cortez", "Nike", 540),
  mk("h", "Nike Blazer", "Nike", 350),
  mk("i", "Nike Vomero", "Nike", 551),
  mk("j", "Nike Pegasus", "Nike", null),
  mk("k", "Nike Zoom", "Nike", 349),
];
// stock: every size orderable, except the overrides
const state = (over = {}) => (p, sz) => over[`${p.id}:${sz}`] || { out: false, loading: false, dInfo: null };
const run = (left, right, over, list = LIST) => applySplit(list, { ...emptySplit(), open: true, left, right }, { retailPriceOf, sizesOf, labelOf, sizeState: state(over) });
const ids = (r) => r.list.map((p) => p.id);

describe("left half reading", () => {
  it("brand + size in the forms Junid typed", () => {
    expect(parseLeft("Nike size 6")).toMatchObject({ brand: "Nike", size: "6" });
    expect(parseLeft("Adidas 6")).toMatchObject({ brand: "Adidas", size: "6" });
    expect(parseLeft("size 6")).toMatchObject({ brand: null, size: "6" });
    expect(parseLeft("6")).toMatchObject({ brand: null, size: "6" });
    expect(parseLeft("Nike")).toMatchObject({ brand: "Nike", size: null });
    expect(parseLeft("Nike size 6.5")).toMatchObject({ size: "6.5" });
  });
  it("junk words are never a brand", () => {
    for (const w of ["Trust", "Yellow", "Vests", "Yishanhou1261", "yomo", "Shambeen"]) {
      expect(brandFromTyped(w)).toBeNull();
      expect(parseLeft(`${w} size 6`).brand).toBeNull();
    }
  });
  it("a brand still being typed resolves once it is unambiguous", () => {
    expect(brandFromTyped("nik")).toBe("Nike");
    expect(brandFromTyped("ni")).toBeNull();
    expect(brandFromTyped("air jordan")).toBe("Jordan");
    expect(brandFromTyped("new balance")).toBe("New Balance");
  });
  it("price reading", () => {
    expect(parsePrice("450")).toBe(450);
    expect(parsePrice("449,99")).toBe(449.99);
    expect(parsePrice("1,200")).toBe(1200);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("abc")).toBeNull();
  });
  it("size matching: raw size and the label staff see", () => {
    expect(sizeMatches("6", "6", "6")).toBe(true);
    expect(sizeMatches("6", "36", "36 / UK 6")).toBe(true);
    expect(sizeMatches("m", "M", "M-32")).toBe(true);
    expect(sizeMatches("6", "16", "16")).toBe(false);
    expect(sizeMatches("6", "6.5", "6.5")).toBe(false);
  });
});

describe("applySplit", () => {
  it("both halves empty: the SAME list, nothing changes", () => {
    const r = run("", "");
    expect(r.list).toBe(LIST);
    expect(r.active).toBe(false);
  });
  it("junk alone or empty size words change nothing", () => {
    expect(run("Trust", "").list).toBe(LIST);
    expect(run("size", "").list).toBe(LIST);
  });
  it("Nike alone: all Nike, in the list's order; Air Jordan is a Jordan", () => {
    expect(ids(run("Nike", ""))).toEqual(["a", "b", "g", "h", "i", "j", "k"]);
    expect(ids(run("Jordan", ""))).toEqual(["d"]);
  });
  it("a product whose stored brand is junk still matches by its name", () => {
    const l = [mk("x", "Nike Dunk", "Trust", 400), mk("y", "Trust Runner", "Trust", 400)];
    expect(ids(run("Nike", "", {}, l))).toEqual(["x"]);
    expect(ids(run("Trust", "", {}, l))).toEqual(["x", "y"]);   // junk is not a brand: no brand filter
  });
  it("size alone ('size 6' and '6') keeps products with that size available", () => {
    const over = { "a:6": { out: true, loading: false, dInfo: null } };
    expect(ids(run("size 6", "", over))).not.toContain("a");
    expect(ids(run("6", "", over))).toEqual(ids(run("size 6", "", over)));
    expect(ids(run("6", "", {}))).toHaveLength(LIST.length);
  });
  it("Nike size 6 and Adidas 6", () => {
    const over = { "a:6": { out: true, loading: false, dInfo: null }, "c:6": { out: true, loading: false, dInfo: null } };
    expect(ids(run("Nike size 6", "", over))).toEqual(["b", "g", "h", "i", "j", "k"]);
    expect(ids(run("Adidas 6", "", over))).toEqual([]);
  });
  it("an out size that is on display still shows, with the display marker", () => {
    const over = { "a:6": { out: true, loading: false, dInfo: { sign: 1 } } };
    const r = run("Nike size 6", "", over);
    expect(ids(r)).toContain("a");
    expect([...r.lastPairIds]).toEqual(["a"]);
  });
  it("a size not on the product never matches", () => {
    expect(ids(run("size 9", ""))).toEqual([]);
  });
  it("450 alone: exact first, then within R100 nearest first, nothing beyond", () => {
    const r = run("", "450");
    expect(ids(r)).toEqual(["a", "c", "f", "e", "d", "g", "h"]);
    expect(ids(r).slice(0, 2).sort()).toEqual(["a", "c"]);       // exact R450 first (list order)
    const prices = r.list.map((p) => p.retailPrice);
    const dists = prices.map((v) => Math.abs(v - 450));
    expect(dists).toEqual([...dists].sort((x, y) => x - y));      // nearest first
    expect(Math.max(...dists)).toBeLessThanOrEqual(100);
    expect(ids(r)).not.toContain("b");                            // 650
    expect(ids(r)).not.toContain("j");                            // no price
  });
  it("R100 boundary is inclusive, R101 is out", () => {
    const r = run("", "450");
    expect(ids(r)).toContain("h");        // 350 = exactly 100 away
    expect(ids(r)).not.toContain("k");    // 349 = 101 away
    expect(ids(r)).toContain("g");        // 540
    expect(ids(r)).not.toContain("i");    // 551 = 101 away
  });
  it("Nike size 6 + 450: Nike with size 6, R450 first then nearest", () => {
    const r = run("Nike size 6", "450");
    expect(ids(r)).toEqual(["a", "g", "h"]);
    expect(r.priceOrder).toBe(true);
  });
  it("live: each keystroke is a valid, narrowing or changing answer", () => {
    const seen = ["N", "Ni", "Nik", "Nike", "Nike ", "Nike s", "Nike size", "Nike size 6"].map((t) => ids(run(t, "")).length);
    expect(seen.at(-1)).toBeLessThanOrEqual(seen[3]);
    expect(seen[3]).toBe(7);
    const price = ["4", "45", "450"].map((t) => ids(run("", t)).length);
    expect(price[2]).toBe(7);            // 450 → a c f e d g h
  });
  it("a size that is still loading is never an empty answer", () => {
    const over = Object.fromEntries(LIST.map((p) => [`${p.id}:6`, { out: false, loading: true, dInfo: null }]));
    const r = run("size 6", "", over);
    expect(r.list).toEqual([]);
    expect(r.loading).toBe(true);
  });
  it("sameSplitResult keeps the previous list when nothing moved", () => {
    expect(sameSplitResult(run("Nike", ""), run("Nike", ""))).toBe(true);
    expect(sameSplitResult(run("Nike", ""), run("Adidas", ""))).toBe(false);
  });
  it("it combines with the main search: it filters whatever list it is handed", () => {
    const typed = LIST.filter((p) => /dunk|blazer/i.test(p.name));
    expect(ids(run("Nike", "450", {}, typed))).toEqual(["a", "h"]);
  });
});

describe("warmBrands", () => {
  it("fills a slice at a time and can be cancelled", () => {
    const jobs = [];
    const cancel = warmBrands(LIST, { chunk: 4, schedule: (f) => { jobs.push(f); return jobs.length; }, cancel: () => {} });
    expect(jobs.length).toBe(1);
    jobs.shift()(); expect(jobs.length).toBe(1);
    jobs.shift()(); jobs.shift()?.();
    cancel();
  });
});

describe("letter sizes and glued words", () => {
  it("clothing letter sizes without the word size, and free size", () => {
    expect(parseLeft("Nike M")).toMatchObject({ brand: "Nike", size: "m" });
    expect(parseLeft("Nike 2XL")).toMatchObject({ size: "xxl" });
    expect(parseLeft("size xl")).toMatchObject({ brand: null, size: "xl" });
    expect(parseLeft("Nike free size")).toMatchObject({ brand: "Nike", size: "free" });
    expect(sizeMatches("xxl", "XXL", "XXL")).toBe(true);
    expect(sizeMatches("free", "Free Size", "One size")).toBe(true);
  });
  it("Jordan1 stays the brand (it is an alias)", () => { expect(parseLeft("Jordan1")).toMatchObject({ brand: "Jordan", size: null }); });
  it("Nike6 reads as Nike size 6; a supplier code stays junk", () => {
    expect(parseLeft("Nike6")).toMatchObject({ brand: "Nike", size: "6" });
    expect(parseLeft("Yishanhou1261")).toMatchObject({ brand: null, size: null });
  });
});

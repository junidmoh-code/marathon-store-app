import { describe, it, expect } from "vitest";
import {
  adminListFilter, missingPricesFilter, reviewCategoriesFilter, reviewPhotosPick,
  bulkPricingSearch, specialsCandidates, assignCategoriesFilter,
} from "./adminSearch";
import { filterProducts } from "../concrete/AllProductsList";
import { productMatchesQuery } from "../../utils/productSearch";

const hat = { id: "p1797516962586", name: "Lacoste bucket hut red", category: "Clothing", sku: "7687", barcode: "00045800", barcodes: { _: "00045801" }, photoUrl: "x", subcategory: "Uncategorized" };
const diesel = { id: "p1792067594827", name: "Diesel brown jean 5801#", category: "Clothing", photoUrl: "x", subcategory: "Uncategorized" };
const nike = { id: "p1782003334682", name: "Nike Air Max Plus White Black", category: "Footwear", sku: "1398", barcode: "00009343", barcodes: { 6: "00009344", 7: "00009345", _: "00017997" }, photoUrl: "x", subcategory: "Uncategorized" };
const tee = { id: "p1782311641099", name: "Determination 1997 T-Shirt Navy", category: "Clothing", photoUrl: "x", subcategory: "Uncategorized" };
const rolex = { id: "p1797506349249", name: "Rolex Sea-Dweller - Black Dial Black Bezel Steel", category: "Accessories", sku: "7628", barcode: "00045620", barcodes: { _: "00045621" }, photoUrl: "x", subcategory: "Uncategorized" };
const ALL = () => [diesel, tee, rolex, nike, hat];
const ids = (l) => l.map((p) => p.id);

const FILTERS = {
  adminClothing: (q) => adminListFilter(ALL(), q, "Clothing"),
  adminFootwear: (q) => adminListFilter(ALL(), q, "Footwear"),
  missing: (q) => missingPricesFilter(ALL().filter((p) => p.id), q),
  reviewCats: (q) => reviewCategoriesFilter(ALL(), q),
  photos: (q) => reviewPhotosPick(ALL(), q, { recent: false }),
  photosRecent: (q) => reviewPhotosPick(ALL(), q, { recent: true, cutoff: 0, uploadTs: (p) => Number(p.id.slice(1)), cap: 3 }),
  allProducts: (q) => filterProducts(ALL(), { q }),
  bulk: (q) => bulkPricingSearch(ALL(), q),
  specials: (q) => specialsCandidates(ALL(), {}, q),
  assign: (q) => assignCategoriesFilter(ALL(), { query: q }),
};
// Filters that match names fuzzily (productMatchesQuery) vs plain substring.
const FUZZY = ["adminClothing", "photos", "photosRecent", "allProducts"];

describe.each(Object.keys(FILTERS))("%s", (name) => {
  const run = FILTERS[name];
  it.each(["45801", "00045801", "#45801"])("pill %s puts the Lacoste hat first", (q) => {
    const r = run(q);
    expect(r[0].id).toBe(hat.id);
    expect(ids(r).includes(diesel.id)).toBe(FUZZY.includes(name) ? productMatchesQuery(diesel, q) : false);
  });
  it.each(["17997", "0017997"])("pill %s puts the Air Max first (when its tab is in scope)", (q) => {
    if (name === "adminFootwear") return;
    expect(run(q)[0].id).toBe(nike.id);
  });
  it("existing searches unchanged", () => {
    // adminClothing only lists its own tab, adminFootwear only Footwear; review categories has no sku search.
    if (name !== "adminClothing" && name !== "adminFootwear") expect(ids(run("air max"))).toContain(nike.id);
    if (name === "adminFootwear") expect(ids(run("air max"))).toContain(nike.id);
    if (name !== "adminFootwear" && name !== "reviewCats") expect(ids(run("7687"))).toContain(hat.id);
    if (name !== "adminFootwear") expect(ids(run("Diesel"))).toContain(diesel.id);
  });
});

describe("admin list tabs", () => {
  it("Footwear tab shows the Air Max for its pill number and name", () => {
    expect(adminListFilter(ALL(), "17997", "Footwear")[0].id).toBe(nike.id);
    expect(adminListFilter(ALL(), "0017997", "Footwear")[0].id).toBe(nike.id);
    expect(ids(adminListFilter(ALL(), "air max", "Footwear"))).toEqual([nike.id]);
  });
  it("Clothing tab shows other-tab products only on an exact pill number", () => {
    expect(ids(adminListFilter(ALL(), "air max", "Clothing"))).not.toContain(nike.id);
    expect(ids(adminListFilter(ALL(), "17997", "Clothing"))).toContain(nike.id);
    // per-size code (rank 1) of another tab does not leak in
    expect(ids(adminListFilter(ALL(), "9344", "Clothing"))).not.toContain(nike.id);
  });
  it("empty query returns the tab list in input order", () => {
    expect(ids(adminListFilter(ALL(), "", "Clothing"))).toEqual([diesel.id, tee.id, hat.id]);
    expect(ids(adminListFilter(ALL(), "  ", "Footwear"))).toEqual([nike.id]);
  });
});

describe("empty query and ordering", () => {
  it("missing prices: date sort then unchanged", () => {
    const a = { id: "p1", name: "A" }, b = { id: "p2", name: "B" };
    expect(ids(missingPricesFilter([a, b], "", "newest"))).toEqual(["p2", "p1"]);
    expect(ids(missingPricesFilter([b, a], "", "oldest"))).toEqual(["p1", "p2"]);
  });
  it("review categories: name sorted", () => {
    expect(ids(reviewCategoriesFilter(ALL(), ""))).toEqual([tee.id, diesel.id, hat.id, nike.id, rolex.id]);
  });
  it("review photos recent: newest first, capped, pill never sliced away", () => {
    const opts = { recent: true, cutoff: 0, uploadTs: (p) => Number(p.id.slice(1)), cap: 1 };
    expect(ids(reviewPhotosPick(ALL(), "", opts))).toEqual([hat.id]);
    expect(ids(reviewPhotosPick(ALL(), "17997", opts))).toEqual([nike.id]);
    expect(ids(reviewPhotosPick(ALL(), "", { ...opts, cutoff: Infinity }))).toEqual([]);
  });
  it("specials: empty query gives no candidates; active specials excluded", () => {
    expect(specialsCandidates(ALL(), {}, "")).toEqual([]);
    expect(ids(specialsCandidates(ALL(), { [hat.id]: {} }, "45801"))).toEqual([]);
  });
  it("bulk pricing: empty query returns list as is", () => {
    const l = ALL();
    expect(bulkPricingSearch(l, "")).toBe(l);
  });
  it("assign categories: hay match kept, pill added, brand filter honoured", () => {
    const b = { ...hat, brand: "Lacoste" };
    expect(ids(assignCategoriesFilter([b, nike], { query: "lacoste" }))).toEqual([hat.id]);
    expect(ids(assignCategoriesFilter([b, nike], { query: "45801" }))).toEqual([hat.id]);
    expect(ids(assignCategoriesFilter([b, nike], { query: "", brandFilter: "Nike" }))).toEqual([]);
    // Name that sorts first still loses to the pill product
    expect(assignCategoriesFilter([{ ...diesel, name: "AAA 45801 thing" }, hat], { query: "45801" })[0].id).toBe(hat.id);
  });
});

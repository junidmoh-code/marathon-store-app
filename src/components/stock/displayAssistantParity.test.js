// The Display Registration card finds every shoe the assistant's Sneakers tab finds for the same query (Junid, 20 Dec 2026).
import { describe, test, expect } from "vitest";
import { buildDisplayAssistant, displayAssistantIds, productIsDisplayShoe } from "./displayShoe";
import { zeroStockSearchCandidates } from "./displayRowCore";
import { codeMatchesQuery } from "../../utils/productSearch";
import { productIsFootwear } from "../../utils/footwearLine";
import { isDeactivated } from "../../utils/deactivation";
import { assistantCatalogue } from "../assistant/assistantCatalogue";
import { buildAssistantFuse, assistantTextSearch } from "../assistant/assistantTextSearch";
import { buildBrandIndex } from "../assistant/brandSearch";

const P = (id, name, extra = {}) => ({ id, name, category: "Footwear", categoryKey: "sneakers", productType: "sneaker", hubs: ["hub2"], ...extra });
const world = [
  P("p1", "Jordan 1 Mid Triple White (2018)", { barcode: "00034616", barcodes: { "7": "00034618" } }),
  P("p2", "DR martens boots", { categoryKey: "designer-shoes", productType: undefined, barcodes: { "8": "00026178" } }),
  P("p3", "Nike Dunk Low Panda", { barcode: "00041624" }),
  P("p4", "Dior loafers black white", { categoryKey: "designer-shoes" }),
  P("p5", "Windrunner Jacket", { category: "Clothing", categoryKey: "jackets", productType: "sneaker" }),
  P("p6", "Nebras", { category: "Perfume", categoryKey: "perfumes", productType: undefined }),
  P("p7", "Old Deactivated Shoe", { deactivated: true }),
  P("p8", "Pine only shoe", { hubs: ["hub3"] }),
];

// The card's lookup, as DisplayRegistrationView builds it: its own name/code match OR the assistant's ids.
const cardFinds = (products, hubPair, q) => {
  const ctx = buildDisplayAssistant({ products, hubPair, isDeactivated });
  const ids = displayAssistantIds(ctx, q);
  const alsoMatch = (p) => codeMatchesQuery(p, q) || !!(ids && ids.has(p.id));
  return new Set(zeroStockSearchCandidates({ products, candidates: [], q, alsoMatch, hubs: hubPair, isFootwear: productIsDisplayShoe, isDeactivated }).map((c) => c.productId));
};
const assistantFinds = (products, q) => {
  const base = assistantCatalogue({ products, wantsClothing: false, storeMode: "central", showDeactivated: false, isDeactivated, servedHubs: null });
  return new Set(assistantTextSearch({ base, fuse: buildAssistantFuse(base), brandIndex: buildBrandIndex(base), q }).map((p) => p.id));
};

describe("display card vs assistant Sneakers tab", () => {
  test("the two shoes of 26178: a fuzzy name hit and a designer-shoes code hit are both found", () => {
    const got = cardFinds(world, ["hub1", "hub2"], "26178");
    expect(got.has("p1")).toBe(true);   // assistant lists it (fuzzy on the name)
    expect(got.has("p2")).toBe(true);   // designer-shoes + barcode substring
  });
  test("designer-shoes count as display shoes; refill's test is unchanged", () => {
    expect(productIsDisplayShoe(world[3])).toBe(true);
    expect(productIsFootwear(world[3])).toBe(false);
    expect(productIsDisplayShoe(world[4])).toBe(false);   // mistyped jacket
    expect(productIsDisplayShoe(world[5])).toBe(false);   // perfume
  });
  test("every real shoe the assistant finds, by name, code or barcode, the card finds", () => {
    const shoes = world.filter((p) => productIsDisplayShoe(p) && !p.deactivated && p.hubs.includes("hub2"));
    const queries = [];
    for (const p of shoes) { queries.push(p.name); if (p.barcode) queries.push(p.barcode); for (const c of Object.values(p.barcodes || {})) queries.push(c); }
    queries.push("26178", "jordan", "nike", "marten", "dior");
    let misses = 0;
    for (const q of queries) {
      const a = assistantFinds(world, q), c = cardFinds(world, ["hub1", "hub2"], q);
      for (const id of a) { const p = world.find((x) => x.id === id); if (productIsDisplayShoe(p) && !c.has(id)) misses += 1; }
    }
    expect(misses).toBe(0);
  });
  test("non-shoes, deactivated and the other wall's shoes stay out", () => {
    const c = cardFinds(world, ["hub1", "hub2"], "e");
    expect(c.has("p5") || c.has("p6") || c.has("p7") || c.has("p8")).toBe(false);
  });
});

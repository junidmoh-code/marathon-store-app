// S129: the assistant view's search was moved into assistantSearch.js so the Display Registration card can share it.
// REFERENCE below is the ORIGINAL inline code from App.jsx AssistantView (copied verbatim before the move); the shared
// function must return exactly the same list, in the same order, for every query. Catalogue: 25 real products
// (the Sambarose / Samba / Campus families and neighbours), read one record at a time.
import { describe, it, expect } from "vitest";
import Fuse from "fuse.js";
import CATALOGUE from "./__fixtures__/displaySearchCatalogue.json";
import { assistantCodeHits } from "./assistantCodeLookup";
import { buildBrandIndex, matchBrandQuery, brandResults } from "./brandSearch";
import { makeAssistantFuse, assistantTextSearch, searchLikeAssistant } from "./assistantSearch";

function reference(base, q) {   // ← the original textFiltered body, byte for byte in behaviour
  const fuse = new Fuse(base, { keys: [{ name: "name", weight: 0.85 }, { name: "category", weight: 0.15 }], threshold: 0.4, ignoreLocation: true, minMatchCharLength: 2 });
  const brandIndex = buildBrandIndex(base);
  const codeHits = assistantCodeHits(base, q);
  const merge = (rest) => {
    if (!codeHits.length) return rest;
    const seen = new Set(codeHits.map(p => p.id));
    return [...codeHits, ...rest.filter(p => !seen.has(p.id))];
  };
  const bq = matchBrandQuery(brandIndex, q);
  if (bq) {
    const pool = brandResults(base, bq.key);
    if (!bq.rest) return merge(pool);
    const inPool = new Set(pool.map(p => p.id));
    if (bq.rest.length < 2) return merge(pool.filter(p => p.name.toLowerCase().includes(bq.rest)));
    return merge(fuse.search(bq.rest).map(r => r.item).filter(p => inPool.has(p.id)));
  }
  if (q.length < 2) {
    const lc = q.toLowerCase();
    return merge(base.filter(p => p.name.toLowerCase().includes(lc) || (p.category || "").toLowerCase().includes(lc)));
  }
  return merge(fuse.search(q).map(r => r.item));
}

export const QUERIES = [
  "adidas sambarose", "sambarose", "sambrose", "samba rose pink", "white black pink samba", "adidas samba pink white",
  "00017400", "17400", "00000615", "campus", "campus drak green", "campus dark gren cream", "green campus", "CAMPUS  GRAY",
  "off-white samba", "offwhite", "adidas", "nike", "nike blazer", "blazr platform", "hello kity", "stussy", "kith", "gazelle indoor",
  "airforce", "air force green", "dunk low grey", "s", "a", "sa", "xyzzy",
];

describe("the assistant's search, moved to one shared file", () => {
  it("returns the same list in the same order as the original inline code, for every query", () => {
    for (const q of QUERIES) {
      const want = reference(CATALOGUE, q).map((p) => p.id);
      const got = assistantTextSearch({ base: CATALOGUE, fuse: makeAssistantFuse(CATALOGUE), brandIndex: buildBrandIndex(CATALOGUE) }, q).map((p) => p.id);
      expect(got, q).toEqual(want);
      expect(searchLikeAssistant(CATALOGUE, q).map((p) => p.id), q).toEqual(want);
    }
  });
  it("nothing typed finds nothing (the card's own default list is untouched)", () => {
    expect(searchLikeAssistant(CATALOGUE, "   ")).toEqual([]);
  });
  it("the label barcode 00017400 lands on the Sambarose White Black Pink first", () => {
    expect(searchLikeAssistant(CATALOGUE, "00017400")[0].name).toBe("Adidas Sambarose White Black Pink");
  });
});

import { describe, it, expect } from "vitest";
import { pickPopular } from "./popularSneakers";

const pool = [{ id: "1", name: "Adidas Samba White" }, { id: "2", name: "Nike Dunk Low" }, { id: "3", name: "Adidas Campus Black" }];
const items = [{ id: "2", n: 9 }, { id: "gone", n: 8 }, { id: "1", n: 7 }, { id: "3", n: 6 }];
const ids = (a) => a.map((p) => p.id);

describe("pickPopular", () => {
  it("keeps popularity order and drops shoes this shop does not offer", () => {
    expect(ids(pickPopular({ items, pool }))).toEqual(["2", "1", "3"]);
  });
  it("narrows to the popular shoes matching every typed word", () => {
    expect(ids(pickPopular({ items, pool, query: "adidas" }))).toEqual(["1", "3"]);
    expect(ids(pickPopular({ items, pool, query: " Samba  adidas " }))).toEqual(["1"]);
    expect(ids(pickPopular({ items, pool, query: "puma" }))).toEqual([]);
  });
  it("leaves out unavailable shoes and respects the limit", () => {
    expect(ids(pickPopular({ items, pool, unavailableIds: new Set(["2"]), limit: 1 }))).toEqual(["1"]);
  });
  it("is empty with no list, and reads a sparse object list", () => {
    expect(pickPopular({ items: null, pool })).toEqual([]);
    expect(ids(pickPopular({ items: { 0: { id: "3" } }, pool }))).toEqual(["3"]);
  });
});

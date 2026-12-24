import { describe, it, expect } from "vitest";
import { popularTopIds, popularFirst, addedAt } from "./popularSneakers";

const list = [
  { id: "p1000000000001", name: "Adidas Samba White" },
  { id: "p1000000000002", name: "Nike Dunk Low" },
  { id: "p1000000000003", name: "Adidas Campus Black" },
  { id: "p1000000000004", name: "Puma Suede" },
];
const [samba, dunk, campus, puma] = list.map((p) => p.id);
const items = [{ id: dunk }, { id: "gone" }, { id: samba }];

describe("popularTopIds", () => {
  it("keeps popularity order and drops shoes this shop does not offer", () => {
    expect(popularTopIds({ items, list })).toEqual([dunk, samba]);
  });
  it("never puts an out-of-stock shoe on top", () => {
    expect(popularTopIds({ items, list, isOut: (p) => p.id === dunk })).toEqual([samba]);
  });
  it("while searching, only a shoe with every typed word moves up", () => {
    expect(popularTopIds({ items, list, query: " Samba adidas " })).toEqual([samba]);
    expect(popularTopIds({ items, list, query: "puma" })).toEqual([]);
  });
  it("respects the limit, and copes with no list or a sparse object", () => {
    expect(popularTopIds({ items, list, limit: 1 })).toEqual([dunk]);
    expect(popularTopIds({ items: null, list })).toEqual([]);
    expect(popularTopIds({ items: { 0: { id: puma } }, list })).toEqual([puma]);
  });
});

describe("popularFirst", () => {
  const ids = (a) => a.map((p) => p.id);
  it("popular first, then newest, losing nothing", () => {
    expect(ids(popularFirst(list, [dunk, samba], { newestNext: true }))).toEqual([dunk, samba, puma, campus]);
  });
  it("keeps the given order below the top block while searching", () => {
    expect(ids(popularFirst(list, [campus]))).toEqual([campus, samba, dunk, puma]);
  });
  it("reads createdAt first, then the id's time", () => {
    expect(addedAt({ id: samba, createdAt: 5 })).toBe(5);
    expect(addedAt({ id: samba })).toBe(1000000000001);
    expect(addedAt({ id: "legacy" })).toBe(0);
  });
});

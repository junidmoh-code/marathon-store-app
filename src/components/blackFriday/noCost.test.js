// NO COST ON NEW ARRIVALS (Junid, 27 Dec 2026): "I don't want to see it." What a photo costs is still recorded; it is shown in Cost Watch only.
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { shownName } from "./shownName.js";
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the photo service's own stop message keeps its reason and loses its rand", () => {
  expect(shownName("stopped at the R10 / 3-minute limit — this call had billed about R10.42")).toBe("stopped at the 3-minute limit");
  expect(shownName("Nike tee: price is R299 now")).toBe("Nike tee: price is R299 now");   // a selling price is not a photo's cost
});
test("neither the page nor Candidates draws a photo's cost", () => {
  for (const p of ["./BlackFridayScreen.jsx", "../bfCandidates/BfCandidatesScreen.jsx", "../bfCandidates/BfSaleStoreList.jsx", "../shared/StageAsk.jsx", "../shared/LookAsk.jsx", "../shared/FindBox.jsx"]) {
    const s = src(p); expect(s, p).not.toMatch(/AI spend|spentZar|costEstimated|Cost: |costText|spentText/); for (const m of s.matchAll(/costZar.{0,40}/g)) expect(m[0], p).toMatch(/> 0/);   // only asked "was it paid", never drawn
  }
});
test("a failed photo's reason is never drawn as the server sent it", () => {
  const s = src("../bfCandidates/BfCandidatesScreen.jsx");
  expect(s).toContain("Failed: {shownName(failed.reason)}"); expect(s).not.toMatch(/\{failed\.reason\}/);
});

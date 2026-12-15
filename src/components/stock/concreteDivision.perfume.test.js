// Concrete keeps perfume (Junid, 15 Dec 2026 13:38) — the client twin agrees
// with the server, and the 10 Nov "never keeps perfume" rule stays gone.
import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { divisionNeverKeeps, divisionKeepsWhole, divisionOwnKeep, DIVISION_NEVER_KEEPS } from "./concreteDivision";
const require = createRequire(import.meta.url);
const dv = require("../../../functions/lib/concrete-division.cjs");

const cases = [
  { category: "Perfume", categoryKey: "perfumes" }, { category: "Perfume" }, { category: "Perfume", deactivated: true },
  { category: "Clothing", categoryKey: "t-shirts" }, { category: "Accessories", categoryKey: "iphone" }, null,
];
describe("Concrete and perfume (15 Dec 2026)", () => {
  it("nothing is never-kept any more; Concrete keeps every perfume; client = server", () => {
    expect(DIVISION_NEVER_KEEPS).toEqual({});
    for (const loc of ["concrete", "marathon-pine", "hub3"]) for (const p of cases) {
      expect(divisionNeverKeeps(loc, p)).toBe(dv.divisionNeverKeeps(loc, p));
      expect(divisionKeepsWhole(loc, p)).toBe(dv.divisionKeepsWhole(loc, p));
    }
    expect(divisionKeepsWhole("concrete", { category: "Perfume" })).toBe(true);
    expect(divisionKeepsWhole("marathon-pine", { category: "Perfume" })).toBe(false);
  });
  it("the Solve reads Concrete's own perfume number", () => {
    const cfg = { categoryPolicy: { perfumes: { concrete: { target: 10, minQty: 5, reorderPoint: 5 } } } };
    expect(divisionOwnKeep(cfg, "concrete", { category: "Perfume" })).toBe(10);
    expect(divisionOwnKeep({}, "concrete", { category: "Perfume" })).toBe(null);
  });
  it("the Seating screen's resolver gives Concrete its own perfume number, not the division's 5", async () => {
    const { resolveTarget } = await import("./seatingCore");
    const config = { concreteDivision: { shopOnly: { perSize: 2, oneSize: 5 } }, categoryPolicy: { perfumes: { concrete: { target: 10, minQty: 5, reorderPoint: 5 } } } };
    const t = resolveTarget({ targets: {}, config, products: { pf: { category: "Perfume", categoryKey: "perfumes" } }, stock: { concrete: { pf: { _: { qty: 1 } } } } }, "concrete", "pf", "");
    expect([t.target, t.reorderPoint]).toEqual([10, 5]);
  });
});

// S69 (Junid 11 Dec 12:36): the old "Initial distribution / Start Distribution /
// Skip for Now" wizard must never open on a receive into Central again.
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const src = (p) => readFileSync(join(__dirname, p), "utf8");
describe("old Initial Distribution wizard is gone from every intake path", () => {
  it("nothing in the app opens it (App.jsx, SetQuantity.jsx)", () => {
    for (const f of ["../../App.jsx", "./SetQuantity.jsx"]) {
      const s = src(f);
      expect(s).not.toMatch(/setDistribOpen\(\s*true\s*\)/);
      expect(s).not.toMatch(/setDistribProduct\(\s*(?!null)[A-Za-z]/);
    }
  });
  it("every receive into Central asks for the intake pop-up instead", () => {
    expect(src("../../App.jsx").match(/requestIntakePopup\(/g).length).toBe(2);
    expect(src("./SetQuantity.jsx")).toMatch(/requestIntakePopup\(product\)/);
  });
});

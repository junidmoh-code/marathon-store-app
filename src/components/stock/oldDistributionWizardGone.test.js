// S69 (Junid 11 Dec 12:36): the old "Initial distribution / Start Distribution /
// Skip for Now" wizard never opens for a sneaker or clothing item received into
// Central — the intake pop-up does. Every other category keeps the wizard.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const src = (p) => readFileSync(join(__dirname, p), "utf8");
describe("the old wizard is gated off for sneakers and clothing on every Central receive", () => {
  it("every place that opens it is behind !intakeDistributes", () => {
    const app = appSource();
    for (const m of app.matchAll(/^.*(setDistribOpen\(\s*true\s*\)|setDistribProduct\(\s*(?!null)[A-Za-z]+\s*\)).*$/gm)) expect(m[0]).toMatch(/!intakeDistributes\(/);
    expect(app.match(/^.*setDistribOpen\(\s*true\s*\).*$/m)[0]).toMatch(/!intakeDistributes\(product\)/);
    expect(src("./SetQuantity.jsx")).toMatch(/if \(intakeDistributes\(product\)\) requestIntakePopup\(product\);\s*else setDistribOpen\(true\);/);
  });
  it("every Central receive of a sneaker or clothing item asks for the intake pop-up", () => {
    expect(appSource().match(/intakeDistributes\([a-z]+\)\) requestIntakePopup\(/g).length).toBe(2);
  });
});

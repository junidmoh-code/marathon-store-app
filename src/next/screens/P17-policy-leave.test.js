// P17-policy: no file calls openOldApp or useLeave without importing it (copied from P14-displays.test.js; R2: a bare
// call throws on the tap). Leaving for today's app goes through useLeave (lead-exits), never openOldApp directly.
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const P17 = ["src/next/screens/P17-policy.jsx", "src/next/screens/P17-policy-seats.jsx", "src/next/screens/P17-policy-parts.jsx",
  "src/next/screens/P17-policy-product.jsx", "src/next/screens/P17-gap-merge.jsx",
  "src/next/hosts/P17-policy-engine.jsx", "src/next/hosts/P17-policy-seating.jsx", "src/next/packages/P17-policy.js"];
const imported = (text, name) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(text);
const called = (text, name) => new RegExp(`\\b${name}\\s*\\(`).test(text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));

describe("P17 leaves for today's app only through what it imports", () => {
  for (const f of P17) it(f, () => {
    const text = fs.readFileSync(f, "utf8");
    for (const name of ["openOldApp", "useLeave"]) if (called(text, name)) expect(imported(text, name), `${f} calls ${name} without importing it`).toBe(true);
    expect(called(text, "openOldApp"), `${f} leaves without useLeave`).toBe(false);
  });
  it("the check itself sees a bare call", () => {
    expect(called('x(); openOldApp("a")', "openOldApp") && !imported('x(); openOldApp("a")', "openOldApp")).toBe(true);
    expect(imported('import { SCREENS, openOldApp } from "../registry";', "openOldApp")).toBe(true);
  });
});

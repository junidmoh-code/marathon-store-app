// P12-count: no file calls openOldApp or useLeave without importing it (copied from P14-displays.test.js, ae179395).
// Leaving for today's app goes through useLeave (lead-exits), so a held cart is never lost on the way.
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const P12 = ["src/next/screens/P12-count.jsx", "src/next/screens/P12-count-session.jsx", "src/next/screens/P12-count-review.jsx",
  "src/next/hosts/P12-count.jsx", "src/next/packages/P12-count.js"];
const imported = (text, name) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(text);
const called = (text, name) => new RegExp(`\\b${name}\\s*\\(`).test(text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));

describe("P12 leaves for today's app only through what it imports", () => {
  for (const f of P12) it(f, () => {
    const text = fs.readFileSync(f, "utf8");
    for (const name of ["openOldApp", "useLeave"]) if (called(text, name)) expect(imported(text, name), `${f} calls ${name} without importing it`).toBe(true);
    expect(called(text, "openOldApp"), `${f} leaves through useLeave, not openOldApp`).toBe(false);
  });
  it("the check itself sees a bare call", () => {
    expect(called('x(); openOldApp("a")', "openOldApp") && !imported('x(); openOldApp("a")', "openOldApp")).toBe(true);
    expect(imported('import { SCREENS, openOldApp } from "../registry";', "openOldApp")).toBe(true);
  });
});

// P14-displays: no file calls openOldApp without importing it (R2: merge b0eceb54 left two bare calls after lead-exits
// took it out of the import, which throws on the tap). Leaving for today's app goes through useLeave.
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const P14 = ["src/next/screens/P14-displays.jsx", "src/next/screens/P14-displays-records.jsx", "src/next/screens/P14-displays-labels.jsx",
  "src/next/hosts/P14-displays.jsx", "src/next/packages/P14-displays.js"];
const imported = (text, name) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(text);
const called = (text, name) => new RegExp(`\\b${name}\\s*\\(`).test(text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));

describe("P14 leaves for today's app only through what it imports", () => {
  for (const f of P14) it(f, () => {
    const text = fs.readFileSync(f, "utf8");
    for (const name of ["openOldApp", "useLeave"]) if (called(text, name)) expect(imported(text, name), `${f} calls ${name} without importing it`).toBe(true);
  });
  it("the check itself sees a bare call", () => {
    expect(called('x(); openOldApp("a")', "openOldApp") && !imported('x(); openOldApp("a")', "openOldApp")).toBe(true);
    expect(imported('import { SCREENS, openOldApp } from "../registry";', "openOldApp")).toBe(true);
  });
});

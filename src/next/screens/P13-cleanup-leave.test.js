// P13-cleanup: leaving for today's app goes only through useLeave (lead-exits), which keeps a cart or an order in hand
// from being lost: no P13 file calls openOldApp itself, and none calls useLeave without importing it.
// After P14-displays.test.js (ae179395).
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const P13 = ["src/next/screens/P13-cleanup-duplicates.jsx", "src/next/screens/P13-cleanup-merge.jsx", "src/next/screens/P13-cleanup-shared.jsx",
  "src/next/screens/P13-cleanup-hub.jsx", "src/next/hosts/P13-cleanup.jsx", "src/next/packages/P13-cleanup.js"];
const imported = (text, name) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(text);
const called = (text, name) => new RegExp(`\\b${name}\\s*\\(`).test(text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));

describe("P13 leaves for today's app only through useLeave", () => {
  for (const f of P13) it(f, () => {
    const text = fs.readFileSync(f, "utf8");
    expect(called(text, "openOldApp"), `${f} calls openOldApp directly`).toBe(false);
    expect(imported(text, "openOldApp"), `${f} imports openOldApp`).toBe(false);
    if (called(text, "useLeave")) expect(imported(text, "useLeave"), `${f} calls useLeave without importing it`).toBe(true);
  });
  it("the check itself sees a bare call", () => {
    expect(called('x(); openOldApp("a")', "openOldApp")).toBe(true);
    expect(called('// openOldApp("a")', "openOldApp")).toBe(false);
    expect(imported('import { CART_FIRST, useLeave } from "./lead-exits";', "useLeave")).toBe(true);
  });
});

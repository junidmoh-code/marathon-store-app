// P15-health: no P15 file calls openOldApp itself (R2 F1 on 0ac46ce6: a bare call can lose a held cart). Leaving for
// today's app goes through useLeave (lead-exits), imported where it is used. After P14-displays.test.js.
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const P15 = ["src/next/screens/P15-health.jsx", "src/next/screens/P15-health-attention.jsx", "src/next/screens/P15-health-decisions.jsx",
  "src/next/screens/P15-health-copied.jsx", "src/next/screens/P15-health-decisions-copied.jsx", "src/next/hosts/P15-health.jsx", "src/next/packages/P15-health.js"];
const imported = (text, name) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(text);
const called = (text, name) => new RegExp(`\\b${name}\\s*\\(`).test(text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));

describe("P15 leaves for today's app only through useLeave", () => {
  for (const f of P15) it(f, () => {
    const text = fs.readFileSync(f, "utf8");
    expect(called(text, "openOldApp") || imported(text, "openOldApp"), `${f} uses openOldApp; leave through useLeave`).toBe(false);
    if (called(text, "useLeave")) expect(imported(text, "useLeave"), `${f} calls useLeave without importing it`).toBe(true);
  });
  it("the check itself sees a bare call", () => {
    expect(called('x(); openOldApp("a")', "openOldApp")).toBe(true);
    expect(called('// openOldApp("a")', "openOldApp")).toBe(false);
    expect(imported('import { CART_FIRST, useLeave } from "./lead-exits";', "useLeave")).toBe(true);
  });
});

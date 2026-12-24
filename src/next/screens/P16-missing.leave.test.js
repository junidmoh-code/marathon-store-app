// P16-missing: no file calls openOldApp or useLeave without importing it (copied from P14-displays.test.js), and
// P16's own files leave for today's app only through useLeave (lead-exits), never by a bare openOldApp.
// The word-for-word copy (hosts/P16-missing-engine.jsx) is not P16's own drawing; it calls neither.
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const P16 = ["src/next/screens/P16-missing.jsx", "src/next/screens/P16-missing-more.jsx", "src/next/hosts/P16-missing.jsx",
  "src/next/packages/P16-missing.js"];
const imported = (text, name) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(text);
const called = (text, name) => new RegExp(`\\b${name}\\s*\\(`).test(text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));

describe("P16 leaves for today's app only through what it imports", () => {
  for (const f of P16) it(f, () => {
    const text = fs.readFileSync(f, "utf8");
    for (const name of ["openOldApp", "useLeave"]) if (called(text, name)) expect(imported(text, name), `${f} calls ${name} without importing it`).toBe(true);
    expect(called(text, "openOldApp"), `${f} calls openOldApp directly: use useLeave`).toBe(false);
  });
  it("the copy of MissingProductsScreen.jsx calls neither", () => {
    const text = fs.readFileSync("src/next/hosts/P16-missing-engine.jsx", "utf8");
    expect(called(text, "openOldApp")).toBe(false);
  });
  it("the check itself sees a bare call", () => {
    expect(called('x(); openOldApp("a")', "openOldApp") && !imported('x(); openOldApp("a")', "openOldApp")).toBe(true);
    expect(imported('import { SCREENS, openOldApp } from "../registry";', "openOldApp")).toBe(true);
  });
});

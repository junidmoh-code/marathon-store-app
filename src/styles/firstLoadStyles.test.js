// The shared style sheets must be in the FIRST load. b2.css once reached it only through a screen that became
// loaded on demand, and many screens lost part of their look on a fresh open (26 Dec 2026).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

describe("first load styles", () => {
  it("App.jsx itself imports b2.css, just before wall.css (the order decides which rule wins)", () => {
    const css = [...readFileSync("src/App.jsx", "utf8").matchAll(/^import "(\.\/styles\/[^"]+\.css)";/gm)].map((m) => m[1]);
    expect(css.indexOf("./styles/tabs/b2.css")).toBeGreaterThan(-1);
    expect(css.indexOf("./styles/tabs/wall.css")).toBe(css.indexOf("./styles/tabs/b2.css") + 1);
  });
});

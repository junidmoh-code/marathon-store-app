import { readFileSync } from "node:fs"; import { expect, it } from "vitest";
// The browser proof is the same-writes run (P15 and P30 tap buttons inside a row). This only keeps the rule from being lost in a join.
it("a button deeper inside a list row can be tapped", () => {
  const css = readFileSync(new URL("./next.css", import.meta.url), "utf8");
  const off = css.indexOf(".nx-item > :not(.nx-item__tap):not(button) { pointer-events: none; }"), on = css.search(/\.nx-item > :not\(\.nx-item__tap\) :is\(button, [^)]*\) \{ pointer-events: auto; \}/);
  expect(off).toBeGreaterThan(-1); expect(on).toBeGreaterThan(off);
});

// ONE BACK ON A SCREEN (Junid, 26 Dec 2026). A screen's own button that does what the header's Back does carries .one-back (or the
// older .b2-dup): not drawn under the header at any width, still there where no header stands above. One line per button.
import { describe, it, expect } from "vitest";
import React from "react";
import { create, act } from "react-test-renderer";
import { readFileSync } from "node:fs";
import PinnedPhoto from "./PinnedPhoto.jsx";

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const css = src("styles/tabs/b2.css"), sky = src("styles/sky.css");

// file → the button as it is written, from its marked box or its own tag up to its words
const DOUBLES = [
  ["components/stockLocator/StockLocator.jsx", /<div className="sl-slot one-back">\s*<button type="button" aria-label="Back"[^\n]*onClick=\{goBack\}/],
];

describe("one Back", () => {
  it("the doubles are not drawn under the header, at any width", () => {
    const rule = css.split("\n").find((l) => l.includes(".sky-shellbar ~ :is(.b2-dup, .one-back)"));
    expect(rule).toMatch(/\{ display: none !important; \}$/);
    expect(css.slice(0, css.indexOf(rule))).not.toContain("@media");
  });
  for (const [file, mark] of DOUBLES) it(`${file}: its own Back is marked, and still in the code for a page without the header`, () => { expect(src(file)).toMatch(mark); });
  it("the stock locator gives its Back to the header while a product is open", () => {
    expect(src("components/stockLocator/StockLocator.jsx")).toMatch(/useInnerBack\(product \? goBack : null/);
  });
});

describe("no flat band: a held row stands on the photo itself", () => {
  it("the header and the held rows have no colour of their own", () => {
    expect(sky).not.toContain("var(--sky-bar-ground)");
    expect(src("components/stockLocator/locatorStyles.js")).not.toContain("sky-panel");
    expect(src("components/sky/Sky.jsx")).toContain('<div className="sky-shellbar__glass" aria-hidden="true"><div className="sky-bg" /></div>');
  });
  it("PinnedPhoto draws the app's own background, and names no picture file", () => {
    let r; act(() => { r = create(<PinnedPhoto />); });
    const t = r.toJSON();
    expect(t.props.className).toBe("sky-pinned"); expect(t.children[0].props.className).toBe("sky-bg");
    expect(src("components/sky/PinnedPhoto.jsx")).not.toMatch(/url\(|\.webp|filter/);
  });
});

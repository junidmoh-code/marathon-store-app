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
  ["screens/AdminView.jsx", /<button className="one-back" onClick=\{onExit\}[^\n]*&larr; Exit/],
  ["screens/AdminView.jsx", /<button className="one-back" onClick=\{onBack\}[\s\S]{0,600}All products/],
  ["screens/AdminView.jsx", /<div className="one-back"[^\n]*\n\s*<button type="button" className="id-btn" onClick=\{onBack\}>[\s\S]{0,300}Products/],
  ["screens/InsightsView.jsx", /<button className="one-back" onClick=\{handleExit\}[^\n]*← Exit/],
  ["screens/CustomersView.jsx", /<button className="one-back" onClick=\{handleExit\}[^\n]*&larr; Exit/],
  ["screens/ReturnsView.jsx", /<button className="one-back" onClick=\{onExit\}[^\n]*&larr; Exit/],
  ["screens/WarehouseView.jsx", /<button className="one-back" onClick=\{onExit\}[^\n]*&larr; Exit/],
  ["screens/SourceView.jsx", /className="srcsky__exit one-back" onClick=\{onExit\}/],
  ["screens/CustomerView.jsx", /onClick=\{onExit\} className="ot-press one-back"/],
  ["screens/AiStudioView.jsx", /<button className="one-back" onClick=\{onExit\}[\s\S]{0,400}Switch View/],
  ["pages/DisplayChecks/index.jsx", /className="one-back" onClick=\{onExit\}[^\n]*‹ Back/],
  ["components/stock/BarcodeCatalog.jsx", /className="bcsp__home one-back" onClick=\{onExit\}/],
  ["components/shopify/ShopifyPublishView.jsx", /<div className="one-back"[^\n]*\n\s*<button onClick=\{backToList\}/],
  ["components/stock/HubSneakerCount.jsx", /one-back" aria-label="Back" onClick=\{onExit\}/],
  ["components/admin/NetworkSettingsCard.jsx", /className="one-back" style=\{btn\} onClick=\{onExit\}>Back/],
  ["components/admin/OnlineOrdersSettingsCard.jsx", /className="one-back" style=\{btn\} onClick=\{onExit\}>Back/],
  ["components/admin/ShippingCard.jsx", /className="one-back" onClick=\{onExit\}/],
  ["push/PushAssignmentsCard.jsx", /className="one-back" onClick=\{onExit\}/],
  ["components/UserManagement.jsx", /className="one-back" onClick=\{onExit\}[^\n]*Back to home/],
  ["components/admin/StyleCodeBypass.jsx", /className="one-back" onClick=\{onCancel\}[\s\S]{0,160}← Back to the style code/],
  ["components/admin/StyleCodeGate.jsx", /className="one-back" onClick=\{\(\) => \{ setStep\("enter"\)[\s\S]{0,200}← Back/],
  ["components/blackFriday/BlackFridayScreen.jsx", /data-testid="scheduling-close" className="one-back" onClick=\{onClose\}/],
  ["App.jsx", /<span className="one-back" onClick=\{onCancel\}[^\n]*Cancel/],
];

describe("one Back", () => {
  it("the doubles are not drawn under the header, at any width", () => {
    const rule = css.split("\n").find((l) => l.includes(".sky-shellbar ~ :is(.b2-dup") && l.includes(".one-back)"));
    expect(rule).toMatch(/\{ display: none !important; \}$/);
    expect(css.slice(0, css.indexOf(rule))).not.toContain("@media");
  });
  for (const [file, mark] of DOUBLES) it(`${file}: its own Back is marked, and still in the code for a page without the header`, () => { expect(src(file)).toMatch(mark); });
  it("the stock locator gives its Back to the header while a product is open", () => {
    expect(src("components/stockLocator/StockLocator.jsx")).toMatch(/useInnerBack\(product \? goBack : null/);
  });
});

describe("the header's Back does the same job: the step inside a screen is given to it", () => {
  for (const [file, step] of [
    ["components/stock/HubCleanup.jsx", /useInnerBack\(fullList \? \(\) => setFullList\(false\)/],
    ["components/blackFriday/BlackFridayScreen.jsx", /useInnerBack\(sched \? \(\) => setSched\(false\)/],
    ["components/admin/StyleCodeGate.jsx", /useInnerBack\(step !== "enter" \? differentCode : bypassOpen \? \(\) => setBypassOpen\(false\)/],
    ["components/shopify/ShopifyPublishView.jsx", /const backToList = leaveScreen;/],
    ["components/UserManagement.jsx", /const goToList = leaveScreen;/],
    ["screens/AdminView.jsx", /onBack=\{leaveScreen\}/],
  ]) it(file, () => { expect(src(file)).toMatch(step); });
});

it("on a wide screen the shade behind a short line is as wide as its words", () => {
  const look = src("styles/tabs/look.css"), wide = look.slice(look.indexOf("a short line's shade is as wide as its words"));
  expect(wide.slice(0, 700)).toMatch(/@media \(min-width: 700px\) \{\s*html\[data-sky="on"\] #root \.sky-small[^{]*\{ width: fit-content; \}/);
});

describe("no flat band: a held row stands on the photo itself", () => {
  it("the header and the held rows have no colour of their own", () => {
    expect(sky).not.toContain("var(--sky-bar-ground)");
    expect(src("components/stockLocator/locatorStyles.js")).not.toContain("sky-panel");
    expect(src("components/sky/Sky.jsx")).toContain('<div className="sky-shellbar__glass" aria-hidden="true"><div className="sky-bg" /></div>');
  });
  for (const f of ["components/shopify/ShopifyPublishView.jsx", "components/bfCandidates/BfCandidatesScreen.jsx", "components/concrete/ConcreteProductsCard.jsx", "components/stock/MissingProductsScreen.jsx"])
    it(`${f}: its held row has the photo behind it`, () => { expect(src(f)).toMatch(/position: "sticky"[^\n]*\n\s*<PinnedPhoto \/>/); });
  it("the wide Admin and Insights titles have no strip behind them", () => {
    expect(sky).toMatch(/\[style\*="radial-gradient\(800px 280px"\] \{ background: none !important; border-bottom-color: transparent !important; \}/);
    for (const f of ["screens/AdminView.jsx", "screens/InsightsView.jsx"]) expect(src(f)).toContain("radial-gradient(800px 280px at");
  });
  it("PinnedPhoto draws the app's own background, and names no picture file", () => {
    let r; act(() => { r = create(<PinnedPhoto />); });
    const t = r.toJSON();
    expect(t.props.className).toBe("sky-pinned"); expect(t.children[0].props.className).toBe("sky-bg");
    expect(src("components/sky/PinnedPhoto.jsx")).not.toMatch(/url\(|\.webp|filter/);
  });
});

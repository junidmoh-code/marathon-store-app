// Pins the ONE place Central's website orders are drawn: SourceView in App.jsx.
//
// 26 Nov 2026 (#1005) switched the shelf-check card off by deleting
// <ShelfChecksPanel loc="central" /> from Source. The website-orders strip was
// drawn INSIDE that panel, so Central staff stopped seeing website orders, and
// every test stayed green because the tests mounted the panel directly. This
// file reads App.jsx itself: take the mount out of Source and it fails.
import { appSource } from "./testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const APP = appSource();
const PANEL = readFileSync(new URL("./components/online/ShelfChecksPanel.jsx", import.meta.url), "utf8");
// Comments are not mounts: a commented-out element must not satisfy the pin.
const code = (src) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const source = (() => {
  const i = APP.indexOf("function SourceView(");
  const j = APP.indexOf("\nfunction ", i + 1);
  return i > -1 ? code(APP.slice(i, j > -1 ? j : undefined)) : null;
})();

describe("Central's website orders inside Source", () => {
  it("SourceView mounts the Central website strip, strip-only, above the tabs", () => {
    expect(source, "SourceView not found in App.jsx").not.toBeNull();
    const mount = source.indexOf('<ShelfChecksPanel loc="central" stripOnly />');
    expect(mount, "Source no longer mounts Central's website strip").toBeGreaterThan(-1);
    // Above every tab: outside (before) the keep-alive panes, so it shows whichever tab is open.
    const panes = source.indexOf("<KeepAlivePanes activeKey={tab}>");
    expect(panes).toBeGreaterThan(-1);
    expect(mount).toBeLessThan(panes);
  });

  it("App.jsx imports the panel it mounts", () => {
    expect(code(APP)).toContain('import ShelfChecksPanel from "./components/online/ShelfChecksPanel.jsx";');
  });

  it("the panel still draws Central's rows through the website strip", () => {
    const p = code(PANEL);
    expect(p).toContain('const webRows = loc === "central" ? data.webRows || [] : [];');
    expect(p).toContain('<WebsiteOrdersStrip store="central" rows={webRows} central onDone={load} />');
  });
});

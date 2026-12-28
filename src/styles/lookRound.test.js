import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { CHIP_ROW_SELECTOR } from "../utils/chipRowFade.js";
const read = (f) => fs.readFileSync(path.resolve(__dirname, f), "utf8");
const look = read("tabs/look.css"), id = read("identity.css");
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const over = (top, a, under) => top.map((v, i) => v * a + under[i] * (1 - a));
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const rgba = (css, name) => { const m = new RegExp(`${name}: rgba\\((\\d+), (\\d+), (\\d+), ([.\\d]+)\\)`).exec(css); return [[+m[1], +m[2], +m[3]], +m[4]]; };

describe("the look, 26 Dec 2026", () => {
  it("every surface has the thin line by day too", () => expect(look).toMatch(/:root \{ --row-line: var\(--id-line\);/));
  it("a day popup is see-through, and its words stay readable over pure white in the picture", () => {
    const [tint, a] = rgba(id, "--id-sheet-tint");
    expect(a).toBeLessThan(0.85);
    const ground = over(tint, a, [255, 255, 255]);
    expect(ratio([255, 255, 255], ground)).toBeGreaterThan(4.5);
    expect(ratio([224, 233, 243], ground)).toBeGreaterThan(4.5);
  });
  it("a popup shows the same picture file as the page at every width", () => {
    const files = (css, re) => [...css.replace(/^\s*html\[data-bg=.*$/gm, "").matchAll(re)].map((m) => m[1]);   // without the first opening's rules, below
    expect(files(id, /--id-sheet-pic: url\("([^"]+)"\)/g)).toEqual([...files(read("sky.css"), /\.sky-bg \{[^}]*?url\("([^"]+)"\)/g), ...files(read("skin-night.css"), /\.sky-bg \{[^}]*?url\("([^"]+)"\)/g)]);
  });
  it("a phone's first opening shows a small soft picture, then the sharp one over it; never in the phone apps", () => {
    const html = read("../../index.html"), day = read("sky.css");
    for (const t of ["day", "night"]) { expect(day).toContain(`url("/assets/bg2-${t}-phone.webp"), url("/assets/bg2-${t}-phone-soft.webp")`); expect(fs.statSync(`public/assets/bg2-${t}-phone-soft.webp`).size).toBeLessThan(30000); }
    expect(html).toContain('z==="phone"&&!/MarathonSkyApp/.test(navigator.userAgent)&&!localStorage.getItem("marathon_bg")');
    expect(html).toContain('i.onload=function(){h.dataset.bg="both"');
  });
  it("every sliding row gets its soft edge", () => { for (const s of [".id-row--scroll", ".sky-brandstrip", ".mx-routes", '[role="tablist"]']) expect(CHIP_ROW_SELECTOR).toContain(s); });
  it("a chosen product row keeps its box; a returned one says so in its label", () => {
    expect(read("../screens/ReturnsView.jsx")).toContain('className={isExpanded ? undefined : "prow"}');
    expect(read("../screens/AdminView.jsx")).toContain('className={liveSelected.has(p.id) ? undefined : "prow"}');
    expect(read("../components/admin/SpecialsTab.jsx")).toContain('className={endSelected.has(e.pid) ? undefined : "prow"}');
  });
});

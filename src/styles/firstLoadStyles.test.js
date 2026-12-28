// THE STYLE SHEETS OF THE FIRST LOAD, all of them and in this order. b2.css once reached it only through a screen that became
// loaded on demand, and many screens lost part of their look on a fresh open (26 Dec 2026). Read as the build reads it:
// the static imports from src/main.jsx down, each file once, in order. Never take a line out or move one to make this pass.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const EXPECTED = ["appShell.css", "styles/fonts.css", "styles/sky.css", "styles/sky-theme.css", "styles/sky-admin.css", "styles/sky-stock.css", "styles/sky-chips.css",
  "styles/identity-legacy.css", "styles/identity.css", "styles/skin-night.css",
  "styles/r3-tabs.css", "styles/r3-photos.css", "styles/r3-sheets.css",   // round three
  "styles/tabs/b2.css", "styles/tabs/wall.css", "styles/tabs/look.css", "styles/tabs/manage.css", "styles/photo-viewer.css", "styles/available-at.css", "styles/tabs/look-single.css"];
// Only these come with a screen, as they always did: each is for that screen alone.
const WITH_A_SCREEN = ["styles/new-arrivals.css", "styles/sky-barcode.css"];

const isFile = (p) => existsSync(p) && statSync(p).isFile();
function firstLoadSheets() {
  const seen = new Set(), css = [];
  const go = (f) => {
    if (seen.has(f)) return; seen.add(f);
    if (f.endsWith(".css")) { css.push(f.replace(/^src\//, "")); return; }
    if (!/\.(jsx?|mjs|cjs)$/.test(f)) return;
    for (const [, m] of readFileSync(f, "utf8").matchAll(/^[ \t]*(?:import|export)\s+(?:[^'"();]*?\sfrom\s+)?["']([^"']+)["']/gm)) {
      if (!m.startsWith(".")) continue;
      const p = normalize(join(dirname(f), m.split("?")[0])), hit = [p, p + ".js", p + ".jsx", p + ".mjs", p + "/index.js", p + "/index.jsx"].find(isFile);
      if (hit) go(hit);
    }
  };
  go("src/main.jsx");
  return css;
}

describe("first load styles", () => {
  it("every shared sheet is in it, in the order that decides which rule wins", () => {
    expect(firstLoadSheets()).toEqual(EXPECTED);
  });
  it("App.jsx names them itself, before its other imports, so no screen that is made lazy can take one away", () => {
    const imports = [...readFileSync("src/App.jsx", "utf8").matchAll(/^import .*?["']([^"']+)["'];/gm)].map((m) => m[1]);
    expect(imports.slice(0, 10).map((m) => m.replace("./", ""))).toEqual(EXPECTED.slice(-10));
  });
  it("a sheet of any other name is for one screen only, and known here", () => {
    const all = readdirSync("src/styles", { recursive: true }).map(String).filter((f) => f.endsWith(".css")).map((f) => "styles/" + f);
    expect(all.filter((f) => !EXPECTED.includes(f)).sort()).toEqual(WITH_A_SCREEN);
  });
});

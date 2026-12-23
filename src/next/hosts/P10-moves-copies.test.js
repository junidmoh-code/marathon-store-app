// P10-moves: every block copied from an old file is still found, letter for letter, in that file
// (docs/newapp/BUILDING.md "Guarded files", Junid 23 Dec 2026). If the old file changes, this fails and the copy
// must be taken again from it, never edited by hand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.resolve(here, rel), "utf8");
const OLD = {
  "ExcessHubToCentral.jsx": ["../../components/stock/ExcessHubToCentral.jsx"],
  "StockHoldRelease.jsx": ["../../components/stock/StockHoldRelease.jsx"],
  // InTransit.jsx was lifted by this package (its engine moved out word for word); the copied handler stays in the drawing.
  "InTransit.jsx": ["../../components/stock/InTransit.jsx"],
  // P02-displaychecks may lift WebsiteOrdersStrip's Row: then the text is in the engine file beside it.
  "WebsiteOrdersStrip.jsx": ["../../pages/DisplayChecks/WebsiteOrdersStrip.jsx", "../../pages/DisplayChecks/WebsiteOrdersStrip.engine.jsx"],
};
const oldText = (from) => OLD[from].filter((p) => fs.existsSync(path.resolve(here, p))).map(read).join("\n/*file*/\n");

/** [{ from, text }] for every "@copy <file>" … "@end" block. */
function copies(src) {
  const out = []; const re = /\/\*@copy ([\w.]+)\*\/\n([\s\S]*?)\/\*@end\*\//g; let m;
  while ((m = re.exec(src))) out.push({ from: m[1], text: m[2] });
  return out;
}

// [file, the old files its blocks come from, the line count of each block as taken on 23 Dec 2026]
describe.each([
  ["P10-moves-excess-central.jsx", [2, 183]],
  ["P10-moves-shipment.jsx", [3, 101]],
  ["P10-moves-drawn.jsx", [7, 1, 18]],
])("%s", (file, sizes) => {
  const blocks = copies(read(`./${file}`));
  it("holds every block, whole (a block cut short would still be found)", () => {
    expect(blocks.map((b) => b.text.split("\n").length - 1)).toEqual(sizes);
    for (const b of blocks) expect(OLD[b.from], b.from).toBeTruthy();
  });
  it("each block is found unchanged in its old file", () => {
    for (const b of blocks) expect(oldText(b.from).includes(b.text), `${b.from}: ${b.text.slice(0, 80)}`).toBe(true);
  });
});

it("a changed letter is caught", () => {
  const [b] = copies(read("./P10-moves-shipment.jsx"));
  expect(b.text).toContain("Hub 1");
  expect(oldText(b.from).includes(b.text.replace("Hub 1", "Hub 7"))).toBe(false);
});

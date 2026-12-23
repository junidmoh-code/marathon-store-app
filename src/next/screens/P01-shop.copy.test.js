// Find by Label with the photo reader switched off: the typed style number follows the reader's own applyTyped
// (TongueLabelReader.jsx), which sits inside its component and is shared by P01, P08 and P13, so nobody lifts it.
// The few lines that decide are copied; this test fails the moment either side changes, so they cannot drift apart.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const COPIES = [
  "const formatted = formatStyleCodeForDisplay(v);",
  "`“${v}” doesn't look like a style number — check the label inside the tongue.`",
  'onCode(formatted, { source: "manual", labelPhoto: null });',
];

describe("Find by Label, a typed style number", () => {
  it("is word for word the reader's applyTyped", () => {
    const old = read("../../components/stock/TongueLabelReader.jsx"), mine = read("./P01-shop.jsx");
    for (const c of COPIES) { expect(old, c).toContain(c); expect(mine, c).toContain(c); }
  });
});

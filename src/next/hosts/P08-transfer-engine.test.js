// P08-transfer: every "@copy" block of the Transfer engine is found, unchanged, in Transfer.jsx (Junid, 23 Dec
// 2026: an exact copy is allowed only with this proof). Transfer.jsx itself must not have changed either.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");
const OLD = read("src/components/stock/Transfer.jsx");
const COPY = read("src/next/hosts/P08-transfer-engine.jsx");
const blocks = [...COPY.matchAll(/\/\*@copy([^*]*)\*\/\n?([\s\S]*?)\n?\/\*@end\*\//g)].map((m) => ({ where: m[1].trim() || "inline", text: m[2] }));

describe("Transfer engine copy", () => {
  it("has the two big blocks and the drawing pieces", () => {
    expect(blocks.filter((b) => b.where.startsWith("Transfer.jsx")).map((b) => b.where)).toEqual(["Transfer.jsx 48-71", "Transfer.jsx 95-564"]);
    expect(blocks.length).toBe(9);
  });
  it("each block is in Transfer.jsx word for word", () => {
    for (const b of blocks) expect(OLD.includes(b.text), `${b.where}: ${b.text.slice(0, 80)}`).toBe(true);
  });
  it("the big blocks are exactly those lines of Transfer.jsx", () => {
    const lines = OLD.split("\n");
    const at = (a, z) => lines.slice(a - 1, z).join("\n");
    expect(blocks.find((b) => b.where === "Transfer.jsx 48-71").text).toBe(at(48, 71));
    expect(blocks.find((b) => b.where === "Transfer.jsx 95-564").text).toBe(at(95, 564));
  });
  it("the engine's own lines outside the copies only import, name and return", () => {
    const outside = COPY.replace(/\/\*@copy[^*]*\*\/[\s\S]*?\/\*@end\*\//g, "");
    expect(outside).not.toMatch(/applyMovement\(|update\(ref|httpsCallable\(|saveDraft\(|clearDraft\(|localStorage/);
  });
});

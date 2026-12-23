// P16-missing: the copy of MissingProductsScreen.jsx's locked logic is word for word (BUILDING.md "Guarded files", way 2).
// Every "// @copy MissingProductsScreen.jsx a-b" … "// @end copy" block in P16-missing-engine.jsx must be lines a-b of
// the old file, character for character; the old file itself must be the one on redesign/newapp (never touched).
// The card's four tap handlers (P16-missing.jsx useCard) must be found unchanged in MissingRow.jsx (read whole:
// src/engine/testSetup.js puts its lifted pieces back).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const OLD = read("src/components/stock/MissingProductsScreen.jsx").split("\n");
const COPY = read("src/next/hosts/P16-missing-engine.jsx").split("\n");

const blocks = [];
for (let i = 0; i < COPY.length; i++) {
  const m = /^\/\/ @copy MissingProductsScreen\.jsx (\d+)-(\d+)$/.exec(COPY[i]);
  if (!m) continue;
  const end = COPY.indexOf("// @end copy", i);
  blocks.push({ at: i + 1, from: Number(m[1]), to: Number(m[2]), text: COPY.slice(i + 1, end) });
  i = end;
}

describe("P16-missing-engine.jsx is MissingProductsScreen.jsx word for word", () => {
  it("has its four copied blocks", () => {
    expect(blocks.map((b) => `${b.from}-${b.to}`)).toEqual(["97-146", "316-335", "174-302", "337-1059"]);
  });
  for (const b of [0, 1, 2, 3]) {
    it(`block ${b + 1} equals the old lines exactly`, () => {
      const k = blocks[b];
      expect(k.text.length).toBe(k.to - k.from + 1);
      expect(k.text.join("\n")).toBe(OLD.slice(k.from - 1, k.to).join("\n"));
    });
  }
  it("takes the solve claim and the live read from the old file itself (way 1), never a copy of them", () => {
    const src = COPY.join("\n");
    expect(src).toContain('import { claimSolve, releaseSolveClaim, readLiveProduct } from "../../components/stock/MissingProductsScreen";');
    expect(src).not.toMatch(/function (claimSolve|releaseSolveClaim|readLiveProduct)\b/);
    expect(OLD.join("\n")).toMatch(/export async function claimSolve\(pid, token\)/);
  });
  it("adds nothing outside the blocks but imports, the hook wrappers and their return lists", () => {
    const inBlock = new Set(blocks.flatMap((b) => b.text.map((_, j) => b.at + j)));
    const outside = COPY.map((l, i) => [i, l]).filter(([i, l]) => !inBlock.has(i) && l.trim() && !l.startsWith("//") && !l.startsWith("import "));
    for (const [, l] of outside) expect(l).toMatch(/^(export \{|export function useMissingProducts(Reads|Body)\(|\s*return \{$|\s+[\w, ]+,?$|\s*\};?$|\}$)/);
  });
});

describe("the card's tap handlers are MissingRow.jsx's own, unchanged", () => {
  const ROW = read("src/components/stock/MissingRow.jsx");
  const CARD = read("src/next/screens/P16-missing.jsx");
  const texts = [
    "() => { if (armed) disarm(); if (!busy) onHide(row); }",
    "{ if (armed) disarm(); if (!busy) onPick?.(row, d.id); }",
    "() => { if (armed) disarm(); if (ready) onSolve?.(row); }",
    "() => { if (!undoBusy) onUndo(row); }",
  ];
  for (const t of texts) {
    it(t, () => {
      expect(ROW).toContain(`onClick={${t.startsWith("{") ? `() => ${t}` : t}}`);
      expect(CARD).toContain(t);
    });
  }
});

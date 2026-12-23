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
  // MissingRow.jsx as it is today, whole (testSetup puts its lifted pieces back).
  const ROW = read("src/components/stock/MissingRow.jsx").split("\n");
  const CARD = read("src/next/screens/P16-missing.jsx").split("\n");
  // The old handler is everything between `onClick={` and its matching `}` on that line.
  const handlerAt = (line) => {
    const s = line.indexOf("onClick={") + "onClick={".length;
    let depth = 1, i = s;
    while (depth && i < line.length) { if (line[i] === "{") depth += 1; else if (line[i] === "}") depth -= 1; i += 1; }
    return line.slice(s, i - 1);
  };
  // The new copy is the text after `name: ` on the line under its comment; pick's copy is `(d) => <old handler>`.
  const copyOf = (name, oldLine) => {
    const at = CARD.findIndex((l) => l.trim() === `// copy of src/components/stock/MissingRow.jsx line ${oldLine}` || l.trim().startsWith(`// copy of src/components/stock/MissingRow.jsx line ${oldLine} `));
    expect(at, `comment naming MissingRow.jsx line ${oldLine}`).toBeGreaterThan(-1);
    const m = new RegExp(`^\\s+${name}: (.*),$`).exec(CARD[at + 1]);
    expect(m, `${name} on the line under its comment`).toBeTruthy();
    return m[1];
  };
  const cases = [["hide", 195, ""], ["pick", 221, "(d) => "], ["solve", 229, ""], ["undo", 245, ""]];
  for (const [name, line, prefix] of cases) {
    it(`${name}: MissingRow.jsx line ${line}, character for character, with its comment above`, () => {
      const old = handlerAt(ROW[line - 1]);
      expect(old.length).toBeGreaterThan(10);
      expect(copyOf(name, line)).toBe(prefix + old);
    });
    it(`${name}: behind the one switch with its own key (pick writes nothing: none), in the handler and on the button`, () => {
      const src = CARD.join("\n");
      if (name === "pick") { expect(src).toContain("pick: (x) => old.pick(x)(),"); expect(src).not.toContain("mayWrite(\"pick\")"); return; }
      const key = name === "undo" ? "undoJob(d.label)" : `"${name}"`;
      expect(src).toContain(`${name}: (${name === "pick" ? "x" : ""}) => { if (!mayWrite(${key})) return; old.${name}(`);
      expect(src).toContain(name === "undo" ? "disabled={d.undoBusy || !mayWrite(undoJob(d.label))}" : `disabled={!mayWrite(${key})}`);
    });
  }
  it("while off, each card offers the current app", () => {
    const src = CARD.join("\n");
    expect(src).toContain('const cardOn = () => ["solve", "hide"].every((k) => mayWrite(k));');
    expect(src).toContain('const openCurrent = () => leave("stock.missing");');
    expect(src.match(/disabled={held}/g).length).toBe(2);
    expect(src.match(/!cardOn\(\)/g).length).toBe(2);   // the list card and Send to Shops
  });
});

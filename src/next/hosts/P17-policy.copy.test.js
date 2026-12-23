// P17-policy: the logic shared with GUARDED files (EnginePolicyCard.jsx, SeatingActions.jsx) is an exact copy,
// word for word (Junid, 23 Dec 2026, 22:53: "GUARDED FILES = YES", second way). So are the two ArmingTab effects the
// lifter leaves behind (they come after the lifted part). This test finds every copy in P17's files and proves the
// old file still holds exactly that text, at exactly those line numbers. If an old file changes, this fails, and the
// copy must be taken again (never edited by hand).
//   /*@copy <file>:<a>-<b> …*/ … /*@end <file>:<a>-<b>*/   whole lines, compared line for line, spaces included.
//   /*@part <file>:<a>-<b>*/ … /*@endpart*/               an expression cut out of those lines (the old code wrote it
//                                                          inside JSX): it must be found in them, word for word;
//                                                          only line breaks and the spaces around them may differ.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../../..");
const MINE = [
  "src/next/hosts/P17-policy-engine.jsx",
  "src/next/hosts/P17-policy-seating.jsx",
  "src/next/screens/P17-policy-parts.jsx",
  "src/next/screens/P17-policy-product.jsx",
  "src/next/screens/P17-policy.jsx",
  "src/next/screens/P17-policy-seats.jsx",
];
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const oldLines = (src, a, b) => read(path.join("src", src)).split("\n").slice(a - 1, b);
const flat = (s) => s.replace(/\s*\n\s*/g, "\n").trim();

function blocks(file) {
  const lines = read(file).split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/^\/\*@copy (\S+):(\d+)-(\d+) /);
    if (!m) continue;
    const end = lines.findIndex((l, j) => j > i && l === `/*@end ${m[1]}:${m[2]}-${m[3]}*/`);
    if (end < 0) throw new Error(`${file}:${i + 1} has no end marker`);
    out.push({ file, at: i + 1, src: m[1], a: +m[2], b: +m[3], text: lines.slice(i + 1, end) });
    i = end;
  }
  return out;
}
function parts(file) {
  const text = read(file), out = [];
  const re = /\/\*@part (\S+):(\d+)-(\d+)\*\/([\s\S]*?)\/\*@endpart\*\//g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ file, at: text.slice(0, m.index).split("\n").length, src: m[1], a: +m[2], b: +m[3], text: m[4] });
  }
  return out;
}

const present = MINE.filter((f) => fs.existsSync(path.join(ROOT, f)));
const all = present.flatMap(blocks), cut = present.flatMap(parts);

describe("P17-policy copies of old logic", () => {
  it("has copies to check", () => { expect(all.length).toBeGreaterThan(0); });
  for (const b of all) {
    it(`${b.file}:${b.at} is ${b.src}:${b.a}-${b.b}, unchanged`, () => {
      expect(b.text).toEqual(oldLines(b.src, b.a, b.b));
    });
  }
  for (const p of cut) {
    it(`${p.file}:${p.at} is an expression of ${p.src}:${p.a}-${p.b}, unchanged`, () => {
      expect(p.text.trim().length).toBeGreaterThan(20);
      expect(flat(oldLines(p.src, p.a, p.b).join("\n")).includes(flat(p.text))).toBe(true);
    });
  }
});

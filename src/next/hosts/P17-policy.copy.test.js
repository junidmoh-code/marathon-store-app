// P17-policy: the logic shared with GUARDED files (EnginePolicyCard.jsx, SeatingActions.jsx) is an exact copy,
// word for word (Junid, 23 Dec 2026, 22:53: "GUARDED FILES = YES", second way). This test finds every copied block
// in P17's own files and proves the old file still holds exactly those lines, at exactly those line numbers.
// If an old file changes, this fails, and the copy must be taken again (never edited by hand).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../../..");
const MINE = [
  "src/next/hosts/P17-policy-engine.jsx",
  "src/next/hosts/P17-policy-seating.jsx",
  "src/next/screens/P17-policy-parts.jsx",
  "src/next/screens/P17-policy.jsx",
];

function blocks(file) {
  const lines = fs.readFileSync(path.join(ROOT, file), "utf8").split("\n");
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

const all = MINE.filter((f) => fs.existsSync(path.join(ROOT, f))).flatMap(blocks);

describe("P17-policy copies of guarded logic", () => {
  it("has copies to check", () => { expect(all.length).toBeGreaterThan(0); });
  for (const b of all) {
    it(`${b.file}:${b.at} is ${b.src}:${b.a}-${b.b}, unchanged`, () => {
      const old = fs.readFileSync(path.join(ROOT, "src", b.src), "utf8").split("\n").slice(b.a - 1, b.b);
      expect(b.text).toEqual(old);
    });
  }
});

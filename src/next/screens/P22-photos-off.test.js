// P22 keys that must stay OFF tonight (lead S145E, 24 Dec): New Arrivals as a whole (arrivals.open and every arrivals.*),
// and every button that starts a paid generation or posts. This fails if any of them is put in a P22 PASSED list:
// src/next/screens/P22-photos-live.js and src/next/screens/P22-photos-arrivals.jsx.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { mayWrite } from "./P22-photos-live.js";

const read = (f) => fs.readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
const FILES = ["src/next/screens/P22-photos-live.js", "src/next/screens/P22-photos-arrivals.jsx"];

const STAY_OFF = [
  "arrivals.open", "arrivals.post", "arrivals.generate",
  "photos.generate", "photos.regenerate", "plates.make", "plates.upload", "plates.test", "housestyle.generate",
];
const mustStayOff = (k) => STAY_OFF.includes(k) || k.startsWith("arrivals.");

/** The keys a file's PASSED object names (quoted or bare), whatever their value. */
function passedKeys(src) {
  const m = /(?:export\s+)?const PASSED\s*=\s*\{([\s\S]*?)\};/.exec(src);
  if (!m) throw new Error("no PASSED object");
  const body = m[1].replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...body.matchAll(/(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$.-]*))\s*:/g)].map((x) => x[1] || x[2] || x[3]);
}

describe("P22 keys that stay off tonight", () => {
  it("the reader sees keys in any spelling (so the guard cannot be missed)", () => {
    expect(passedKeys('const PASSED = {\n  "photos.approve": true, // x\n  \'arrivals.open\': true,\n};')).toEqual(["photos.approve", "arrivals.open"]);
    expect(passedKeys("export const PASSED = {};")).toEqual([]);
  });

  it.each(FILES)("%s: no stay-off key in PASSED", (f) => {
    const bad = passedKeys(read(f)).filter(mustStayOff);
    expect(bad, `${f} turns on ${bad.join(", ")}`).toEqual([]);
  });

  it("every arrivals.* key the New Arrivals screen asks for is covered", () => {
    const asked = [...new Set([...read(FILES[1]).matchAll(/"(arrivals\.[a-z-]+)"/g)].map((x) => x[1]))];
    expect(asked).toEqual(expect.arrayContaining(["arrivals.open", "arrivals.post", "arrivals.generate"]));
    expect(asked.filter((k) => !mustStayOff(k))).toEqual([]);
  });

  it("and the real switch says off for each paid or posting key", () => {
    for (const k of STAY_OFF) expect(mayWrite(k), k).toBe(false);
  });
});

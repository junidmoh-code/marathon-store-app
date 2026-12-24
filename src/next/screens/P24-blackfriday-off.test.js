// ALL OF P24 STAYS OFF (lead S145E, 24 Dec 2026): bf.open, bfc.open and every other P24 key stay out of every P24
// PASSED table tonight. This test fails the moment any key is put in one: in P24-blackfriday-parts.jsx (the screens'
// table), in P24-blackfriday-approveall.jsx (its own table) or in any other P24 file that gets one.
// Two ways: the source of every P24 file (each PASSED table is an empty {} and nothing writes into it), and the
// switches themselves outside the made-up build (every key P24 asks about says no).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KEEP_OFF, mayWrite, tested } from "./P24-blackfriday-parts.jsx";
import { whyOff } from "./P24-blackfriday-approveall.jsx";

const here = dirname(fileURLToPath(import.meta.url));
const files = [
  ...readdirSync(here).filter((f) => /^P24-.*\.jsx?$/.test(f) && !/\.test\./.test(f)).map((f) => join(here, f)),
  ...readdirSync(join(here, "../hosts")).filter((f) => /^P24-.*\.jsx?$/.test(f) && !/\.test\./.test(f)).map((f) => join(here, "../hosts", f)),
];
const src = Object.fromEntries(files.map((f) => [f.slice(f.indexOf("src/next/")), readFileSync(f, "utf8")]));

// Every key any P24 file asks about: tested("…"), mayWrite("…"), guard("…", …), <Act act="…">, data-act="…", JOB = "…".
const KEYS = new Set(["bf.open", "bfc.open", "bf.select", "approve-all", ...KEEP_OFF]);
for (const s of Object.values(src)) {
  for (const m of s.matchAll(/(?:tested|mayWrite|guard)\(\s*"([^"]+)"/g)) KEYS.add(m[1]);
  for (const m of s.matchAll(/\b(?:act|data-act)="([^"]+)"/g)) KEYS.add(m[1]);
  for (const m of s.matchAll(/\bJOB\s*=\s*"([^"]+)"/g)) KEYS.add(m[1]);
}

describe("P24: nothing is switched on tonight", () => {
  it("finds the P24 files and their PASSED tables (parts and approveall at least)", () => {
    const withTable = Object.keys(src).filter((f) => /\bPASSED\s*=/.test(src[f]));
    expect(withTable).toEqual(expect.arrayContaining(["src/next/screens/P24-blackfriday-parts.jsx", "src/next/screens/P24-blackfriday-approveall.jsx"]));
    expect(KEYS.size).toBeGreaterThan(10);
  });

  it("every PASSED table in a P24 file is an empty {}, and nothing writes a key into one", () => {
    for (const [f, s] of Object.entries(src)) {
      for (const m of s.matchAll(/\bPASSED\s*=\s*([^;]*);/g)) expect(m[1].trim(), `${f}: PASSED = ${m[1]}`).toMatch(/^(Object\.freeze\()?\{\s*\}\)?$/);
      expect(s, `${f}: something writes into PASSED`).not.toMatch(/\bPASSED\s*\[|\bPASSED\.[\w$]+\s*=|Object\.assign\(\s*PASSED/);
      expect(s, `${f}: a key added to a table by name`).not.toMatch(/\bPASSED\s*=\s*\{[^}]*["'](?:bf\.open|bfc\.open)["']/);
    }
  });

  it("outside the made-up build, every key P24 asks about is off: bf.open, bfc.open, Approve all 30+ and the rest", () => {
    for (const k of KEYS) {
      expect(mayWrite(k), `mayWrite("${k}")`).toBe(false);
      expect(tested(k), `tested("${k}")`).toBe(false);
    }
    expect(whyOff(() => {})).toContain("Not tested yet");   // approveall's own table: off even with the lift handed in
  });
});

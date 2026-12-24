// P19/P20 (S145-REDESIGN): the writes that must stay OFF tonight. Every PASSED table in P19's and P20's files
// (screens, hosts, packages: P19-catalogue*, P20-add*) is read from the source as it is, and none may hold one of
// these keys. It also fails if a file calls writeSwitch with anything but its own PASSED, or if a PASSED is not a
// plain literal this test can read, so a key cannot get past it unseen. Reads files only: no app code runs.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const OFF_TONIGHT = ["productOutbox", "add.save", "saving.trynow", "add.exempt", "add.readlabel",
  "distribute.create", "distribute.resume", "distribute.retry", "names-run", "box.generate"];

const NEXT = new URL("../", import.meta.url);
const files = ["screens", "hosts", "packages"].flatMap((dir) => readdirSync(new URL(`${dir}/`, NEXT))
  .filter((f) => /^P(19|20)-/.test(f) && /\.jsx?$/.test(f) && !/\.test\./.test(f))
  .map((f) => ({ name: `${dir}/${f}`, src: readFileSync(new URL(`${dir}/${f}`, NEXT), "utf8") })));

// "const PASSED = { … };" (or export const): the literal, read as data. Keys may be quoted or bare; values true/false.
function tables(src) {
  const out = [];
  for (const m of src.matchAll(/(?:export\s+)?const\s+PASSED\s*=\s*(\{[^;]*?\})\s*;/g)) {
    const body = m[1].replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const keys = {};
    for (const e of body.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean)) {
      const k = e.match(/^(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$]*))\s*:\s*(true|false)$/);
      if (!k) throw new Error(`a PASSED entry this test cannot read: ${e}`);
      keys[k[1] || k[2] || k[3]] = k[4] === "true";
    }
    out.push(keys);
  }
  return out;
}

describe("the writes that stay off tonight", () => {
  it("reads every P19/P20 file with a write switch (the six known ones at least)", () => {
    const withSwitch = files.filter((f) => /writeSwitch\(/.test(f.src)).map((f) => f.name).sort();
    expect(withSwitch).toEqual(expect.arrayContaining([
      "hosts/P19-catalogue.jsx", "screens/P19-catalogue-box.jsx", "screens/P19-catalogue.jsx",
      "screens/P20-add-distribute.jsx", "screens/P20-add-parts.jsx", "screens/P20-add-saving.jsx",
    ]));
  });
  it("every write switch is given its own file's PASSED, a literal this test reads", () => {
    for (const f of files) {
      const calls = [...f.src.matchAll(/writeSwitch\(([^)]*)\)/g)].map((m) => m[1].trim()).filter((a) => !/^passed\b/.test(a));
      if (!calls.length) continue;
      expect(calls.every((a) => a === "PASSED"), `${f.name}: writeSwitch(${calls.join(", ")})`).toBe(true);
      expect(tables(f.src).length, `${f.name}: its PASSED`).toBe(1);
    }
  });
  it("no P19/P20 PASSED holds a key that must stay off tonight", () => {
    const found = [];
    for (const f of files) for (const t of tables(f.src)) for (const k of OFF_TONIGHT) if (Object.hasOwn(t, k)) found.push(`${f.name}: ${k}`);
    expect(found).toEqual([]);
  });
  it("the base shell's PASSED (src/next/App.jsx, its PhotoQueuePill switch) does not hold productOutbox", () => {
    const src = readFileSync(new URL("App.jsx", NEXT), "utf8");   // read only
    const calls = [...src.matchAll(/writeSwitch\(([^)]*)\)/g)].map((m) => m[1].trim());
    expect(calls.length).toBeGreaterThan(0); expect(calls.every((a) => a === "PASSED")).toBe(true);
    const t = tables(src); expect(t).toHaveLength(1);
    expect(Object.hasOwn(t[0], "productOutbox")).toBe(false);
  });
  it("the reader itself catches a key (quoted or bare, true or false)", () => {
    const [t] = tables(`const PASSED = { "add.save": true, productOutbox: false, // note\n };`);
    expect(Object.keys(t)).toEqual(["add.save", "productOutbox"]);
    expect(() => tables(`const PASSED = { ...ON };`)).toThrow();
  });
});

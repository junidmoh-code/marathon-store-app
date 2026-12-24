// P22-photos-live.js is the one write switch (src/next/writes.js) for P22: a saving button is off, saying "Not tested yet",
// until its own job has passed. Without a mock this is the preview: only the keys in PASSED are on.
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { JOBS, NOT_TESTED, anyOff, gate, mayWrite } from "./P22-photos-live.js";
import { passedKeys } from "./P22-photos-passed.testkit.js";

const read = (f) => fs.readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
// What is on is read from PASSED in the source: these tests hold with PASSED {} and with keys switched on.
const ON = passedKeys(read("src/next/screens/P22-photos-live.js"));

describe("P22 saving buttons (the real switch, no mock)", () => {
  it("exactly the keys in PASSED are on; every other P22 write job is off", () => {
    expect(JOBS.length).toBeGreaterThan(30);
    expect(new Set(JOBS).size).toBe(JOBS.length);
    expect(ON.filter((k) => !JOBS.includes(k))).toEqual([]);   // PASSED names only real jobs
    expect(JOBS.filter((j) => mayWrite(j))).toEqual(JOBS.filter((j) => ON.includes(j)));
    expect(anyOff(...JOBS)).toBe(ON.length < JOBS.length);
    expect(NOT_TESTED).toBe("Not tested yet");
  });
  it("a key not in PASSED: its handler (got past a disabled button by Enter or a double tap) writes nothing; one in PASSED runs", () => {
    for (const j of JOBS) {
      const write = vi.fn();
      gate(j, write)("row");
      if (ON.includes(j)) expect(write, j).toHaveBeenCalledWith("row"); else expect(write, j).not.toHaveBeenCalled();
    }
  });
  it("PASSED holds only true values and the old build-version switch is gone", () => {
    const src = read("src/next/screens/P22-photos-live.js");
    const body = /const PASSED = \{([\s\S]*?)\};/.exec(src)[1].replace(/\/\/.*$/gm, "");
    expect([...body.matchAll(/:\s*([^,\s]+)/g)].map((m) => m[1]).filter((v) => v !== "true")).toEqual([]);
    expect(src).toContain('from "../writes"');
    expect(src).not.toMatch(/__BUILD_VERSION__|\bTESTED =/);
  });
  it("every key a P22 screen asks for is a listed job", () => {
    const screens = ["P22-photos.jsx", "P22-photos-replace.jsx", "P22-photos-concrete.jsx", "P22-photos-stylekit.jsx", "P22-photos-styles.jsx"];
    const asked = new Set(screens.flatMap((f) => [...read(`src/next/screens/${f}`).matchAll(/(?:mayWrite|gate|no|OFF|anyOff)\("([a-z.-]+)"/g)].map((m) => m[1])));
    expect(asked.size).toBeGreaterThan(20);
    expect([...asked].filter((k) => !JOBS.includes(k))).toEqual([]);
  });
});

describe("with the switch on (as in the made-up-data build)", () => {
  it("the handler runs", async () => {
    vi.resetModules();
    vi.doMock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
    const m = await import("./P22-photos-live.js");
    const write = vi.fn();
    m.gate("photos.approve", write)("row");
    expect(write).toHaveBeenCalledWith("row");
    expect(m.JOBS.every((j) => m.mayWrite(j))).toBe(true);
    vi.doUnmock("../writes");
  });
});

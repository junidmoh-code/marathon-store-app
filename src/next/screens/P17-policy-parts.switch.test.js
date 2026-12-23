// P17-policy: the seat, target and product writes sit behind THE ONE WRITE SWITCH (src/next/writes.js), one key per
// job, like Engine Policy's (hosts/P17-policy-engine.switch.test.js). Read as text, so no Firebase is needed:
// PASSED is still empty (no job has a passed same-writes test and review yet), every key is off without the made-up
// build, each button asks its own key, and each handler checks its key before it can write.
// Seating and Arming (P17-policy-seats.jsx) writes nothing itself: its rows open the same SeatSheet from the parts file.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { writeSwitch } from "../writes";

const ROOT = path.resolve(__dirname, "../../..");
const read = (f) => fs.readFileSync(path.join(ROOT, "src/next/screens", f), "utf8");
const parts = read("P17-policy-parts.jsx"), product = read("P17-policy-product.jsx"), seats = read("P17-policy-seats.jsx");

const KEYS = ["seat-move", "seat-switch-off", "seat-reseat", "target-save", "target-clear", "product-deactivate", "product-reactivate", "product-zero"];

describe("P17-policy seat, target and product write switch", () => {
  it("no job has passed yet, and there is no other switch", () => {
    for (const f of [parts, product]) {
      expect(f).toMatch(/\nconst PASSED = \{\};\n/);
      expect(f).toMatch(/\nconst mayWrite = writeSwitch\(PASSED\);\n/);
    }
    for (const f of [parts, product, seats]) expect(f).not.toMatch(/writesOn|__qa|\bTESTED\b|WRITES_ON|LIVE_OK/);
  });

  it("every key is off without the made-up build", () => {
    const may = writeSwitch({}, false);
    for (const k of KEYS) expect(may(k)).toBe(false);
  });

  it("the three seat writes go through run(), and run() checks the key first", () => {
    expect(parts).toContain('const SEAT_JOB = { move: "seat-move", off: "seat-switch-off", reseat: "seat-reseat" };');
    expect(parts).toContain("const run = (job, ...rest) => { if (!mayWrite(SEAT_JOB[job])) return undefined; return A.run(job, ...rest); };");
    // the copied handlers call run(…), and the store writes appear only inside them
    expect(parts).toContain('onClick={() => run("move",\n                () => moveAndSwitchOff(');
    expect(parts).toContain('onClick={() => run("off", () => switchOff(');
    expect(parts).toContain('onClick={() => run("reseat", () => reseat(');
    for (const w of ["moveAndSwitchOff(", "switchOff({", "reseat({"]) expect(parts.split(w).length - 1).toBe(1);
    // and the run they call is the guarded one, not the hook's own
    expect(parts).not.toMatch(/const \{[^}]*\brun\b[^}]*\} = A;/);
  });

  it("each seat button asks its own key", () => {
    expect(parts).toMatch(/data-act="move"[^\n]*!mayWrite\("seat-move"\)/);
    expect(parts).toMatch(/data-act="switch-off-confirm"[^\n]*!mayWrite\("seat-switch-off"\)/);
    expect(parts).toMatch(/data-act="reseat"[^\n]*!mayWrite\("seat-reseat"\)/);
  });

  it("target save and clear are off and guarded", () => {
    for (const [act, key, fn] of [["targets-save", "target-save", "save"], ["targets-clear", "target-clear", "clear"]]) {
      expect(parts).toMatch(new RegExp(`data-act="${act}"[^\\n]*!mayWrite\\("${key}"\\)`));
      expect(parts).toContain(`onClick={(...a) => { if (!mayWrite("${key}")) return; E.${fn}(...a); }}`);
    }
    expect(parts).not.toMatch(/onClick=\{E\.(save|clear)\}/);
  });

  it("deactivate, reactivate and zero are off and guarded", () => {
    expect(product).toContain('const toggleJob = deactivated ? "product-reactivate" : "product-deactivate";');
    expect(product).toContain("disabled={busy || !mayWrite(toggleJob)} onClick={(...a) => { if (!mayWrite(toggleJob)) return; E.doToggle(...a); }}");
    expect(product).toContain('disabled={busy || !mayWrite("product-zero")} onClick={() => E.setConfirmZero(true)}');
    expect(product).toContain('onClick: (...a) => { if (!mayWrite("product-zero")) return; E.doZero(...a); }');
    expect(product).not.toMatch(/onClick=\{E\.do(Toggle|Zero)\}|onClick: E\.doZero/);
  });

  it("Product Stock reads no seating itself, and the actions need the Order screen as today", () => {
    expect(product).not.toMatch(/useSeatingTabEngine|readSeatingContext/);
    expect(product).toContain('useCanRetireProducts() && !!app?.access?.canOpen("shop.browse")');
  });
});

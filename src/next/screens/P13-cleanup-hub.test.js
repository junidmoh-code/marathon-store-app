// P13-cleanup Hub Clean-up (stock.cleanup): every write sits behind THE ONE WRITE SWITCH, nothing else switches it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { writeSwitch } from "../writes";

const src = readFileSync(new URL("./P13-cleanup-hub.jsx", import.meta.url), "utf8");
const JOBS = ["register", "count", "countSession", "link", "deactivate"];

describe("Hub Clean-up writes", () => {
  it("uses the one switch, with nothing passed yet", () => {
    // ONE PASSED for all of P13: Hub Clean-up takes it from P13-cleanup-shared.jsx, and has none of its own.
    expect(src).toContain("import { PASSED, mayWrite } from \"./P13-cleanup-shared\";");
    expect(src).not.toMatch(/writeSwitch\(/);
    expect(src).not.toMatch(/const PASSED = /);
    const shared = readFileSync(new URL("./P13-cleanup-shared.jsx", import.meta.url), "utf8");
    expect(shared.split("export const PASSED = {};").length - 1).toBe(1);
    expect(shared).toContain("export const mayWrite = writeSwitch(PASSED);");
    expect(src).not.toMatch(/__qa|TESTED|LIVE_OK|WRITES_ON|WRITES_READY|qaWrites/);
  });
  it("is off outside the made-up build, on inside it", () => {
    for (const j of JOBS) {
      expect(writeSwitch({}, false)(j)).toBe(false);
      expect(writeSwitch({}, true)(j)).toBe(true);
    }
  });
  it("every call that writes is inside a handler that first asks the switch", () => {
    const calls = ["E.doRegister(", "E.doExtra(", "C.record_(", "E.doDeactivate(", "E.doReactivate(", "E.doLinkPick(", "E.doLinkNote(",
      "E.handleCode(", "E.handleStyleNumber(", "E.handleAliasTokens(", "C.pick("];
    const lines = src.split("\n");
    for (const c of calls) {
      const at = lines.map((l, i) => (l.includes(c) && !l.trim().startsWith("//") && !l.includes("import ") ? i : -1)).filter((i) => i >= 0);
      expect(at.length, c).toBeGreaterThan(0);
      for (const i of at) {
        const before = lines.slice(Math.max(0, i - 8), i + 1).join("\n");
        expect(before, `${c} at line ${i + 1}`).toMatch(/if \((?:[^)]*&& )?!mayWrite\("(register|count|link|deactivate)"\)\) return;/);
      }
    }
  });
  it("the old-JSX glue is not copied: those buttons open the current app", () => {
    for (const w of ["addLabelAlias(", "recordLabelCodes(", "recordUnresolvedScan(", "answerStyleCodeSibling("]) expect(src, w).not.toContain(w);
    expect(src).toContain("const useToCurrent = () => { const { held, leave } = useLeave(); return { held, toCurrent: () => leave(\"stock.cleanup\") }; };");
    for (const s of ["const yes = toCurrent, no = toCurrent;", "const onPick = toCurrent, onNone = toCurrent, onMerge = toCurrent", "const different = toCurrent, same = toCurrent;", "const go = toCurrent;"]) expect(src, s).toContain(s);
  });
  it("entering Count (which opens a count session today) asks the switch", () => {
    expect(src).toMatch(/const tabAllowed = \(t\) => t !== "count" \|\| mayWrite\("countSession"\);/);
    expect(src).toMatch(/onChange=\{\(t\) => \{ if \(!tabAllowed\(t\)\) return; E\.setTab\(t\); \}\}/);
  });
  it("the scanner listener and the paid label reader are behind the switch", () => {
    // The screen opens: no "Not Tested Yet" page in place of it, one plain note where the scanning is shown.
    expect(src).not.toContain("title=\"Not Tested Yet\"");
    expect(src.split("Scanner: not tested yet").length - 1).toBe(1);
    expect(src).toContain("{!mayWrite(\"scanner\") && <span");
    const host = readFileSync(new URL("../hosts/P13-cleanup.jsx", import.meta.url), "utf8");
    // the engine installs the scanner listener: while "scanner" is off it is given one that hears nothing
    expect(host).toContain("const NO_SCANNER = Object.freeze({ installBarcodeListener: () => () => {}, subscribeBarcode: () => () => {} });");
    expect(host).toContain("export const scannerFor = () => (mayWrite(\"scanner\") && mayWrite(\"link\") ? undefined : NO_SCANNER);");
    expect(host).toMatch(/useHubCleanupEngine\(\{[\s\S]*?\}, scannerFor\(\)\);/);
    expect(host).toContain("export const CleanupHost = cleanup.Host;");
    const readers = src.split("<TongueLabelReader").slice(1);
    expect(readers.length).toBe(3);
    for (const r of readers) expect(r.slice(0, 300)).toContain("!mayWrite(\"labelRead\")");
  });
  it("keeps the selectors the same-writes jobs press", () => {
    for (const s of ['data-act="hub"', 'act="register-row"', 'data-act="no-code"', 'data-act="register"', 'data-act="deactivate"', 'className="nx-sz"', 'data-testid="dispstore"']) expect(src, s).toContain(s);
  });
});

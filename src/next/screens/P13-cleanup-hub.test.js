// P13-cleanup Hub Clean-up (stock.cleanup): every write sits behind THE ONE WRITE SWITCH, nothing else switches it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { writeSwitch } from "../writes";

const src = readFileSync(new URL("./P13-cleanup-hub.jsx", import.meta.url), "utf8");
const JOBS = ["register", "count", "countSession", "link", "deactivate"];

describe("Hub Clean-up writes", () => {
  it("uses the one switch, with nothing passed yet", () => {
    expect(src).toMatch(/import \{ writeSwitch \} from "\.\.\/writes";/);
    expect(src).toMatch(/export const PASSED = \{\};/);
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
      "E.handleCode(", "E.handleStyleNumber(", "E.handleAliasTokens(", "C.pick(", "addLabelAlias(", "recordLabelCodes(", "recordUnresolvedScan(", "answerStyleCodeSibling("];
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
  it("entering Count (which opens a count session today) asks the switch", () => {
    expect(src).toMatch(/const tabAllowed = \(t\) => t !== "count" \|\| mayWrite\("countSession"\);/);
    expect(src).toMatch(/onChange=\{\(t\) => \{ if \(!tabAllowed\(t\)\) return; E\.setTab\(t\); \}\}/);
  });
  it("keeps the selectors the same-writes jobs press", () => {
    for (const s of ['data-act="hub"', 'act="register-row"', 'data-act="no-code"', 'data-act="register"', 'data-act="deactivate"', 'className="nx-sz"', 'data-testid="dispstore"']) expect(src, s).toContain(s);
  });
});

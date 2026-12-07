// ─── THE EFT VERDICT EMAIL WATCHDOG (Junid, 7 Dec 2026) ─────────────────────
import { describe, it, expect } from "vitest";
import { findProblems, withAlert } from "./verdictMailCore.mjs";

const now = 1_800_000_000_000;
const rec = (over) => ({ outcome: "recorded", status: "unmatched", at: now - 45 * 60e3, ...over });

describe("the watchdog", () => {
  it("quiet when every recent payment was mailed and the poller ticks", () => {
    expect(findProblems({ entries: [["a", rec()]], marks: { a: { at: now } }, heartbeatAt: now - 60e3, now })).toEqual([]);
  });
  it("alerts on a payment with no email after 30 minutes; never on one still within the grace or a hand entry", () => {
    const p = findProblems({ entries: [["a", rec()], ["b", rec({ at: now - 5 * 60e3 })], ["c", rec({ reader: "manual" })]], marks: {}, heartbeatAt: now - 60e3, now });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/^1 EFT payment\(s\) processed in the last 6 h with NO verdict email/);
    expect(p[0]).toContain("a APPROVED");
  });
  it("alerts when the poller has not ticked for 30 minutes (or its heartbeat cannot be read)", () => {
    expect(findProblems({ entries: [], marks: {}, heartbeatAt: now - 31 * 60e3, now })[0]).toMatch(/has not completed a tick/);
    expect(findProblems({ entries: [], marks: {}, heartbeatAt: NaN, now })[0]).toMatch(/has not completed a tick since \?/);
  });
  it("the alert line sits at the top of the status file, replaces an older one, and comes off when it is over", () => {
    const st = "STATE: working\nline 2";
    const a = withAlert(st, "x");
    expect(a.split("\n")[0]).toBe("ALERT (EFT verdict emails): x");
    expect(withAlert(a, "y").split("\n").filter((l) => l.startsWith("ALERT")).length).toBe(1);
    expect(withAlert(a, null)).toBe(st);
  });
});

// ─── THE EFT VERDICT EMAIL WATCHDOG (Junid, 7 Dec 2026) ─────────────────────
import { describe, it, expect } from "vitest";
import { findProblems, withAlert } from "./verdictMailCore.mjs";

const now = 1_800_000_000_000;
const item = (key, minsAgo, over = {}) => ({ poolKey: key, at: now - minsAgo * 60e3, record: { outcome: "recorded", status: "unmatched", ...over } });

describe("the watchdog", () => {
  it("quiet when the outbox is empty or only fresh, and the poller ticks", () => {
    expect(findProblems({ outbox: [], heartbeatAt: now - 60e3, now })).toEqual([]);
    expect(findProblems({ outbox: [item("a", 5)], heartbeatAt: now - 60e3, now })).toEqual([]);
  });
  it("alerts on a verdict still unsent after 30 minutes", () => {
    const p = findProblems({ outbox: [item("abcdefghijkl", 45), item("b", 2)], heartbeatAt: now - 60e3, now });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/^1 EFT payment\(s\) processed with NO verdict email to Junid after 30 min/);
    expect(p[0]).toContain("abcdefghij APPROVED");
  });
  it("alerts when the poller has not ticked for 30 minutes (or its heartbeat cannot be read)", () => {
    expect(findProblems({ outbox: [], heartbeatAt: now - 31 * 60e3, now })[0]).toMatch(/has not completed a tick/);
    expect(findProblems({ outbox: [], heartbeatAt: NaN, now })[0]).toMatch(/has not completed a tick since \?/);
  });
  it("the alert line sits at the top of the status file, replaces an older one, comes off when over, and never trims the file", () => {
    const st = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const a = withAlert(st, "x");
    expect(a.split("\n")[0]).toBe("ALERT (EFT verdict emails): x");
    expect(a.split("\n")).toHaveLength(31);
    expect(withAlert(a, "y").split("\n").filter((l) => l.startsWith("ALERT")).length).toBe(1);
    expect(withAlert(a, null)).toBe(st);
  });
});

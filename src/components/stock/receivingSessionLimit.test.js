import { describe, it, expect } from "vitest";
import { sessionClock, fmtDuration, closingTimeFor } from "./receivingSessionLimit";

const H = 3600e3;
const SA = (iso) => Date.parse(iso) - 2 * H;
describe("receiving session clock", () => {
  it("closed or missing session shows nothing", () => {
    expect(sessionClock(null, 0)).toBeNull();
    expect(sessionClock({ active: false, openedAt: "2026-12-19T07:00:00Z" }, 0)).toBeNull();
  });
  it("2 h after the last activity, and never past 19:00 SA", () => {
    const opened = new Date(SA("2026-12-19T09:00:00Z")).toISOString();
    const c = sessionClock({ active: true, openedAt: opened }, SA("2026-12-19T09:30:00Z"));
    expect(c.closesAtMs).toBe(SA("2026-12-19T11:00:00Z"));
    expect(c.openForMs).toBe(0.5 * H);
    expect(c.overdue).toBe(false);
    const late = sessionClock({ active: true, openedAt: new Date(SA("2026-12-19T18:00:00Z")).toISOString() }, SA("2026-12-19T18:10:00Z"));
    expect(late.closesAtMs).toBe(SA("2026-12-19T19:00:00Z"));
  });
  it("the scan's stamp wins; the forgotten 17 Dec session reads as overdue", () => {
    const s = { active: true, openedAt: "2026-12-17T13:17:18.822Z", autoCloseAt: "2026-12-17T15:17:18.822Z" };
    const c = sessionClock(s, Date.parse("2026-12-19T07:00:00Z"));
    expect(c.overdue).toBe(true);
    expect(fmtDuration(c.openForMs)).toBe("41 h 42 min");
  });
  it("durations", () => { expect(fmtDuration(5 * 60e3)).toBe("5 min"); expect(fmtDuration(95 * 60e3)).toBe("1 h 35 min"); });
  it("closing time after 19:00 is the time itself", () => { const t = SA("2026-12-19T20:00:00Z"); expect(closingTimeFor(t)).toBe(t); });
});

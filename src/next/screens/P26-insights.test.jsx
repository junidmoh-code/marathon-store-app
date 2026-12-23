// P26-insights drawing, on made-up values only. analyzeReorderNeeds (PAID) is never reached: runAnalysis is a
// mock here, and the test proves that only the owner gets a button that calls it.
import { describe, expect, it, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("./shared", () => ({ useGrow: (n) => [n, null], ProductPic: () => null }));
vi.mock("../parts", () => ({ DateField: ({ label, value, onChange }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />, PickerRow: () => null }));

const D = await import("./P26-insights-draw.jsx");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const draw = (el) => { let r; act(() => { r = TestRenderer.create(el); }); return r; };
const acts = (r, name) => r.root.findAll((n) => n.type === "button" && n.props["data-act"] === name);
const text = (r) => JSON.stringify(r.toJSON());
const ui = { pic: () => null, blank: () => null, actionLabel: (a) => a };

const reorder = (over = {}) => ({
  allLoaded: true, hasPlan: false, running: false, errored: false, triggering: false, triggerError: null, isSuperAdmin: true, canRun: true,
  status: null, latest: null, groupedRecs: {}, ACTION_ORDER: ["reorder", "review", "slow_mover", "skip"],
  ACTION_STYLE: { reorder: { label: "Reorder" }, review: { label: "Review" }, slow_mover: { label: "Slow mover" }, skip: { label: "Skip" } },
  fmtDate: () => "1 Jan 2026 · 10:00", fmtDuration: () => "4m 2s", setTriggerError: vi.fn(), runAnalysis: vi.fn(), ...over,
});

describe("AI Reorder report (A121, A029)", () => {
  it("the owner can start a first analysis; the call is the lifted runAnalysis, not forced", () => {
    const R = reorder(); const r = draw(<D.ReorderView R={R} ui={ui} />);
    expect(acts(r, "run")).toHaveLength(1);
    act(() => { acts(r, "run")[0].props.onClick(); });
    expect(R.runAnalysis).toHaveBeenCalledTimes(1); expect(R.runAnalysis).toHaveBeenCalledWith(false);
  });
  it("someone else with Insights sees the report but no button that runs it", () => {
    const R = reorder({ isSuperAdmin: false, canRun: false }); const r = draw(<D.ReorderView R={R} ui={ui} />);
    expect(acts(r, "run")).toHaveLength(0); expect(acts(r, "retry")).toHaveLength(0);
    expect(text(r)).toContain("Only the owner can start a fresh analysis.");
  });
  it("while it runs, or just after a tap, the button is off (canRun from the old code)", () => {
    const r = draw(<D.ReorderView R={reorder({ canRun: false, triggering: true })} ui={ui} />);
    expect(acts(r, "run")[0].props.disabled).toBe(true); expect(text(r)).toContain("Starting…");
  });
  it("a failed run: Retry is forced, and only for the owner", () => {
    const R = reorder({ errored: true, status: { state: "error", errorMessage: "made-up failure" } }); const r = draw(<D.ReorderView R={R} ui={ui} />);
    expect(text(r)).toContain("Last Analysis Failed"); expect(text(r)).toContain("made-up failure");
    act(() => { acts(r, "retry")[0].props.onClick(); }); expect(R.runAnalysis).toHaveBeenCalledWith(true);
    expect(acts(draw(<D.ReorderView R={reorder({ errored: true, isSuperAdmin: false, status: {} })} ui={ui} />), "retry")).toHaveLength(0);
  });
  it("a plan: summary, run details, the groups in the old order; Run Again only when not running", () => {
    const latest = { generatedAt: 1, durationMs: 1000, plan: { summary: "Made-up summary.", topSellers: [{ productName: "Shoe A", totalSales: 9 }], sleepers: [{ productName: "Shoe B", lastSaleDate: "2026-01-01", totalSales: 1 }] }, meta: { cycleDays: 30, estimatedCostUSD: 0.5 } };
    const groupedRecs = { reorder: [{ productId: "p1", productName: "Shoe A", priority: "high", totalSuggested: 4, suggestedQuantity: { 8: 2, 9: 2, 10: 0 }, reasoning: "Sells well." }], skip: [{ productId: "p2", productName: "Shoe C" }] };
    const r = draw(<D.ReorderView R={reorder({ hasPlan: true, latest, groupedRecs })} ui={ui} />);
    const t = text(r);
    for (const w of ["Made-up summary.", "Run Details", "30 days", "$0.5000", "Reorder", "×4", "Sells well.", "Skip", "Top Sellers", "Sleepers"]) expect(t).toContain(w);
    expect(t.indexOf("Reorder")).toBeLessThan(t.indexOf("Skip"));
    expect(acts(r, "run")).toHaveLength(1);
    expect(acts(draw(<D.ReorderView R={reorder({ hasPlan: true, running: true, latest, groupedRecs })} ui={ui} />), "run")).toHaveLength(0);
  });
  it("a start that was refused shows its message, and the cross clears it", () => {
    const R = reorder({ triggerError: "Rate limited." }); const r = draw(<D.ReorderView R={R} ui={ui} />);
    expect(text(r)).toContain("Rate limited."); act(() => { acts(r, "dismiss-error")[0].props.onClick(); }); expect(R.setTriggerError).toHaveBeenCalledWith(null);
  });
});

describe("Order Audit (A124)", () => {
  const audit = { today: "2026-01-01", totalAll: 5, totalToday: 3, ready: 1, collected: 0, oos: 1, tomorrow: 0, incoming: 0, sumByStatus: 2, diff: 1, returnsToday: 0, netSales: 1,
    byStatusAll: { ready: 2, out_of_stock: 3 }, byStatusToday: { ready: 1 }, minNum: 1, maxNum: 4, gaps: [2], dups: [], ordersNoStatus: [{ id: "003", customerName: "Test Person" }],
    ordersUnknownStatus: [], softDeleted: [], multiStamp: [], unaccounted: [{ id: "003" }] };
  it("every section of the old pop-up, with the difference and the gap shown", () => {
    const t = text(draw(<D.AuditView audit={audit} />));
    for (const w of ["Reconciliation (today)", "Δ 1", "Status distribution — today", "Status distribution — all orders", "Order number gaps (today)", "#002", "Duplicate order numbers", "None.", "Orders with NO status", "(undefined)", "UNKNOWN/legacy", "Soft-deleted orders", "Multi-timestamp", "UNACCOUNTED"]) expect(t).toContain(w);
  });
  it("says OK when every order is accounted for", () => {
    const t = text(draw(<D.AuditView audit={{ ...audit, diff: 0, unaccounted: [], gaps: [] }} />));
    expect(t).toContain("OK"); expect(t).toContain("known status");
  });
});

describe("the period", () => {
  it("the week line carries the year, as the old picker's did", () => {
    expect(D.periodText({ filterMode: "week", filterLabel: "29 Dec – 4 Jan", filterEnd: new Date(2027, 0, 5).toISOString() })).toBe("29 Dec – 4 Jan 2027");
    expect(D.periodText({ filterMode: "month", filterLabel: "March 2026" })).toBe("March 2026");
  });
  it("all five periods of the old picker are there", () => { expect(D.MODES.map((m) => m[1])).toEqual(["Day", "Week", "Month", "Year", "All Time"]); });
  it("back and forward use the old navigate", () => {
    const navigate = vi.fn(); const r = draw(<D.PeriodStep E={{ filterMode: "week", filterLabel: "x", filterEnd: new Date(2026, 0, 5).toISOString() }} navigate={navigate} />);
    act(() => { acts(r, "period-back")[0].props.onClick(); acts(r, "period-next")[0].props.onClick(); });
    expect(navigate.mock.calls).toEqual([[-1], [1]]);
  });
});

describe("reports that are empty say so", () => {
  it("out of stock", () => { expect(text(draw(<D.OosView R={{ oosLog: [] }} E={{ filterLabel: "today" }} ui={ui} />))).toContain("No out-of-stock events in this period."); });
  it("returns", () => { expect(text(draw(<D.ReturnsView R={{ filtered: [] }} E={{ filterLabel: "today" }} ui={ui} />))).toContain("No returns in this period."); });
});

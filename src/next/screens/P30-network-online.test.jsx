// ─── P30-network: WEBSITE ORDERS DRAWS EVERY LIST AND CALLS ONLY THE CARD'S OWN ACTIONS ──
// The host's value is made up here (the real hook is today's code, lifted; lift.test.js proves it).
// The kit is drawn as plain elements: what is checked is what the screen puts in them.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const host = vi.hoisted(() => ({ v: null }));
const gate = vi.hoisted(() => ({ off: true }));
const calls = vi.hoisted(() => []);
vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => async (data) => { calls.push([name, data]); return { data: { perDay: 5, saDate: "2026-12-23", places: [{ loc: "hub1", on: true, open: 4, openBySource: { web_reject: 1 }, days: [{ day: "2026-12-23", checked: 2, listed: 5, found: 1, fixed: 1, units: 3 }], weeks: [{ week: "2026-12-21", checked: 9, fixed: 2, units: 4 }], checked14: 20, wrong14: 5 }] } }; } }));
vi.mock("../hosts/P30-network.jsx", () => ({ useOnlineOrders: () => host.v }));
vi.mock("../engine", () => ({ useShop: () => null, shopNow: () => null, useRoot: () => ({ authUser: { email: "nobody@example.com" } }) }));
vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => ({ pop: () => {} }) }));
vi.mock("../writes", () => ({ MADE_UP: false, writeSwitch: () => () => !gate.off }));   // the one switch, turned by the test
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, value, header, footer, text, right, button, icon, check, red, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name }, header, title, sub, value, text, right, children, footer);
  return {
    Page: box("Page"), Group: box("Group"), Row: box("Row"), Warn: ({ text }) => R.createElement("span", null, text),
    SkeletonRows: () => R.createElement("div", { "data-part": "Skeleton" }), State: box("State"), Icon: () => null, showToast: () => {},
    Switch: ({ on, onChange, disabled, label }) => R.createElement("button", { "data-part": "Switch", "aria-label": label, disabled, onClick: () => onChange(!on) }),
    Alert: ({ open, title, message, buttons }) => (open ? R.createElement("div", { "data-part": "Alert" }, title, message, buttons.map((b) => R.createElement("button", { key: b.text, disabled: b.disabled, onClick: b.onClick, "data-alert": b.text }, b.text))) : null),
  };
});

const { WebsiteOrders } = await import("./P30-network-online.jsx");
const { OPEN_STATUSES } = await import("../../components/onlineOrders/attention");

const engine = (extra = {}) => ({
  open: Object.fromEntries(OPEN_STATUSES.map((s) => [s, null])), engineReady: true, msg: null, busy: null, confirmEsc: null, releasing: null, confirming: false,
  cfg: { settled: true, enabled: false, error: false },
  att: { settled: true, error: false, rows: [{ orderId: "o1", ref: "#1001", customer: "A Person", kind: "no_stock", reason: "None left", at: 1766487600000, order: {} }] },
  esc: { settled: true, error: false, rows: [{ key: "o2_0", orderId: "o2", lineIndex: 0, ref: "#1002", title: "Runner", size: "8", qty: 1, where: "Hub 2", next: "Central", nextAt: null, agent: null, canMarkUnavailable: true }] },
  openRows: [{ orderId: "o3", ref: "#1003", customer: "B Person", status: "new", createdAt: 1766487600000, lines: 2 }],
  setConfirming: vi.fn(), escHatch: vi.fn(), setConfirmEsc: vi.fn(), setReleasing: vi.fn(), flip: vi.fn(), resolve: vi.fn(), release: vi.fn(),
  ...extra,
});
const text = (n) => (typeof n === "string" ? n : (n?.children || []).map(text).join(" "));
const all = (t) => text({ children: [].concat(t.toJSON()) });
const squash = (t) => all(t).replace(/\s+/g, "");
const has = (t, s) => expect(squash(t)).toContain(s.replace(/\s+/g, ""));
const mounted = [];
const render = (v) => { host.v = v; let t; act(() => { t = TestRenderer.create(<WebsiteOrders />); }); mounted.push(t); return t; };
const byAct = (t, a) => t.root.findAll((n) => n.props?.["data-act"] === a && typeof n.type === "string");
afterEach(() => { act(() => { while (mounted.length) mounted.pop().unmount(); }); gate.off = true; calls.length = 0; });

describe("Website Orders, the new screen", () => {
  it("loads, and refuses someone who is not the owner (the card's own check)", () => {
    expect(render(null).root.findAll((n) => n.props?.["data-part"] === "Skeleton")).toHaveLength(1);
    expect(all(render(React.createElement("div")))).toMatch(/This screen is for Junid only/);
  });

  it("draws the switch, the three lists and the codes, as today", () => {
    const t = render(engine());
    for (const s of ["Off", "#1768 · QGZ", "Needs Attention (1)", "#1001", "No stock anywhere", "None left", "Re-route",
      "Escalations (1)", "#1002", "line 1 · Runner size 8", "Next: Central", "Open Orders (1)", "B Person · 2 lines", "Shelf Checks"]) has(t, s);
  });

  it("every button that writes is switched off, with Not tested yet beside it", () => {
    const t = render(engine());
    for (const a of ["resolve", "esc-unavailable", "esc-resolved", "rung-by-hand"]) expect(byAct(t, a)[0].props.disabled).toBe(true);
    expect(t.root.find((n) => n.props?.["data-part"] === "Switch").props.disabled).toBe(true);
    expect(t.root.findAll((n) => n.props?.["data-testid"] === "not-tested" && typeof n.type === "string").length).toBe(3);
    expect(all(t)).toContain("Off · Not tested yet");
  });

  it("once tested, each button calls the card's own action, and the asks take as many taps as today", () => {
    gate.off = false;
    const E = engine();
    const t = render(E);
    act(() => { byAct(t, "resolve")[0].props.onClick(); });
    expect(E.resolve).toHaveBeenCalledWith(E.att.rows[0]);
    act(() => { byAct(t, "esc-resolved")[0].props.onClick(); });
    expect(E.escHatch).toHaveBeenCalledWith(E.esc.rows[0], "resolved");
    // the card marks the line (its first call); the Alert's button is its second call
    const t2 = render({ ...E, confirmEsc: "o2_0|resolved" });
    act(() => { byAct(t2, "esc-resolved")[0].props.onClick(); });
    act(() => { t2.root.find((n) => n.props?.["data-alert"] === "Stop Everything").props.onClick(); });
    expect(E.escHatch).toHaveBeenLastCalledWith(E.esc.rows[0], "resolved");
    const t3 = render({ ...E, releasing: "o3" });
    act(() => { t3.root.find((n) => n.props?.["data-alert"] === "Release It").props.onClick(); });
    expect(E.release).toHaveBeenCalledWith(E.openRows[0]);
    const t4 = render({ ...E, confirming: true });
    act(() => { t4.root.find((n) => n.props?.["data-alert"] === "Turn On").props.onClick(); });
    expect(E.flip).toHaveBeenCalled();
  });

  it("empty and unreadable lists say so; a failed read is never 'nothing'", () => {
    const t = render(engine({ att: { settled: true, error: false, rows: [] }, esc: { settled: true, error: true, rows: [] }, openRows: [] }));
    expect(all(t)).toContain("Nothing needs you.");
    expect(all(t)).toMatch(/could not be read\. The rule for \/online_escalations/);
    expect(all(t)).not.toContain("Nothing is being escalated.");
  });

  it("shelf progress is asked of the server only when Show is pressed, with nothing", async () => {
    const t = render(engine());
    expect(calls).toHaveLength(0);
    await act(async () => { await byAct(t, "shelf-progress")[0].props.onClick(); });
    expect(calls).toEqual([["webShelfProgress", {}]]);
    expect(all(t)).toContain("Hub 1");
    expect(all(t)).toContain("2 of 5");
    expect(all(t)).toContain("website 1");
    has(t, "w/c 12-21: 9 checked · 2 corrected · 4 units");
  });
});

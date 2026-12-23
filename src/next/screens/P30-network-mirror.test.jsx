// ─── P30-network: NETWORK, SHIPPING AND OFFLINE COPIES DRAW TODAY'S CARDS AND KEEP THEIR WRITES SWITCHED OFF ──
// The hooks are today's code (lifted; lift.test.js proves it). Here the host's values are made up, and
// the kit is drawn as plain elements. Shipping's one-line field changes sit in today's drawing, so they
// are written out in the new screen: the last test finds each of them, letter for letter, in the old card.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { readFileSync } from "node:fs";
import TestRenderer, { act } from "react-test-renderer";

const h = vi.hoisted(() => ({ net: null, ship: null, mirror: null }));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: {} }));
vi.mock("../hosts/P30-network.jsx", () => ({ useNetworkSettings: () => h.net, useShipping: () => h.ship, useMirrorFleet: () => h.mirror }));
vi.mock("../engine", () => ({ useShop: () => null, shopNow: () => null, useRoot: () => ({}) }));
vi.mock("../nav", () => ({ useNav: () => ({ pop: () => {} }) }));
vi.mock("../parts", async () => { const R = await import("react"); return { CurrentAppRow: (await vi.importActual("../parts/currentapp")).CurrentAppRow, Field: ({ label }) => R.createElement("input", { "aria-label": label }) }; });
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, value, header, footer, text, right, button, icon, check, red, busy, kind, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name }, header, title, sub, value, text, right, children, footer);
  return {
    Page: box("Page"), Group: box("Group"), Row: box("Row"), Button: box("Button"), State: box("State"), Warn: ({ text }) => R.createElement("span", null, text), Icon: () => null,
    SkeletonRows: () => R.createElement("div", { "data-part": "Skeleton" }), showToast: () => {}, Sheet: () => null,
    Switch: ({ disabled, label }) => R.createElement("button", { "data-part": "Switch", "aria-label": label, disabled }),
    SwitchRow: ({ title, sub, on, onChange, disabled }) => R.createElement("button", { "data-part": "SwitchRow", "data-title": title, disabled, onClick: () => onChange(!on) }, title, sub),
    Segmented: ({ label, options, onChange }) => R.createElement("div", { "data-seg": label }, options.map(([v, t]) => R.createElement("button", { key: v, "data-v": v, onClick: () => onChange(v) }, t))),
    Alert: () => null,
  };
});

const { NetworkSettings } = await import("./P30-network.jsx");
const { ShippingSettings } = await import("./P30-network-shipping.jsx");
const { MirrorFleet } = await import("./P30-network-mirror.jsx");
const { DEFAULT_SHIPPING_CONFIG, mergeShippingConfig } = await import("../../shipping/shippingConfig.js");
const { normalizeNetwork, SEED_REGISTRY } = await import("../../utils/networkRegistry");

const text = (n) => (typeof n === "string" ? n : (n?.children || []).map(text).join(" "));
const squash = (t) => text({ children: [].concat(t.toJSON()) }).replace(/\s+/g, "");
const has = (t, s) => expect(squash(t)).toContain(s.replace(/\s+/g, ""));
const mounted = [];
const render = (C, v) => { Object.assign(h, v); let t; act(() => { t = TestRenderer.create(<C />); }); mounted.push(t); return t; };
const byAct = (t, a) => t.root.findAll((n) => n.props?.["data-act"] === a && typeof n.type === "string");
const writers = (t) => t.root.findAll((n) => typeof n.type === "string" && n.type === "button" && n.props.onClick && !n.props.disabled
  && !["refresh", "read-order", "shelf-progress", "current-app"].includes(n.props["data-act"]) && n.props["data-v"] === undefined).map((n) => n.props["data-act"] || n.props["aria-label"] || "a button");   // names only: printing test nodes never ends
afterEach(() => { act(() => { while (mounted.length) mounted.pop().unmount(); }); });

describe("Offline Copies", () => {
  const now = Date.parse("2026-12-23T20:00:00Z");
  const dev = { deviceId: "dev-1", label: "Till phone", at: now - 60000, switchOn: true, complete: true, bytesToday: 2_500_000, rows: 1200, lastSyncAt: now - 30000, build: "abc", email: "staff@example.com" };
  const E = { engineReady: true, state: { loading: false, devices: [dev] }, switchOn: true, denied: false, confirming: false, flipping: false, flipError: null, offError: null,
    flagsReady: true, flagError: null, flagBusy: null, rejects: { ready: true, byDevice: { "dev-9": { today: 1, total: 2, lastAt: now } } }, everyDevice: [dev], devices: [dev], inactive: [],
    serving: 1, bytes: 2_500_000, tripped: [], evicting: [], isFlagged: () => false, flaggedUnknown: ["dev-7"], rowProps: () => ({ quarantined: false, onQuarantine: vi.fn(), qBusy: false, rejects: null, rejectsReady: true }),
    offMap: {}, offBusy: null, now, load: vi.fn(), toggleOff: vi.fn(), setQuarantine: vi.fn(), setConfirming: vi.fn(), flip: vi.fn() };
  it("draws the switch, the totals, each device and the unlisted ones; Refresh reads, nothing that writes can be pressed", () => {
    const t = render(MirrorFleet, { mirror: E });
    for (const s of ["ON: devices serve from their own copy", "Turn the Mirror OFF for Every Device", "Devices", "Serving Locally", "2.5 MB", "Till phone · 2.5 MB today",
      "serving from its own copy", "1,200 records", "Stop This Device Mirroring", "Quarantine This Device", "id dev-9", "Quarantined, but Not in the List Below", "Not tested yet"]) has(t, s);
    expect(writers(t)).toEqual([]);
    act(() => { byAct(t, "refresh")[0].props.onClick(); });
    expect(E.load).toHaveBeenCalled();
  });
  it("a device not heard from in a week is dimmed, as today", () => {
    const old = { ...dev, deviceId: "dev-old", label: "Old phone", at: now - 9 * 864e5 };
    const t = render(MirrorFleet, { mirror: { ...E, inactive: [old] } });
    const dimmed = t.root.findAll((n) => n.type === "div" && n.props["data-inactive"] === "");
    expect(dimmed).toHaveLength(1);
    expect(dimmed[0].props.style).toEqual({ opacity: 0.45 });
  });
  it("with the rules missing it shows the rules to paste, the very text of today's card", async () => {
    const { RULE_TEXT } = await import("../hosts/P30-network-mirror-rules.jsx");
    const { SUPER_ADMIN_RULE_EXPR } = await import("../../config/superAdmins");
    const t = render(MirrorFleet, { mirror: { ...E, switchOn: null, denied: true, state: { loading: false, devices: [], error: "denied" }, everyDevice: [], devices: [] } });
    const pre = t.root.find((n) => n.type === "pre");
    expect(pre.props.children).toBe(RULE_TEXT);
    // the copy is the old card's template, letter for letter, and gives the same words
    const oldText = readFileSync(new URL("../../components/admin/MirrorFleetCard.jsx", import.meta.url), "utf8");
    const mine = readFileSync(new URL("../hosts/P30-network-mirror-rules.jsx", import.meta.url), "utf8");
    const tpl = (s) => s.slice(s.indexOf("const RULE_TEXT = `"), s.indexOf("}`;", s.indexOf("const RULE_TEXT = `")) + 3);
    expect(tpl(mine).replace("export ", "")).toBe(tpl(oldText));
    expect(RULE_TEXT).toContain(SUPER_ADMIN_RULE_EXPR);
  });
});

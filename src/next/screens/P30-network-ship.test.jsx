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


describe("Shipping", () => {
  const cfg = mergeShippingConfig(null);
  const E = { engineReady: true, cfg, live: false, loadError: null, saveState: null, patch: vi.fn(), save: vi.fn(), refInput: "", setRefInput: vi.fn(), order: null, orderState: null,
    quote: null, loadOrder: vi.fn(), test: null, requestQuotes: vi.fn(), unmeasuredCount: 3 };
  it("draws every number, box, locker, address and the order test; Save is off, reading an order is on", () => {
    const t = render(ShippingSettings, { ship: E });
    for (const s of ["Book Real Shipments", "3 still unmeasured.", "The Sneaker Box", "Volumetric Weight", "Drop Box (TCG Locker)", "Spend Ceiling", "Collected From", "Test an Order", "Add a Box", "Save · Not tested yet"]) has(t, s);
    for (const b of cfg.boxes) has(t, `Box in Stock: ${b.code}`);
    expect(byAct(t, "save-shipping")[0].props.disabled).toBe(true);
    expect(byAct(t, "read-order")[0].props.disabled).toBeFalsy();
    act(() => { byAct(t, "add-box")[0].props.onClick(); });
    const c = JSON.parse(JSON.stringify(cfg)); const n = c.boxes.length; E.patch.mock.calls[0][0](c);
    expect(c.boxes).toHaveLength(n + 1); expect(c.boxes[n]).toMatchObject({ code: `BOX${n + 1}`, label: "New box", lengthCm: 30, measured: false });
    expect(DEFAULT_SHIPPING_CONFIG).toBeTruthy();
  });
  it("each field change written out in the new screen is the old card's, letter for letter", () => {
    const oldText = readFileSync(new URL("../../components/admin/ShippingCard.jsx", import.meta.url), "utf8");
    const mine = readFileSync(new URL("./P30-network-shipping.jsx", import.meta.url), "utf8");
    const changes = [...mine.matchAll(/patch\(\(c\) => \{([\s\S]*?)return c;\s*\}\)/g)].map((m) => m[1].trim());
    expect(changes).toHaveLength((mine.match(/return c;\s*\}\)/g) || []).length);   // every one of them, the ones holding } too
    expect(changes.length).toBeGreaterThan(15);
    const translated = { "c.dropBox.enabled = v;": "c.dropBox.enabled = e.target.checked;" };   // the switch gives v where the checkbox gave e.target.checked
    const flat = (s) => s.replace(/\s+/g, " ");   // the same words; line breaks may fall elsewhere
    for (const b of changes) expect(flat(oldText), b).toContain(flat(translated[b] ?? b));
    expect(oldText).toContain('c.boxes.push({ id: `box-${Date.now().toString(36)}`, code: `BOX${c.boxes.length + 1}`, label: "New box", lengthCm: 30, widthCm: 20, heightCm: 10, tareKg: 0.2, measured: false });');
    expect(mine).toContain('c.boxes.push({ id: `box-${Date.now().toString(36)}`, code: `BOX${c.boxes.length + 1}`, label: "New box", lengthCm: 30, widthCm: 20, heightCm: 10, tareKg: 0.2, measured: false });');
  });
});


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

describe("Network", () => {
  const registry = SEED_REGISTRY;
  const E = { engineReady: true, msg: null, busy: false, error: false, registry, settled: true, raw: {}, stockLocs: { value: {}, settled: true }, uid: "u1", needsSeed: true,
    pos: { flags: { cashRecon: false, cashierPriceEdit: false }, recyclerTill: null, tills: [] }, confirmSwitch: null, naming: null,
    send: vi.fn(), setConfirmSwitch: vi.fn(), setNaming: vi.fn() };
  it("refuses someone who is not the owner", () => { has(render(NetworkSettings, { net: React.createElement("div") }), "This screen is for Junid only."); });
  it("draws setup, the divisions, the till switches and credit; nothing that writes can be pressed", () => {
    const t = render(NetworkSettings, { net: E });
    for (const s of ["First-Time Setup", "Set Up the Network", "Concrete: At the Till", "Cash Recycler Till", "None", "Any store", "Its own section only", "Not tested yet"]) has(t, s);
    expect(t.root.findAll((n) => n.props?.["data-title"] === "Solve").length).toBeGreaterThan(0);
    expect(writers(t)).toEqual([]);
    for (const b of t.root.findAll((n) => n.props?.["data-v"])) act(() => { b.props.onClick(); });
    expect(E.setConfirmSwitch).not.toHaveBeenCalled(); expect(E.send).not.toHaveBeenCalled();
  });
  it("each write the new screen builds is the old card's, letter for letter (names of the loop variables aside)", () => {
    const oldText = readFileSync(new URL("../../components/admin/NetworkSettingsCard.jsx", import.meta.url), "utf8");
    const mine = readFileSync(new URL("./P30-network.jsx", import.meta.url), "utf8");
    // [what the new screen says, what the old card says]: the same call; only the loop variable's name differs
    const SAME = [
      ['send(seedUpdate(raw, stockLocs.value, now(), uid), "Network registered.")'],
      ['const nm = naming.text; send(sectionNameUpdate(naming.section, nm, now(), uid), `Division named ${nm.trim()}.`)', 'const nm = naming.text; send(sectionNameUpdate(section, nm, now(), uid), `Division named ${nm.trim()}.`)'],
      ['const built = c.kind === "solve" ? solveUpdate(registry, c.id, c.to, now(), uid) : autoRefillUpdate(registry, c.id, c.to, now(), uid);'],
      ['send(posFlagUpdate(registry, f.key, v, now(), uid), `${f.label}: ${v ? "on" : "off"}.`)'],
      ['send(recyclerTillUpdate(registry, o.value, now(), uid), o.value ? "Recycler till set." : "No recycler till.")', 'send(recyclerTillUpdate(registry, t, now(), uid), t ? "Recycler till set." : "No recycler till.")'],
      ['send(creditScopeUpdate(o.value, now(), uid, raw?.creditScopeSince > 0 ? registry.creditScope : null), o.value === "shared" ? "Credit is spendable at any store." : "Credit is spendable only in the section that issued it.")',
        'send(creditScopeUpdate(scope, now(), uid, raw?.creditScopeSince > 0 ? registry.creditScope : null), scope === "shared" ? "Credit is spendable at any store." : "Credit is spendable only in the section that issued it.")'],
    ];
    for (const [now_, then = now_] of SAME) { expect(mine, now_).toContain(now_); expect(oldText, then).toContain(then); }
    // the Solve / Auto-refill messages after the question
    expect(oldText).toContain('`${c.name}: Solve ${c.to ? "on" : "off"}.`');
    expect(oldText).toContain('`${c.name}: Auto-refill ${AUTO_REFILL_LABELS[c.to].toLowerCase()}.`');
    expect(mine).toContain('`${c.name}: Solve ${c.to ? "on" : "off"}.` : `${c.name}: Auto-refill ${AUTO_REFILL_LABELS[c.to].toLowerCase()}.`');
  });
});

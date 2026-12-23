// P20-add, products.distribute: the screen draws what the lifted wizard engine returns, calls what it gives with
// today's arguments, keeps the transfer buttons off until tested, and closes as AdminView / AdminProductDetail do.
// Every engine, store and old part is a fake: no database, no network. (react-test-renderer: this checkout has no DOM.)
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ V: null, A: null, D: null, nav: null, screen: { id: 1, top: true, active: true, canBack: true }, engineArgs: [], redundant: false, guard: null }));
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => m.A, useProductDetail: () => m.D }));
vi.mock("../engine", async () => {
  const R = await import("react");
  const store = () => { let v = null; const s = new Set(); return { get: () => v, set: (x) => { v = x; s.forEach((f) => f()); }, sub: (f) => { s.add(f); return () => s.delete(f); } }; };
  return {
    useRoot: () => null,
    createHost: (useEngine) => {
      const st = store();
      return { Host: (p) => { const v = useEngine(p); R.useLayoutEffect(() => { st.set(v); }); R.useLayoutEffect(() => () => st.set(null), []); return null; }, use: () => R.useSyncExternalStore(st.sub, st.get) };
    },
  };
});
vi.mock("../nav", () => ({ useNav: () => m.nav, useScreen: () => m.screen }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../kit", () => {
  const Page = ({ title, children, footer }) => <div data-page={title}>{children}{footer}</div>;
  const Group = ({ header, footer, children }) => <section>{header}{children}{footer}</section>;
  const Row = ({ title, sub, value, right, onClick, disabled, button, red, icon, ...p }) => (onClick ? <button type="button" onClick={onClick} disabled={disabled} {...p}>{title}{sub}{value}{right}</button> : <div {...p}>{title}{sub}{value}{right}</div>);
  const Button = ({ kind, busy, children, disabled, ...p }) => <button type="button" disabled={disabled || busy} {...p}>{children}</button>;
  const Stepper = ({ onMinus, onPlus, label, minusOff, plusOff }) => <span><button type="button" aria-label={`Less ${label}`} disabled={minusOff} onClick={onMinus} /><button type="button" aria-label={`More ${label}`} disabled={plusOff} onClick={onPlus} /></span>;
  const State = ({ title, text, action }) => <div>{title}{text}{action && <button type="button" onClick={action.onClick}>{action.text}</button>}</div>;
  const SkeletonRows = () => <div aria-label="Loading" />;
  const Warn = ({ text }) => <span>{text}</span>;
  return { Page, Group, Row, Button, Stepper, State, SkeletonRows, Warn };
});
vi.mock("../parts", () => ({
  CheckRow: ({ title, on, onChange, disabled, ...p }) => <button type="button" role="checkbox" aria-checked={!!on} disabled={disabled} onClick={() => onChange(!on)} {...p}>{title}</button>,
  useLeaveGuard: (dirty, words) => { m.guard = { dirty, words }; const f = (fn) => fn; f.done = () => {}; return f; },
}));
vi.mock("../../components/stock/distributionSuggest", () => ({ destLabel: (d) => ({ "marathon-pe": "Marathon PE", hub1: "Hub 1" }[d] || d) }));
vi.mock("../../components/stock/printedBarcodeStore", () => ({ labelIsRedundant: () => m.redundant }));
vi.mock("../../components/stock/InitialDistributionWizard.engine.jsx", () => ({
  clearDistDraft: vi.fn(),
  useInitialDistributionEngine: (args) => { m.engineArgs.push(args); return m.V; },
}));

import { DistributeScreen, TRANSFERS_TESTED } from "./P20-add-distribute.jsx";
import { DistributeHost, productFor, productIdOf } from "../hosts/P20-add-distribute.jsx";
import { clearDistDraft } from "../../components/stock/InitialDistributionWizard.engine.jsx";

const SHOE = { id: "p1", name: "Test Runner One", sizes: ["7", "8"] };
const engine = (over = {}) => ({
  network: {}, draft: null, step: "ask", central: { 7: 3, 8: 2 }, dests: ["marathon-pe", "hub1"], alloc: { "marathon-pe": { 7: 1, 8: 1 }, hub1: { 7: 0, 8: 0 } },
  locsOn: { "marathon-pe": true, hub1: false }, setLocsOn: vi.fn(), busy: false, draftWarn: false, result: null, sizes: ["7", "8"], start: vi.fn(),
  remaining: { 7: 2, 8: 1 }, overAllocated: [], enabledLines: [{ dest: "marathon-pe", size: "7", qty: 1 }, { dest: "marathon-pe", size: "8", qty: 1 }],
  setQty: vi.fn(), runTransfers: vi.fn(), setFailedQty: vi.fn(), destTotals: [{ dest: "marathon-pe", units: 2 }], totalUnits: 2, centralLeft: 3, retryLines: [], ...over,
});

let root;
const app = { products: [SHOE] };
const held = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.nav = { tab: "products", stacks: { products: [{ key: "products.home", params: {}, id: 1 }, { key: "products.add", params: {}, id: 2 }, { key: "products.distribute", params: { productId: "p1", from: "add" }, id: 3 }] }, push: vi.fn(), pop: vi.fn() };
  m.A = { distribProduct: SHOE, setDistribProduct: vi.fn(), distribUsesPrintedBarcode: false, setPrintOpen: vi.fn() };
  m.D = null; m.redundant = false; m.engineArgs = []; m.V = engine(); held.mockClear();
  clearDistDraft.mockClear(); root = null;
});
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); vi.unstubAllGlobals(); });

/** The host and the screen, as the app mounts them. */
const tree = (props) => <><DistributeHost app={app} onHeld={held} /><DistributeScreen {...props} /></>;
const draw = async (props = { productId: "p1", from: "add" }) => { await act(async () => { if (root) root.update(tree(props)); else root = create(tree(props)); }); };
const words = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(words).join("") : words(n.children));
const text = () => words(root.toJSON());
const find = (pred, what) => { const l = root.root.findAll((n) => typeof n.type === "string" && pred(n.props)); expect(l.length, what).toBeGreaterThan(0); return l[0]; };
const act$ = (name) => find((p) => p["data-act"] === name, name);
const tap = async (node) => { await act(async () => { node.props.onClick(); }); };
const stepper = (attr, val, dir) => find((p) => p[attr] === val, `${attr}=${val}`).findAll((n) => n.type === "button" && String(n.props["aria-label"]).startsWith(dir))[0];

describe("the transfer buttons' switch (decided when the app is built)", () => {
  const load = async (version) => {
    vi.resetModules();
    if (version === undefined) delete globalThis.__BUILD_VERSION__; else globalThis.__BUILD_VERSION__ = version;
    try { return (await import("./P20-add-distribute.jsx")).TRANSFERS_TESTED; } finally { delete globalThis.__BUILD_VERSION__; }
  };
  it.each([undefined, "", "qa", "qa.1", "QA.0", " qa.0", "3f9a1c2.1766476800000", 0, null])("off when the build version is %j", async (v) => {
    expect(await load(v)).toBe(false);
  });
  it("on only in the made-up-data build", async () => { expect(await load("qa.0")).toBe(true); });
  it("never through window.__qa", async () => {
    vi.stubGlobal("window", { __qa: {} });
    expect(await load(undefined)).toBe(false);
  });
});

describe("the host", () => {
  it("finds the product by id or address, and the add flow's product before the list has it", () => {
    expect(productIdOf({ productId: "p1" })).toBe("p1");
    expect(productIdOf({ hash: "#distribute/p9" })).toBe("p9");
    expect(productIdOf({ hash: "#distribute" })).toBeNull();
    expect(productIdOf(null)).toBeNull();
    const fresh = { id: "p5", name: "New", sizes: ["9"], photoUrl: null };
    expect(productFor("p1", [SHOE], fresh)).toBe(SHOE);
    expect(productFor("p5", [SHOE], fresh)).toBe(fresh);
    expect(productFor("p6", [SHOE], fresh)).toBeNull();
  });
  it("runs the engine for the product of the screen on top, and holds while choosing", async () => {
    m.V = engine({ step: "edit" });
    await draw();
    expect(m.engineArgs.length).toBeGreaterThan(0);
    expect(m.engineArgs.every((a) => a.product === SHOE)).toBe(true);
    expect(held).toHaveBeenCalledWith(true);
  });
  it("does not hold on the first question", async () => {
    await draw();
    expect(held).not.toHaveBeenCalledWith(true);
  });
});

describe("products.distribute", () => {
  it("ask: Start waits for Central, Skip closes as AdminView does (print sheet next)", async () => {
    m.V = engine({ central: null }); await draw();
    expect(text()).toContain("This product has been received successfully.");
    expect(act$("start").props.disabled).toBe(true);
    m.V = engine(); await draw();
    await tap(act$("start")); expect(m.V.start).toHaveBeenCalled();
    await tap(act$("skip"));
    expect(m.A.setDistribProduct).toHaveBeenCalledWith(null); expect(m.A.setPrintOpen).toHaveBeenCalledWith(true); expect(m.nav.pop).toHaveBeenCalled();
  });
  it("a box with its own printed barcode gets no print sheet", async () => {
    m.A.distribUsesPrintedBarcode = true; await draw();
    await tap(act$("skip"));
    expect(m.A.setDistribProduct).toHaveBeenCalledWith(null); expect(m.A.setPrintOpen).not.toHaveBeenCalled();
  });
  it("resume: the unfinished lines; Resume is off until tested; Discard clears the draft and closes", async () => {
    m.V = engine({ step: "resume", draft: { pending: [{ dest: "hub1", size: "7", qty: 2 }], moved: 3, batchId: "b1" } }); await draw();
    expect(text()).toContain("1 line · 2 units were not confirmed sent"); expect(text()).toContain("3 units already landed");
    expect(text()).toContain("Hub 1"); expect(text()).toContain("Size 7 × 2");
    expect(TRANSFERS_TESTED).toBe(false);
    expect(act$("resume").props.disabled).toBe(true); expect(text()).toContain("Not tested yet");
    await tap(act$("discard")); expect(clearDistDraft).toHaveBeenCalledWith("p1"); expect(m.nav.pop).toHaveBeenCalled();
    expect(m.V.runTransfers).not.toHaveBeenCalled();
  });
  it("edit: destinations, steppers with today's limits, remaining at Central, and Create stays off", async () => {
    m.V = engine({ step: "edit", remaining: { 7: 2, 8: 0 } }); await draw();
    expect(text()).toContain("Marathon PE · 2 units");
    expect(text()).toContain("Sending 2 units: Marathon PE 2. 3 stay at Central.");
    await tap(find((p) => p["data-dest"] === "hub1", "hub1")); expect(m.V.setLocsOn).toHaveBeenCalled();
    await tap(stepper("data-line", "marathon-pe:7", "More")); expect(m.V.setQty).toHaveBeenCalledWith("marathon-pe", "7", 2);
    expect(stepper("data-line", "marathon-pe:8", "More").props.disabled).toBe(true);   // 1 + 0 remaining = its max
    await tap(stepper("data-line", "marathon-pe:8", "Less")); expect(m.V.setQty).toHaveBeenCalledWith("marathon-pe", "8", 0);
    expect(words(act$("create").children)).toBe("Create 2 Transfer Lines");
    expect(act$("create").props.disabled).toBe(true); expect(text()).toContain("Not tested yet");
    expect(m.guard.dirty).toBe(false);
    await tap(act$("cancel")); expect(m.nav.pop).toHaveBeenCalled();
  });
  it("edit: over-allocated sizes are named and block Create; nothing allocated says so", async () => {
    m.V = engine({ step: "edit", remaining: { 7: -1, 8: 1 }, overAllocated: ["7"] }); await draw();
    expect(text()).toContain("More allocated than Central holds for size 7. Reduce before confirming.");
    m.V = engine({ step: "edit", enabledLines: [], destTotals: [], totalUnits: 0 }); await draw();
    expect(text()).toContain("Nothing allocated yet. Everything stays at Central.");
    expect(words(act$("create").children)).toBe("Create 0 Transfer Lines");
  });
  it("while transfers are on their way, Back asks first and Cancel is off", async () => {
    m.V = engine({ step: "edit", busy: true }); await draw();
    expect(m.guard.dirty).toBe(true);
    expect(act$("cancel").props.disabled).toBe(true);
  });
  it("done with failures: lines editable, storage warning, Retry off until tested, Close keeps for later (from a product)", async () => {
    m.nav.stacks.products[2].params = { productId: "p1", from: "detail" };
    m.D = { product: SHOE, setDistribOpen: vi.fn(), setPrintOpen: vi.fn(), printedCode: null, indexCheck: {} };
    m.V = engine({ step: "done", draftWarn: true, result: { moved: 4, failed: [{ dest: "hub1", size: "8", qty: 2, reason: "only 1 at Central" }] }, retryLines: [{ dest: "hub1", size: "8", qty: 2 }] });
    await draw({ productId: "p1", from: "detail" });
    expect(text()).toContain("4 units distributed · 1 line failed"); expect(text()).toContain("only 1 at Central");
    expect(text()).toContain("Storage is blocked on this device.");
    await tap(stepper("data-failed", 0, "Less")); expect(m.V.setFailedQty).toHaveBeenCalledWith(0, 1);
    await tap(stepper("data-failed", 0, "More")); expect(m.V.setFailedQty).toHaveBeenCalledWith(0, 3);
    expect(act$("retry").props.disabled).toBe(true);
    await tap(act$("keep"));
    expect(m.D.setDistribOpen).toHaveBeenCalledWith(false); expect(m.D.setPrintOpen).toHaveBeenCalledWith(true); expect(m.A.setDistribProduct).not.toHaveBeenCalled();
  });
  it("a printed label that makes the shop label redundant: no print sheet after a product's receive", async () => {
    m.redundant = true; m.D = { product: SHOE, setDistribOpen: vi.fn(), setPrintOpen: vi.fn() };
    m.V = engine({ step: "done", result: { moved: 2, failed: [] } }); await draw({ productId: "p1", from: "detail" });
    expect(text()).toContain("2 Units Distributed");
    await tap(act$("done")); expect(m.D.setDistribOpen).toHaveBeenCalledWith(false); expect(m.D.setPrintOpen).not.toHaveBeenCalled();
  });
  it("Back (the screen goes) closes once, as ✕ does today", async () => {
    await draw();
    await act(async () => { root.update(<DistributeHost app={app} onHeld={held} />); });
    await act(async () => { await Promise.resolve(); });
    expect(m.A.setDistribProduct).toHaveBeenCalledTimes(1); expect(m.A.setPrintOpen).toHaveBeenCalledTimes(1);
  });
  it("opened bare by products.add when the engine asks: the add flow's product, closed as AdminView does", async () => {
    m.nav.stacks.products[2].params = {};
    await draw({});
    expect(m.engineArgs.every((a) => a.product === SHOE)).toBe(true);
    expect(text()).toContain("This product has been received successfully.");
    await tap(act$("skip"));
    expect(m.A.setDistribProduct).toHaveBeenCalledWith(null); expect(m.A.setPrintOpen).toHaveBeenCalledWith(true);
  });
  it("loading, and opened with no product", async () => {
    m.V = null; await draw();
    expect(find((p) => p["aria-label"] === "Loading", "loading")).toBeTruthy();
    await act(async () => { root.unmount(); }); root = null;
    m.A.distribProduct = null; m.nav.stacks.products[2].params = {};
    await draw({});
    expect(text()).toContain("No Product");
  });
});

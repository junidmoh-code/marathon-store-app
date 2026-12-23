// P20-add, products.distribute with the write switch ON (as in the made-up-data build): each transfer button
// calls runTransfers with exactly today's arguments, and only when its line is allowed today.
// Every engine and store is a fake: no database, no network.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ V: null, A: null, D: null, nav: null }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => m.A, useProductDetail: () => m.D }));
vi.mock("../hosts/P20-add-distribute.jsx", () => ({ useDistribution: () => m.V, productIdOf: (p) => (p && p.productId) || null }));
vi.mock("../nav", () => ({ useNav: () => m.nav, useScreen: () => ({ id: 1, top: true, active: true, canBack: true }) }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../kit", () => {
  const Page = ({ children, footer }) => <div>{children}{footer}</div>;
  const Group = ({ header, footer, children }) => <section>{header}{children}{footer}</section>;
  const Row = ({ title, sub, value, right, onClick, disabled, button, red, icon, ...p }) => <div {...p}>{title}{sub}{value}{right}</div>;
  const Button = ({ kind, busy, children, disabled, ...p }) => <button type="button" disabled={disabled || busy} {...p}>{children}</button>;
  const Stepper = () => null;
  const State = ({ title }) => <div>{title}</div>;
  const SkeletonRows = () => <div aria-label="Loading" />;
  const Warn = ({ text }) => <span>{text}</span>;
  return { Page, Group, Row, Button, Stepper, State, SkeletonRows, Warn };
});
vi.mock("../parts", () => ({ CheckRow: () => null, useLeaveGuard: () => { const f = (fn) => fn; f.done = () => {}; return f; } }));
vi.mock("../../components/stock/distributionSuggest", () => ({ destLabel: (d) => d }));
vi.mock("../../components/stock/printedBarcodeStore", () => ({ labelIsRedundant: () => false }));
vi.mock("../../components/stock/InitialDistributionWizard.engine.jsx", () => ({ clearDistDraft: vi.fn() }));

import { DistributeScreen, mayWrite } from "./P20-add-distribute.jsx";

const SHOE = { id: "p1", name: "Test Runner One", sizes: ["7"] };
const V = (over) => ({
  productId: "p1", product: SHOE, network: {}, busy: false, draftWarn: false, sizes: ["7"], dests: ["hub1"], locsOn: { hub1: true }, alloc: { hub1: { 7: 1 } },
  remaining: { 7: 0 }, overAllocated: [], enabledLines: [{ dest: "hub1", size: "7", qty: 1 }], destTotals: [{ dest: "hub1", units: 1 }], totalUnits: 1, centralLeft: 0,
  runTransfers: vi.fn(), setQty: vi.fn(), setFailedQty: vi.fn(), setLocsOn: vi.fn(), start: vi.fn(), retryLines: [], result: null, draft: null, ...over,
});
let root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.nav = { tab: "products", stacks: { products: [] }, push: vi.fn(), pop: vi.fn() };
  m.A = { distribProduct: null, setDistribProduct: vi.fn(), setPrintOpen: vi.fn() };
  m.D = null; root = null;
});
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); vi.unstubAllGlobals(); });
const draw = async () => { await act(async () => { if (root) root.update(<DistributeScreen productId="p1" from="add" />); else root = create(<DistributeScreen productId="p1" from="add" />); }); };
const btn = (name) => root.root.find((n) => n.type === "button" && n.props["data-act"] === name);
const tap = async (n) => { await act(async () => { n.props.onClick(); }); };
const words = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(words).join("") : words(n.children));

describe("products.distribute, switch on", () => {
  it("the switch says yes for every job", () => { for (const j of ["distribute.resume", "distribute.create", "distribute.retry"]) expect(mayWrite(j)).toBe(true); });
  it("Resume sends the draft's pending lines with what already landed", async () => {
    m.V = V({ step: "resume", draft: { pending: [{ dest: "hub1", size: "7", qty: 2 }], moved: 3 } }); await draw();
    expect(btn("resume").props.disabled).toBe(false); expect(words(root.toJSON())).not.toContain("Not tested yet");
    await tap(btn("resume")); expect(m.V.runTransfers).toHaveBeenCalledWith([{ dest: "hub1", size: "7", qty: 2 }], 3);
  });
  it("Create sends exactly the enabled lines; off when over-allocated or empty, as today", async () => {
    m.V = V({ step: "edit" }); await draw();
    await tap(btn("create")); expect(m.V.runTransfers).toHaveBeenCalledWith([{ dest: "hub1", size: "7", qty: 1 }]);
    expect(m.V.runTransfers.mock.calls[0]).toHaveLength(1);
    m.V = V({ step: "edit", overAllocated: ["7"] }); await draw(); expect(btn("create").props.disabled).toBe(true);
    m.V = V({ step: "edit", enabledLines: [] }); await draw(); expect(btn("create").props.disabled).toBe(true);
  });
  it("closing opens today's print step, as AdminView does", async () => {
    m.V = V({ step: "ask", central: {} }); await draw();
    await tap(btn("skip")); expect(m.A.setDistribProduct).toHaveBeenCalledWith(null); expect(m.A.setPrintOpen).toHaveBeenCalledWith(true);
    expect(mayWrite("print.open")).toBe(true);
  });
  it("Retry sends the failed lines still above 0 with what already landed", async () => {
    m.V = V({ step: "done", result: { moved: 4, failed: [{ dest: "hub1", size: "7", qty: 1, reason: "x" }] }, retryLines: [{ dest: "hub1", size: "7", qty: 1 }] }); await draw();
    await tap(btn("retry")); expect(m.V.runTransfers).toHaveBeenCalledWith([{ dest: "hub1", size: "7", qty: 1 }], 4);
    m.V = V({ step: "done", result: { moved: 4, failed: [{ dest: "hub1", size: "7", qty: 0, reason: "x" }] }, retryLines: [] }); await draw();
    expect(btn("retry").props.disabled).toBe(true);
  });
});

// P16-missing side views: the buttons that write are off ("Not tested yet") on the preview, reach the very
// engine function when the one switch (src/next/writes.js) is on, and the screens put the engine's view where today's has it.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hidden = { unhide: vi.fn(), setReasonFilter: vi.fn(), setSort: vi.fn() };
const history = { onUndo: vi.fn() };
let B;
let madeUp = false;

vi.mock("../kit", () => {
  const Pass = ({ children }) => <div>{children}</div>;
  return {
    Page: ({ title, children }) => <div data-title={title}>{children}</div>,
    Group: Pass, Menu: () => null, Search: () => null, SkeletonRows: () => <div data-skel />,
    Row: ({ title, onClick, disabled, ...p }) => <button type="button" data-row={title} data-act={p["data-act"]} disabled={disabled} onClick={onClick}>{title}</button>,
    State: ({ title }) => <div data-state={title} />,
    Warn: ({ text }) => <span data-warn>{text}</span>,
  };
});
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../writes", () => ({ MADE_UP: false, writeSwitch: () => () => madeUp }));
vi.mock("../hosts/P16-missing.jsx", () => ({ useMissing: () => B }));
vi.mock("../../utils/networkRegistry", () => ({ sectionName: (_n, s) => `S${s}` }));
vi.mock("../../components/stock/hiddenProductsCore", () => ({ HIDE_REASONS: [{ key: "seasonal", label: "Seasonal" }], reasonLabel: (r) => r || "No reason" }));
vi.mock("../../components/stock/HiddenProducts.engine.jsx", () => ({
  fmtAt: () => "today 10:00",
  useHiddenProductsEngine: () => ({
    canAct: true, byId: new Map(), busyPid: null, errPid: {}, reasonFilter: "all", sort: "newest", ...hidden,
    rows: [{ pid: "p1", reason: "seasonal", at: 1, resolved: false, card: { name: "Shoe", units: 3 } }],
    shown: [{ pid: "p1", reason: "seasonal", at: 1, resolved: false, card: { name: "Shoe", units: 3 } }],
  }),
}));
vi.mock("../../components/stock/AutoSolveHistory.engine.jsx", () => ({
  when: () => "1 Dec",
  useAutoSolveHistoryEngine: () => ({
    log: { settled: true, hasMore: false, loadMore: vi.fn() }, ui: {}, ...history,
    rows: [{ key: "k1", kind: "autosolve", pid: "p1", name: "Shoe", at: 1 }, { key: "k2", kind: "manual", pid: "p2", name: "Shirt", at: 1 }],
  }),
}));

const { HiddenProducts, AutoSolveHistory, NotListed, MissingHidden, MissingNotListed } = await import("./P16-missing-more.jsx");

const makeB = () => ({
  products: [], hiddenCards: [], hiddenMap: {}, hiddenCount: 1, section: "s1", network: {}, terms: [], query: "", setQuery: vi.fn(),
  requestsError: false, nlLimit: 200, setNlLimit: vi.fn(), nlBusy: {}, byId: new Map(), onNotListed: vi.fn(), setView: vi.fn(),
  nlCan: { unhide: true, unmark: true, policy: true },
  notListed: [
    { pid: "a", name: "A", reason: "hidden", text: "Hidden", centralFree: 2 },
    { pid: "b", name: "B", reason: "markedConcrete", text: "Marked", centralFree: 1 },
    { pid: "c", name: "C", reason: "noPolicy", text: "No policy", centralFree: 1 },
  ],
});
const btn = (root, act) => root.root.findAll((n) => n.type === "button" && (n.props["data-act"] === act || n.props["data-undo"] === act));
const warns = (root) => root.root.findAll((n) => n.props["data-warn"] !== undefined && n.type === "span");

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); madeUp = false; B = makeB(); vi.clearAllMocks(); });
afterEach(() => vi.unstubAllGlobals());

describe("on the preview (the one switch off) every writing button is off with Not tested yet", () => {
  it("Hidden: Unhide off", async () => {
    let r; await act(async () => { r = create(<HiddenProducts B={B} />); });
    expect(btn(r, "unhide")[0].props.disabled).toBe(true);
    expect(warns(r).some((w) => String(w.props.children).startsWith("Not tested yet"))).toBe(true);
  });
  it("History: Undo only on the auto row, and off", async () => {
    let r; await act(async () => { r = create(<AutoSolveHistory />); });
    expect(btn(r, "k1")[0].props.disabled).toBe(true);
    expect(btn(r, "k2")).toHaveLength(0);
    expect(warns(r).length).toBe(1);
  });
  it("Not Listed: Unhide and Unmark off, Engine Policy (writes nothing) on", async () => {
    let r; await act(async () => { r = create(<NotListed B={B} />); });
    expect(btn(r, "not-listed-unhide")[0].props.disabled).toBe(true);
    expect(btn(r, "not-listed-unmark")[0].props.disabled).toBe(true);
    expect(btn(r, "not-listed-policy")[0].props.disabled).toBe(false);
    btn(r, "not-listed-policy")[0].props.onClick();
    expect(B.onNotListed).toHaveBeenCalledWith("policy", B.notListed[2]);
  });
  it("Not Listed: a button only where nlCan allows it", async () => {
    B.nlCan = { unhide: true, unmark: false, policy: false };
    let r; await act(async () => { r = create(<NotListed B={B} />); });
    expect(btn(r, "not-listed-unmark")).toHaveLength(0);
    expect(btn(r, "not-listed-policy")).toHaveLength(0);
  });
});

describe("on the made-up-data build (the one switch on) the buttons reach the engine's own functions", () => {
  beforeEach(() => { madeUp = true; });
  it("Unhide, Undo, Not Listed", async () => {
    let r; await act(async () => { r = create(<HiddenProducts B={B} />); });
    btn(r, "unhide")[0].props.onClick(); expect(hidden.unhide).toHaveBeenCalledWith("p1");
    expect(warns(r).length).toBe(0);
    await act(async () => { r = create(<AutoSolveHistory />); });
    btn(r, "k1")[0].props.onClick(); expect(history.onUndo).toHaveBeenCalledWith(expect.objectContaining({ key: "k1" }));
    await act(async () => { r = create(<NotListed B={B} />); });
    btn(r, "not-listed-unmark")[0].props.onClick(); expect(B.onNotListed).toHaveBeenCalledWith("unmark", B.notListed[1]);
  });
});

describe("the screens set today's view while open and put back the list on leaving", () => {
  it("hidden", async () => {
    let r; await act(async () => { r = create(<MissingHidden />); });
    expect(B.setView).toHaveBeenLastCalledWith("hidden");
    await act(async () => { r.unmount(); });
    expect(B.setView).toHaveBeenLastCalledWith("list");
  });
  it("notlisted, with today's title", async () => {
    let r; await act(async () => { r = create(<MissingNotListed />); });
    expect(B.setView).toHaveBeenLastCalledWith("notlisted");
    expect(r.root.findByProps({ "data-title": "Not Listed · Ss1 (3)" })).toBeTruthy();
  });
  it("More on Not Listed adds 200, as today", async () => {
    B.nlLimit = 2;
    let r; await act(async () => { r = create(<NotListed B={B} />); });
    btn(r, "not-listed-more")[0].props.onClick();
    expect(B.setNlLimit.mock.calls[0][0](2)).toBe(202);
  });
});

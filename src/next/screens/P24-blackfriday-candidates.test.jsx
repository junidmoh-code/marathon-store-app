// P24 products.bf.candidates on made-up data: the old card's words, tabs and Select work, and no price, extend,
// Not for sale or photo button can be tapped before its same-writes test ("Not tested yet").
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host = { value: null };
vi.mock("../hosts/P24-blackfriday.jsx", () => ({ useBfCandidates: () => host.value }));
// The float layer is a portal into #nx-float (a browser's document): here it is drawn in place, marked.
vi.mock("react-dom", async (real) => ({ ...(await real()), createPortal: (node) => <div data-testid="float-layer">{node}</div> }));
// S145M's 700 ms new-rows guard (useNewRowsTap, ../parts) comes with the join: here a plain pass-through.
vi.mock("../parts", async (real) => ({ ...(await real()), useNewRowsTap: (n, fn) => fn }));
import { BfCandidates, CandRow } from "./P24-blackfriday-candidates.jsx";
import { NavProvider, ScreenCtx } from "../nav";

const cand = (pid, over = {}) => ({ pid, name: `Jacket ${pid}`, qty: 12, arrivedOn: "3 Jun", received: 20, sold: 1, stockPrice: 250, retailPrice: 400, photo: `https://x/${pid}.jpg`, ...over });
function fake(over = {}) {
  const rows = [cand("a"), cand("b", { sale: { price: 199, until: "30 Dec" } })];
  return {
    api: { thumb: (u) => u }, view: { meta: { builtAt: 0 }, cutoffs: null, more: false, posting: null }, tab: "clothing", rows, loading: false, error: null, toast: null, selecting: false,
    list: { rows: rows.map((r) => ({ item: r, key: r.pid })), newCount: 0, showNew: vi.fn() }, counts: { clothing: 2, sneakers: 0, onSale: 1, removed: 3 }, cutoff: "jul", cutoffLabel: "July",
    endsLine: "Sale ends 31 Dec", ticks: new Set(), busyPids: new Set(), making: {}, failed: {}, boxOffers: {}, restoring: new Set(), names: {}, picked: [], bulk: {}, bulkText: "", dialog: null,
    fileRef: { current: null }, listRef: { current: null },
    setTab: vi.fn(), setTicks: vi.fn(), setSelecting: vi.fn(), setCutoff: vi.fn(), setDialog: vi.fn(), refreshNow: vi.fn(), openRemoved: vi.fn(), tick: vi.fn(), load: vi.fn(), more: vi.fn(),
    saveSale: vi.fn(), doExtend: vi.fn(), doEnd: vi.fn(), doRemove: vi.fn(), undoRemove: vi.fn(), generate: vi.fn(), replace: vi.fn(), useCurrent: vi.fn(), uploadPicked: vi.fn(), ...over,
  };
}
const WRITE_FNS = ["saveSale", "doExtend", "doEnd", "doRemove", "undoRemove", "generate", "replace", "useCurrent"];
const nav = { scrollers: new Map(), stacks: { products: [] }, tab: "products", push: vi.fn(), pop: vi.fn() };
const mock = () => ({ addEventListener() {}, removeEventListener() {}, scrollTop: 0, toggleAttribute() {} });
const draw = (el) => { let r; act(() => { r = create(<NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 2, top: true, active: true }}>{el}</ScreenCtx.Provider></NavProvider>, { createNodeMock: mock }); }); return r; };
const text = (r) => JSON.stringify(r.toJSON());

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("window", { innerWidth: 390, innerHeight: 800, addEventListener() {}, removeEventListener() {} }); });
afterEach(() => { vi.unstubAllGlobals(); host.value = null; });

describe("products.bf.candidates", () => {
  it("draws the old card's words for each row, the sale line, the tabs and Removed", () => {
    host.value = fake();
    const r = draw(<BfCandidates />), t = text(r);
    expect(r.root.findAll((n) => n.type === "input" && n.props.type === "file")).toHaveLength(0);   // Replace photo is off: no picker drawn
    for (const w of ["Jacket a", "on hand", "Stock ", "R250", "Retail ", "R199", "On sale until ", "Sale ends 31 Dec", "1 on sale", "Removed (3)", "Not tested yet", "Clothing"]) expect(t).toContain(w);
  });

  it("every saving button is off and none of them reaches the engine", () => {
    const C = host.value = fake();
    const r = draw(<BfCandidates />);
    const caps = r.root.findAll((n) => n.type === "button" && /nx-cap\b/.test(n.props.className || "") && !/Select all/.test(JSON.stringify(n.props.children)));
    expect(caps.length).toBeGreaterThan(5);
    for (const b of caps) { expect(b.props.disabled).toBe(true); expect(b.props.onClick).toBeUndefined(); }
    const inputs = r.root.findAll((n) => n.type === "input" && /Sale price/.test(n.props["aria-label"] || ""));
    for (const i of inputs) expect(i.props.disabled).toBe(true);
    for (const k of WRITE_FNS) expect(C[k]).not.toHaveBeenCalled();
  });

  it("Select and the tabs work (no writes)", () => {
    const C = host.value = fake();
    const r = draw(<BfCandidates />);
    act(() => { r.root.find((n) => n.props["data-testid"] === "cand-select" && n.type === "button").props.onClick(); });
    expect(C.setSelecting).toHaveBeenCalled(); expect(C.setTicks).toHaveBeenCalled();
    for (const k of WRITE_FNS) expect(C[k]).not.toHaveBeenCalled();
  });

  it("the bottom messages: over the list normally; in Select mode inside the Select bar, above its buttons, never over them", () => {
    vi.stubGlobal("document", { getElementById: (id) => (id === "nx-float" ? { id } : null) });
    const say = { toast: "Saved", error: "Could not save", list: { rows: [], newCount: 2, showNew: vi.fn() } };
    // Normally: in the float layer (#nx-float), not in a bar
    host.value = fake(say);
    let r = draw(<BfCandidates />);
    expect(r.root.findAll((n) => n.props["data-testid"] === "float-layer").length).toBe(1);
    // Select mode: no float layer at all; the messages are the first thing inside the Select bar, before every button
    host.value = fake({ ...say, selecting: true });
    r = draw(<BfCandidates />);
    expect(r.root.findAll((n) => n.props["data-testid"] === "float-layer").length).toBe(0);
    const bar = r.root.find((n) => n.props["data-testid"] === "cand-select-bar" && typeof n.type === "string");
    const kids = bar.children.filter((k) => typeof k !== "string");
    const at = kids.findIndex((k) => k.findAll((n) => n.props["data-testid"] === "cand-float").length > 0);
    const firstButton = kids.findIndex((k) => k.findAll((n) => n.type === "button").length > 0 && k.findAll((n) => n.props["data-testid"] === "cand-float").length === 0);
    expect(at).toBe(0); expect(firstButton).toBeGreaterThan(at);
    const float = bar.findAll((n) => n.props["data-testid"] === "cand-float" && typeof n.type === "string")[0];
    expect(float.findAll((n) => n.props["data-testid"] === "new-rows-bar").length).toBeGreaterThan(0);   // "2 new, tap to show"
    expect(float.findAll((n) => n.props.role === "alert" && typeof n.type === "string").length).toBe(1);   // the error too, in the bar
  });

  it("Not tested yet is said once, at the top; every off button on a row stays off, its title saying so; photos whole", () => {
    host.value = fake();
    const r = draw(<BfCandidates />);
    const words = (node) => node.findAll((n) => true).flatMap((n) => n.children.filter((c) => typeof c === "string")).join(" ");
    for (const pid of ["a", "b"]) {
      const row = r.root.find((n) => n.props["data-pid"] === pid && typeof n.type === "string");
      expect(words(row)).not.toContain("Not tested yet");
      const off = row.findAll((n) => n.type === "button" && n.props["data-act"] && n.props.disabled);
      expect(off.length).toBeGreaterThan(0);
      for (const b of off) expect(b.props.title).toBe("Not tested yet");
      expect(r.root.find((n) => n.props["data-testid"] === `cand-thumb-${pid}`).props.style).toMatchObject({ objectFit: "contain" });
    }
    expect(words(r.root).match(/Not tested yet/g)).toHaveLength(1);
  });

  it("a row in Select mode ticks it", () => {
    const C = host.value = fake({ selecting: true });
    const r = draw(<CandRow r={cand("a")} lr={{ key: "a" }} C={C} />);
    act(() => { r.root.find((n) => n.type === "button" && n.props.role === "checkbox").props.onClick(); });
    expect(C.tick).toHaveBeenCalledWith("a");
  });
});

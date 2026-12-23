// P24 products.bf on made-up data: it draws the old card's lists and words, the tabs and Select work, and every
// button that saves, posts or makes a photo is off with "Not tested yet" — a tap on it reaches no api call.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host = { value: null };
vi.mock("../hosts/P24-blackfriday.jsx", () => ({ useBlackFriday: () => host.value }));
// LongList measures the page (a browser's layout): here every row of every section is simply drawn.
vi.mock("../parts", () => ({ LongList: ({ sections, Row, props, keyOf }) => sections.map((s) => <div key={s.key}><b>{s.label} ({s.count})</b>{s.items.map((x) => <Row key={keyOf(x)} {...props(x)} />)}</div>) }));
import { BlackFriday, BfRow } from "./P24-blackfriday.jsx";
import { NavProvider, ScreenCtx } from "../nav";
import { tested } from "./P24-blackfriday-parts.jsx";

const row = (pid, over = {}) => ({ pid, name: `Item ${pid}`, price: 300, qty: 40, sizes: "M-XL", kind: "clothing", big: true, shown: `https://x/${pid}.jpg`, use: "current", tab: "review", generations: 0, ...over });
const api = new Proxy({}, { get: (o, k) => (o[k] = o[k] || vi.fn(() => Promise.resolve({ ok: true }))) });
const calls = () => Object.values(api).reduce((n, f) => n + (f.mock ? f.mock.calls.length : 0), 0);
function fake(over = {}) {
  const on = Object.fromEntries(["approve", "reject", "reset", "repost", "use", "generate", "retry", "gallery", "replace", "findOnline", "toggle", "longPress"].map((k) => [k, vi.fn()]));
  on.pending = new Set(); on.totals = null; on.thumb = null;
  const rows = [row("a"), row("b", { qty: 31 })];
  return {
    api, on, d: { rejected: [{ pid: "r", name: "Old thing" }], meta: {}, brain: null, cached: false }, t: { review: 2, approved: 0, posted: 0, spentZar: 0 }, tab: "review",
    nNew: 0, nReview: 2, nApproved: 0, nPosted: 0, busy: false, pending: new Set(), gens: {}, selected: new Map(), selectMode: false, queue: { review: [], queued: [] },
    mainRows: rows, naRows: [], apprNoPrice: [], apprNa: [], apprNormal: [], postRows: [], big: rows, mid: [], underRows: [], tot: () => null, tabDone: true, bigToReview: 2,
    goTab: vi.fn(), setSelectMode: vi.fn(), clearSel: vi.fn(), setShowUnder: vi.fn(), setShowRejected: vi.fn(), refreshAll: vi.fn(), run: vi.fn(), ensureAll: vi.fn(), picked: [],
    fileRef: { current: null }, moreRef: { current: null }, mainRef: { current: null }, viewer: null, find: null, quick: null, ...over,
  };
}
const nav = { scrollers: new Map(), stacks: { products: [] }, tab: "products", push: vi.fn(), pop: vi.fn() };
const mock = () => ({ addEventListener() {}, removeEventListener() {}, scrollTop: 0, toggleAttribute() {} });
const draw = (el) => { let r; act(() => { r = create(<NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 1, top: true, active: true }}>{el}</ScreenCtx.Provider></NavProvider>, { createNodeMock: mock }); }); return r; };
const text = (r) => JSON.stringify(r.toJSON());
const byId = (r, id) => r.root.find((n) => n.props["data-testid"] === id && typeof n.type === "string");

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("window", { innerWidth: 390, innerHeight: 800, addEventListener() {}, removeEventListener() {} }); });
afterEach(() => { vi.unstubAllGlobals(); host.value = null; });

describe("products.bf", () => {
  it("nothing is switched on before its same-writes test and review", () => { for (const a of ["approve", "reject", "bulk", "undo"]) expect(tested(a)).toBe(false); });

  it("draws the totals, the four tabs with counts and the Not tested line", () => {
    host.value = fake();
    const r = draw(<BlackFriday />);
    expect(byId(r, "totals").children.join("")).toContain("To review 2");
    expect(r.root.findAll((n) => n.type === "input" && n.props.type === "file")).toHaveLength(0);   // Replace photo is off: no picker drawn
    const t = text(r);
    for (const w of ["New", "To review", "Approved", "Posted", "Not tested yet", "Approve all 30+ (2)", "Rejected (1)", "Show under 13"]) expect(t).toContain(w);
  });

  it("opening not tested yet: Not tested yet, and the way to today's card", () => {
    host.value = { off: true };
    const t = text(draw(<BlackFriday />));
    expect(t).toContain("Not tested yet"); expect(t).toContain("Open in the Current App"); expect(t).not.toContain("To review");
  });

  it("the tabs work; Select is off until bf.select is tested (it saves the selection)", () => {
    const E = host.value = fake();
    const r = draw(<BlackFriday />);
    const sel = byId(r, "select-toggle"); expect(sel.props.disabled).toBe(true); expect(byId(r, "select-not-tested").children).toEqual(["Not tested yet"]); act(() => { sel.props.onClick(); });
    expect(E.setSelectMode).not.toHaveBeenCalled(); expect(E.clearSel).not.toHaveBeenCalled();
    const seg = r.root.find((n) => n.props.label === "Black Friday lists" && typeof n.props.onChange === "function");
    act(() => { seg.props.onChange("posted"); });
    expect(E.goTab).toHaveBeenCalledWith("posted");
  });

  it("Approve all 30+ is off and reaches no api", async () => {
    const E = host.value = fake();
    const r = draw(<BlackFriday />);
    const b = r.root.find((n) => n.type === "button" && n.props["data-testid"] === "approve-big");
    expect(b.props.disabled).toBe(true);
    await act(async () => { b.props.onClick && b.props.onClick(); });
    expect(E.ensureAll).not.toHaveBeenCalled(); expect(E.run).not.toHaveBeenCalled(); expect(calls()).toBe(0);
  });

  it("a row: its words, and every saving button off, with no tap reaching the engine", () => {
    const E = host.value = fake();
    const r = draw(<BfRow r={row("a", { failed: { reason: "timeout" } })} gen={null} picked={false} />);
    const t = text(r);
    expect(t).toContain("Item a"); expect(t).toContain("R300"); expect(t).toContain("M-XL"); expect(t).toContain("Not tested yet");
    const caps = r.root.findAll((n) => n.type === "button" && /nx-cap\b/.test(n.props.className || ""));
    const ids = caps.map((b) => b.props["data-testid"]);
    expect(ids).toContain("approve-a"); expect(ids).toContain("reject-a");
    for (const b of caps) {
      expect(b.props.disabled).toBe(true); expect(b.props.onClick).toBeUndefined();
    }
    for (const k of ["approve", "reject", "use", "generate", "replace", "findOnline", "reset", "repost"]) expect(E.on[k]).not.toHaveBeenCalled();
    expect(calls()).toBe(0);
  });

  it("a row in Select mode: the tick is off until bf.select is tested", () => {
    const E = host.value = fake({ selectMode: true });
    const r = draw(<BfRow r={row("a")} gen={null} picked={false} />);
    act(() => { byId(r, "sel-a").props.onClick(); });
    expect(E.on.toggle).not.toHaveBeenCalled(); expect(calls()).toBe(0);
  });
});

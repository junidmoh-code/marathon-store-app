// P01-shop: the screens call today's code with today's arguments, and a product found goes back to the order.
// (react-test-renderer, as the old finder's own test: there is no browser DOM package in this repository.)
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { expect, it, vi } from "vitest";

const nav = { tab: "shop", stacks: { shop: [{ key: "shop.browse" }, { key: "shop.label" }] }, scrollers: new Map(), pop: vi.fn() };
let front = true, shop = null, finderArgs = null, finder = null, listArgs = null, list = null;
vi.mock("../nav", () => ({ useNav: () => nav, useScreen: () => ({ id: 1, top: true, active: front, canBack: true }) }));
vi.mock("../engine", () => ({ useShop: () => shop, useRoot: () => null, useCopy: () => null }));
let on = true;   // the one write switch: true as in the made-up-data build, false as on the preview
vi.mock("../writes", () => ({ writeSwitch: () => () => on }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../../components/stock/TongueLabelReader", () => ({ TongueLabelReader: () => null }));
vi.mock("../../components/assistant/AssistantLabelFinder.engine.jsx", () => ({ useLabelFinderEngine: (a) => { finderArgs = a; return finder; } }));
vi.mock("../../components/bfCandidates/BfSaleStoreList.engine.jsx", () => ({ price: (p) => `R${p}`, useBfSaleStoreListEngine: (a) => { listArgs = a; return list; } }));
vi.mock("../../components/bfCandidates/bfCandidatesApi", () => ({ bfCandidatesApi: { storeList: () => null, thumb: (u) => `thumb:${u}` } }));
const { ShopLabel, SaleRetag } = await import("./P01-shop.jsx");
const { TongueLabelReader } = await import("../../components/stock/TongueLabelReader");

const node = () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0 });
const draw = (el) => { let r; act(() => { r = TestRenderer.create(el, { createNodeMock: node }); }); return r; };
const text = (r) => { const out = []; const walk = (n) => { if (typeof n === "string") out.push(n); else if (n && n.children) n.children.forEach(walk); else if (Array.isArray(n)) n.forEach(walk); }; walk(r.toJSON()); return out.join(""); };
const P = (id, name) => ({ id, name });

it("Find by Label: the old finder's engine gets the shop's catalogue, and a pick goes back and opens the sizes", () => {
  const base = [P("a", "Shoe A"), P("b", "Shoe B"), P("c", "Shoe C")];
  shop = { base, noStoreAccess: false, resetSheet: vi.fn(), setSelected: vi.fn() };
  finder = { busy: false, note: { text: "Tap the right one.", tone: "good", exactCount: 2, rows: [{ product: base[0], code: "QA1000100", reasons: ["found by QA1000-100"] }, { product: base[1], code: null, reasons: ["close"] }] },
    query: "", setQuery: vi.fn(), showAll: true, setShowAll: vi.fn(), allLimit: 40, setAllLimit: vi.fn(), finish: (p) => finderArgs.onFound(p), offerable: (p) => !!p?.id,
    handleCode: vi.fn(), handleTokens: vi.fn(), searchRows: [] };
  const r = draw(<ShopLabel />);
  expect(finderArgs.products).toBe(base);
  const reader = r.root.findByType(TongueLabelReader).props;
  expect(reader.onCode).toBe(finder.handleCode); expect(reader.onTokens).toBe(finder.handleTokens); expect(reader.big).toBe(true);
  expect(text(r)).toContain("Tap the right one.");
  // The rows offered, then everything else: only the product not already offered.
  expect(r.root.findAll((n) => n.type === "div" && n.props["data-candidate"]).map((n) => n.props["data-candidate"])).toEqual(["a", "b", "c"]);
  const tap = r.root.find((n) => n.type === "div" && n.props["data-candidate"] === "b").find((n) => n.type === "button");
  // A double tap goes back once only.
  act(() => { tap.props.onClick(); tap.props.onClick(); });
  expect(nav.pop).toHaveBeenCalledTimes(1); expect(shop.setSelected).toHaveBeenCalledTimes(1);
  expect(shop.resetSheet).toHaveBeenCalled(); expect(shop.setSelected).toHaveBeenCalledWith(base[1]);
});

it("Find by Label on the preview: no photo reader at all; a typed style number searches as today", () => {
  on = false;
  try {
    shop = { base: [], noStoreAccess: false, resetSheet: vi.fn(), setSelected: vi.fn() };
    finder = { busy: false, note: null, query: "", setQuery: vi.fn(), showAll: false, setShowAll: vi.fn(), allLimit: 40, setAllLimit: vi.fn(), finish: vi.fn(), offerable: () => true, handleCode: vi.fn(), handleTokens: vi.fn(), searchRows: [] };
    const r = draw(<ShopLabel />);
    expect(r.root.findAllByType(TongueLabelReader).length).toBe(0); expect(text(r)).toContain("Not tested yet");
    const photo = r.root.find((n) => n.type === "button" && n.props["data-act"] === "label-photo");
    expect(photo.props.disabled).toBe(true); expect(photo.props.className).toContain("nx-btn");
    expect(JSON.stringify(photo.children.map((c) => (typeof c === "string" ? c : "")))).not.toContain("📷");
    expect(r.root.find((n) => n.type === "input" && n.props["data-testid"] === "label-typed").props.placeholder).toBe("Style number");
    const field = () => r.root.find((n) => n.type === "input" && n.props["data-testid"] === "label-typed"), send = () => act(() => r.root.findByType("form").props.onSubmit({ preventDefault() {} }));
    act(() => field().props.onChange({ target: { value: "ct8527-016" } })); send();
    expect(finder.handleCode).toHaveBeenCalledTimes(1); expect(finder.handleCode).toHaveBeenCalledWith("CT8527-016", { source: "manual", labelPhoto: null });
    act(() => field().props.onChange({ target: { value: "--" } })); send();
    expect(finder.handleCode).toHaveBeenCalledTimes(1); expect(text(r)).toContain("doesn't look like a style number");
  } finally { on = true; }
});

it("Find by Label: a late answer never closes another screen; this one closes when it is in front again", () => {
  nav.pop.mockClear(); shop = { base: [P("a", "Shoe A")], noStoreAccess: false, resetSheet: vi.fn(), setSelected: vi.fn() };
  finder = { ...finder, note: null, showAll: false };
  let r = draw(<ShopLabel />);
  front = false; act(() => { r.update(<ShopLabel />); });
  act(() => finderArgs.onFound(shop.base[0])); expect(nav.pop).not.toHaveBeenCalled(); expect(shop.setSelected).toHaveBeenCalledTimes(1);
  front = true; act(() => { r.update(<ShopLabel />); }); expect(nav.pop).toHaveBeenCalledTimes(1);
  // Gone back before the answer came.
  nav.pop.mockClear(); r = draw(<ShopLabel />); const late = finderArgs; act(() => r.unmount());
  late.onFound(shop.base[0]); expect(nav.pop).not.toHaveBeenCalled();
});

it("Find by Label: loading while the order engine starts, and the engine is not run without the catalogue", () => {
  shop = null; finderArgs = null;
  const r = draw(<ShopLabel />);
  expect(finderArgs).toBe(null); expect(r.root.findAll((n) => n.props.role === "status").length).toBeGreaterThan(0);
});

it("Sale Re-tag List: the shop in the address is passed as today, and both lists are drawn", () => {
  list = { data: {}, error: null, setAt: vi.fn(), stores: [{ loc: "trophy", name: "Trophy", items: [{ pid: "x", name: "Tee", qty: 2, until: "Mon 30 Nov", price: 199, photo: "u" }], back: [{ pid: "y", name: "Cap", qty: 1, was: 150 }] }, { loc: "pe", name: "PE", items: [], back: [] }] };
  list.shown = list.stores[0];
  const r = draw(<SaleRetag hash="#bf-sale-list/trophy" />);
  expect(listArgs.store).toBe("trophy");
  const t = text(r);
  expect(t).toContain("R199"); expect(t).toContain("2 here · ends Mon 30 Nov"); expect(t).toContain("sale ended (was R150)");
  // Today's words for the shop shown, and the "+ back" count on each shop's button.
  expect(t).toContain("Trophy (1 + 1 back)"); expect(t).toContain("1 + 1 back");
  // One shop only: still named, with its counts.
  const one = { ...list, stores: [list.stores[0]] };
  list = one; const r1 = draw(<SaleRetag hash="#bf-sale-list" />); expect(text(r1)).toContain("Trophy (1 + 1 back)"); list = { ...one, stores: [one.stores[0], { loc: "pe", name: "PE", items: [], back: [] }] };
  const segs = r.root.findAll((n) => n.type === "button" && n.props.className === "nx-seg__b");
  act(() => { segs[1].props.onClick(); });
  expect(list.setAt).toHaveBeenCalledWith("pe");
  draw(<SaleRetag />);
  expect(listArgs.store).toBe(null);
});

it("Sale Re-tag List: a failed read is said, never shown as an empty list", () => {
  list = { data: null, error: "internal", setAt: vi.fn(), stores: [], shown: null };
  const r = draw(<SaleRetag hash="#bf-sale-list" />);
  expect(text(r)).toContain("This List Did Not Load");
});

it("Sale Re-tag List: the line over the title is there while loading, so the title does not move when the shop name arrives", () => {
  list = { data: null, error: null, setAt: vi.fn(), stores: [], shown: null };
  const r = draw(<SaleRetag hash="#bf-sale-list/trophy" />);
  const line = () => r.root.find((n) => n.type === "span" && n.props["data-testid"] === "retag-shop");
  expect(line().children.join("")).toBe("\u00a0");
  list = { data: {}, error: null, setAt: vi.fn(), stores: [{ loc: "trophy", name: "Trophy", items: [], back: [] }] };
  list.shown = list.stores[0];
  act(() => r.update(<SaleRetag hash="#bf-sale-list/trophy" />));
  expect(line().children.join("")).toBe("Trophy (0)");
});

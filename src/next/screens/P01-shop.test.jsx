// @vitest-environment jsdom
// P01-shop: the screens call today's code with today's arguments, and a product found goes back to the order.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const nav = { tab: "shop", stacks: { shop: [{ key: "shop.browse" }, { key: "shop.label" }] }, scrollers: new Map(), pop: vi.fn() };
let shop = null, finderArgs = null, finder = null, listArgs = null, list = null;
vi.mock("../nav", () => ({ useNav: () => nav, useScreen: () => ({ id: 1, top: true, active: true, canBack: true }) }));
vi.mock("../engine", () => ({ useShop: () => shop, useRoot: () => null, useCopy: () => null }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../../components/stock/TongueLabelReader", () => ({ TongueLabelReader: ({ onCode }) => <button type="button" data-reader onClick={() => onCode("QA1000-100")}>Read</button> }));
vi.mock("../../components/assistant/AssistantLabelFinder.engine.jsx", () => ({ useLabelFinderEngine: (a) => { finderArgs = a; return finder; } }));
vi.mock("../../components/bfCandidates/BfSaleStoreList.engine.jsx", () => ({ useBfSaleStoreListEngine: (a) => { listArgs = a; return list; } }));
vi.mock("../../components/bfCandidates/bfCandidatesApi", () => ({ bfCandidatesApi: { storeList: () => null, thumb: (u) => `thumb:${u}` } }));
const { ShopLabel, SaleRetag } = await import("./P01-shop.jsx");

let el, root;
beforeEach(() => { el = document.createElement("div"); document.body.appendChild(el); root = createRoot(el); nav.pop.mockClear(); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const draw = (node) => act(async () => { root.render(node); });
const P = (id, name) => ({ id, name });

it("Find by Label: the old finder's engine gets the shop's catalogue, and a pick goes back and opens the sizes", async () => {
  const base = [P("a", "Shoe A"), P("b", "Shoe B"), P("c", "Shoe C")];
  shop = { base, noStoreAccess: false, resetSheet: vi.fn(), setSelected: vi.fn() };
  finder = { busy: false, note: { text: "Tap the right one.", tone: "good", exactCount: 2, rows: [{ product: base[0], code: "QA1000100", reasons: ["found by QA1000-100"] }, { product: base[1], code: null, reasons: ["close"] }] },
    query: "", setQuery: vi.fn(), showAll: true, setShowAll: vi.fn(), allLimit: 40, setAllLimit: vi.fn(), finish: (p) => finderArgs.onFound(p), offerable: (p) => !!p?.id,
    handleCode: vi.fn(), handleTokens: vi.fn(), searchRows: [] };
  await draw(<ShopLabel />);
  expect(finderArgs.products).toBe(base);
  el.querySelector("[data-reader]").click();
  expect(finder.handleCode).toHaveBeenCalledWith("QA1000-100");
  expect(el.textContent).toContain("Tap the right one.");
  // Everything else: only the product not already offered.
  expect([...el.querySelectorAll("[data-candidate]")].map((n) => n.getAttribute("data-candidate"))).toEqual(["a", "b", "c"]);
  await act(async () => { el.querySelector('[data-candidate="b"] .nx-item__tap').click(); });
  expect(nav.pop).toHaveBeenCalledTimes(1);
  expect(shop.resetSheet).toHaveBeenCalled(); expect(shop.setSelected).toHaveBeenCalledWith(base[1]);
});

it("Find by Label: loading while the order engine starts, nothing else", async () => {
  shop = null; finderArgs = null;
  await draw(<ShopLabel />);
  expect(finderArgs).toBe(null); expect(el.querySelector("[role=status]")).toBeTruthy();
});

it("Sale Re-tag List: the shop in the address is passed as today, and both lists are drawn", async () => {
  list = { data: {}, error: null, setAt: vi.fn(), stores: [{ loc: "trophy", name: "Trophy", items: [{ pid: "x", name: "Tee", qty: 2, until: "Mon 30 Nov", price: 199, photo: "u" }], back: [{ pid: "y", name: "Cap", qty: 1, was: 150 }] }, { loc: "pe", name: "PE", items: [], back: [] }] };
  list.shown = list.stores[0];
  await draw(<SaleRetag hash="#bf-sale-list/trophy" />);
  expect(listArgs.store).toBe("trophy");
  expect(el.textContent).toContain("R199"); expect(el.textContent).toContain("2 here · ends Mon 30 Nov");
  expect(el.textContent).toContain("sale ended (was R150)");
  await act(async () => { [...el.querySelectorAll(".nx-seg__b")][1].click(); });
  expect(list.setAt).toHaveBeenCalledWith("pe");
  await draw(<SaleRetag />);
  expect(listArgs.store).toBe(null);
});

it("Sale Re-tag List: a failed read is said, never shown as an empty list", async () => {
  list = { data: null, error: "internal", setAt: vi.fn(), stores: [], shown: null };
  await draw(<SaleRetag hash="#bf-sale-list" />);
  expect(el.textContent).toContain("This List Did Not Load");
});

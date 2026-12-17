import { describe, it, expect, vi, beforeAll } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";

vi.mock("../../firebase", () => ({
  app: {}, database: {}, functions: {}, functionsUS: {}, storage: {}, googleProvider: {},
  auth: { currentUser: null, onAuthStateChanged: () => () => {} },
}));
// Every database call is a stub: this test cannot read or write anything.
vi.mock("firebase/database", async (orig) => {
  const real = await orig();
  const stub = {};
  for (const k of Object.keys(real)) stub[k] = typeof real[k] === "function" ? vi.fn(() => ({})) : real[k];
  const off = () => () => {};
  return { ...stub, onValue: off, onChildAdded: off, onChildChanged: off, onChildRemoved: off,
           get: async () => ({ val: () => null, exists: () => false }) };
});
vi.mock("../../offline/MirroredImg.jsx", () => ({
  MirroredImg: ({ productId, src, ...rest }) => <img src={src} data-mirrored={productId} {...rest} />,
}));

// Node has no DOM; AssistantDesktop only adds key listeners.
beforeAll(() => {
  globalThis.window ??= { addEventListener() {}, removeEventListener() {}, location: { search: "", hash: "" } };
  globalThis.document ??= { addEventListener() {}, removeEventListener() {}, activeElement: null };
});

const { AssistantDesktop } = await import("../../App.jsx");
import { emptyFilter, toggleBrand, toggleSize } from "./productFilterCore";
import { FilterButton, FilterPanel } from "./ProductFilter.jsx";
const APP = readFileSync(new URL("../../App.jsx", import.meta.url), "utf8");

const mk = (id, brand = "Nike") => ({ id, name: `Shoe ${id}`, brand, retailPrice: 450, sizes: ["8"], photoUrl: `https://x/${id}.jpg` });
const ALL = [mk("a"), mk("b", "Jordan")];
const text = (r) => JSON.stringify(r.toJSON());
const byId = (r, id) => r.root.findAllByProps({ "data-testid": id }).filter((n) => typeof n.type === "string");

function mount(over = {}, ui = {}) {
  const calls = { label: 0, set: [], open: [] };
  const filterUi = { filter: emptyFilter(), setFilter: (f) => calls.set.push(f), open: false, setOpen: (v) => calls.open.push(v),
    brands: [["Nike", 1], ["Jordan", 1]], sizes: [{ label: "8", count: 2 }], count: 2, loading: false, lastPairIds: new Set(), ...ui };
  const props = {
    products: ALL, searchResults: ALL, effectiveShop: "concrete", availableShops: [{ id: "concrete" }], onSelectShop: () => {}, shopRegistry: null,
    search: "", setSearch: () => {}, onLabelFind: () => { calls.label++; }, cart: [], onQuickAdd: () => 1, onRemoveOne: () => {}, onAddDisplayPartner: () => {},
    onViewPhoto: () => {}, onSwitchView: () => {}, userEmail: "staff@marathon.internal", mode: "sneaker", setMode: () => {},
    customerName: "", setCustomerName: () => {}, customerPhone: "", setCustomerPhone: () => {}, marketingOptIn: true, setMarketingOptIn: () => {},
    submitting: false, onPlaceOrder: async () => true, customerIndex: [], onPickCustomer: () => {}, onAddClothing: () => {}, onPlaceRefill: () => {},
    onOpenTracking: () => {}, trackingPending: 0, hubQty: () => 5, servingHubLabel: "Hub 3", sneakerOut: () => false,
    sneakerOutWhy: () => ({ booked: 0, available: 0, hubLabel: "Hub 3" }), sneakerDisplayInfo: () => null, alternativesFor: () => null,
    deadForOrder: () => false, unavailableIds: new Set(), unavailableHintFor: () => "", filterUi, ...over,
  };
  let r; act(() => { r = TestRenderer.create(<AssistantDesktop {...props} />); });
  r.calls = calls; return r;
}

describe("S100 desktop bar", () => {
  it("the camera button became the filter button", () => {
    const r = mount();
    expect(byId(r, "filter-button").length).toBe(1);
    expect(r.root.findAll((n) => n.props?.["aria-label"] === "Find by the tongue label").length).toBe(0);
  });
  it("the tongue-label camera is inside the panel and works as before", () => {
    const r = mount({}, { open: true });
    const btn = byId(r, "filter-label-find")[0];
    expect(text(r)).toContain("Find by the tongue label");
    act(() => { btn.props.onClick(); });
    expect(r.calls.label).toBe(1);
    expect(r.calls.open).toContain(false);   // the panel closes, the finder opens
  });
  it("Clothing Refill keeps its camera button and gets no filter button", () => {
    const r = mount({ mode: "cr" });
    expect(byId(r, "filter-button").length).toBe(0);
    expect(r.root.findAll((n) => n.props?.["aria-label"] === "Find by the tongue label").length).toBe(1);
  });
  it("chips show under the bar with an X each and Clear all; the button shows how many are active", () => {
    const f = toggleSize(toggleBrand(emptyFilter(), "Nike"), "8");
    const r = mount({}, { filter: f });
    expect(byId(r, "filter-chip-brand-Nike").length).toBe(1);
    expect(byId(r, "filter-chip-size-8").length).toBe(1);
    expect(text(r)).toContain("Clear all");
    expect(byId(r, "filter-badge")[0].children.join("")).toBe("2");
    act(() => { byId(r, "filter-clear-all")[0].props.onClick(); });
    expect(r.calls.set.at(-1)).toEqual(emptyFilter());
  });
  it("a result that matched only through the display pair carries the badge", () => {
    const r = mount({}, { lastPairIds: new Set(["b"]) });
    expect(byId(r, "card-display-only").length).toBe(1);
  });
  it("while stock loads the panel says Checking stock, not an empty list", () => {
    const r = TestRenderer.create(<FilterPanel open onClose={() => {}} filter={emptyFilter()} setFilter={() => {}} brands={[]} sizes={[]} count={0} loading />);
    expect(text(r)).toContain("Checking stock");
  });
  it("the button alone: no count when nothing is set", () => {
    const r = TestRenderer.create(<FilterButton filter={emptyFilter()} onClick={() => {}} />);
    expect(r.root.findAllByProps({ "data-testid": "filter-badge" }).length).toBe(0);
  });
});

describe("S100 desktop wall + clothing guards", () => {
  it("a filter left on follows nobody onto the wall preview", () => {
    expect(APP).toContain("if (wall && filterUi && filterActiveCount(filterUi.filter) > 0) filterUi.setFilter(emptyFilter());");
  });
  it("clothing with no cells yet is Checking stock, not a miss", () => {
    expect(APP).toContain("return { dead: false, loading: true, snk: false, out: false, dInfo: null };");
  });
  it("the desktop panel's count is the grid's own count", () => {
    expect(APP).toContain("count={shown.length} loading={filterUi.loading}");
  });
});

describe("S100 wiring (phone layout is inside AssistantView, held by source pins)", () => {
  it("the phone bar uses the filter button, keeps the camera in Clothing Refill, and the panel carries the label finder", () => {
    expect(APP).toContain("<FilterButton filter={filter} onClick={() => setFilterOpen(true)} />");
    expect(APP).toMatch(/isRefillMode \? \(\s*\/\/ Clothing Refill keeps its camera button exactly as it was\./);
    expect(APP).toContain("onLabelFind={() => setLabelFinderOpen(true)} placement=\"sheet\"");
  });
  it("no filter set (or Clothing Refill) hands back the typed-search list untouched", () => {
    expect(APP).toContain("const filterOn = !isRefillMode && filterIsActive(filter);");
    expect(APP).toContain("{ list: textFiltered, lastPairIds: NO_LAST_PAIR, loading: false, active: false }");
    expect(APP).toContain("const filtered = filterShown.list;");
    expect(APP).toContain("sameFilterResult(filterStableRef.current, filterResult)");
  });
  it("the filter clears after an order, and when the shop or the category changes", () => {
    expect(APP).toContain("setFilter(emptyFilter()); setFilterOpen(false);   // S100: the filter clears after an order");
    expect(APP).toContain("useEffect(() => { setFilter(emptyFilter()); setFilterOpen(false); }, [effectiveShop, mode, wantsClothing]);");
  });
  it("the size test is the size sheet's own gate and opens no listener or read", () => {
    expect(APP).toContain("return sizeOrderState(p, sz, { clothingOrder: clothing, hubQty, sneakerOut, sneakerDisplayInfo, deadForOrder, sneakerLoading });");
    const block = APP.slice(APP.indexOf("// ── S100-FILTER (Junid"), APP.indexOf("const filtered = filterShown.list;"));
    expect(block).not.toMatch(/\b(onValue|get\(|usePathState|useStockCells|ref\(database)/);
  });
  it("price is the price the cards print", () => {
    expect(APP).toContain("applyProductFilter(textFiltered, filter, { retailPriceOf,");
  });
});

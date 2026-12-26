import { appSource } from "../../testing/appSource.cjs";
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

const { AssistantDesktop } = await import("../../screens/AssistantView.jsx");
import { emptySplit } from "./splitSearchCore";
import { SplitBar, SplitButton, toggledSplit } from "./SplitSearch.jsx";
const APP = appSource();

const mk = (id, brand = "Nike") => ({ id, name: `Shoe ${id}`, brand, retailPrice: 450, sizes: ["8"], photoUrl: `https://x/${id}.jpg` });
const ALL = [mk("a"), mk("b", "Jordan")];
const text = (r) => JSON.stringify(r.toJSON());
const byId = (r, id) => r.root.findAllByProps({ "data-testid": id }).filter((n) => typeof n.type === "string");

function mount(over = {}, ui = {}) {
  const calls = { label: 0, set: [] };
  const splitUi = { split: emptySplit(), setSplit: (v) => calls.set.push(v), priceOrder: false, loading: false, lastPairIds: new Set(), ...ui };
  const props = {
    products: ALL, searchResults: ALL, effectiveShop: "concrete", availableShops: [{ id: "concrete" }], onSelectShop: () => {}, shopRegistry: null,
    search: "", setSearch: () => {}, onLabelFind: () => { calls.label++; }, cart: [], onQuickAdd: () => 1, onRemoveOne: () => {}, onAddDisplayPartner: () => {},
    onViewPhoto: () => {}, onSwitchView: () => {}, userEmail: "staff@marathon.internal", mode: "sneaker", setMode: () => {},
    customerName: "", setCustomerName: () => {}, customerPhone: "", setCustomerPhone: () => {}, marketingOptIn: true, setMarketingOptIn: () => {},
    submitting: false, onPlaceOrder: async () => true, customerIndex: [], onPickCustomer: () => {}, onAddClothing: () => {}, onPlaceRefill: () => {},
    onOpenTracking: () => {}, trackingPending: 0, hubQty: () => 5, servingHubLabel: "Hub 3", sneakerOut: () => false,
    sneakerOutWhy: () => ({ booked: 0, available: 0, hubLabel: "Hub 3" }), sneakerDisplayInfo: () => null, alternativesFor: () => null,
    deadForOrder: () => false, unavailableIds: new Set(), unavailableHintFor: () => "", splitUi, ...over,
  };
  let r; act(() => { r = TestRenderer.create(<AssistantDesktop {...props} />); });
  r.calls = calls; return r;
}
const OPEN = () => ({ ...emptySplit(), open: true });

describe("S104 desktop", () => {
  it("ONE button in the main bar (sliders icon, spoken name); the camera stays one tap away beside it (sky layout)", () => {
    const r = mount();
    expect(byId(r, "filter-button").length).toBe(1);
    expect(byId(r, "filter-panel").length).toBe(0);
    expect(byId(r, "filter-chips").length).toBe(0);
    expect(byId(r, "filter-button")[0].props["aria-label"]).toBe("Show the brand, size and price search");
    expect(r.root.findAll((n) => n.type === "button" && n.props["aria-label"] === "Find by the tongue label").length).toBe(1);
    expect(text(r)).not.toMatch(/Show \d+ (shoe|item)/);
    expect(text(r)).not.toContain("Clear all");
  });
  it("hidden by default; the button opens it, and closing it clears both halves", () => {
    const r = mount();
    expect(byId(r, "split-bar").length).toBe(0);
    act(() => { byId(r, "filter-button")[0].props.onClick(); });
    expect(r.calls.set.at(-1)).toEqual(OPEN());
    const r2 = mount({}, { split: { open: true, left: "Nike 6", right: "450" } });
    act(() => { byId(r2, "filter-button")[0].props.onClick(); });
    expect(r2.calls.set.at(-1)).toEqual(emptySplit());
  });
  it("the second bar has a left half (text) and a right half (numeric keypad), typing updates live", () => {
    const r = mount({}, { split: OPEN() });
    expect(byId(r, "split-bar").length).toBe(1);
    const left = byId(r, "split-left")[0], right = byId(r, "split-right")[0];
    expect(right.props.inputMode).toBe("decimal");
    act(() => { left.props.onChange({ target: { value: "Nike size 6" } }); });
    expect(r.calls.set.at(-1)).toMatchObject({ left: "Nike size 6", open: true });
    act(() => { right.props.onChange({ target: { value: "450" } }); });
    expect(r.calls.set.at(-1)).toMatchObject({ right: "450" });
    expect(byId(r, "split-apply").length).toBe(0);
  });
  it("the tongue-label camera sits at the right end of the second bar and still calls the finder", () => {
    const r = mount({}, { split: OPEN() });
    expect(byId(r, "split-camera").length).toBe(1);
    const cam = r.root.findAll((n) => n.props?.["aria-label"] === "Find by the tongue label")[0];
    act(() => { cam.props.onClick(); });
    expect(r.calls.label).toBe(1);
  });
  it("Clothing Refill keeps its camera and has no second bar or button", () => {
    const r = mount({ mode: "cr" }, { split: OPEN() });
    expect(byId(r, "filter-button").length).toBe(0);
    expect(byId(r, "split-bar").length).toBe(0);
    expect(r.root.findAll((n) => n.props?.["aria-label"] === "Find by the tongue label").length).toBe(1);
  });
  it("a result that matched only through the display pair carries the badge", () => {
    const r = mount({}, { lastPairIds: new Set(["b"]) });
    expect(byId(r, "card-display-only").length).toBe(1);
  });
  it("with a price typed the nearest-first order is kept (no unavailable-last re-sort)", () => {
    const r = mount({ unavailableIds: new Set(["a"]) }, { priceOrder: true });
    const names = JSON.stringify(r.toJSON());
    expect(names.indexOf("Shoe a")).toBeLessThan(names.indexOf("Shoe b"));
    const r2 = mount({ unavailableIds: new Set(["a"]) }, { priceOrder: false });
    const n2 = JSON.stringify(r2.toJSON());
    expect(n2.indexOf("Shoe b")).toBeLessThan(n2.indexOf("Shoe a"));
  });
});

describe("S104 bar parts", () => {
  it("SplitBar draws nothing while closed; toggledSplit opens and clears", () => {
    expect(TestRenderer.create(<SplitBar split={emptySplit()} setSplit={() => {}} />).toJSON()).toBeNull();
    expect(toggledSplit(emptySplit())).toEqual({ open: true, left: "", right: "" });
    expect(toggledSplit({ open: true, left: "x", right: "1" })).toEqual(emptySplit());
  });
});

describe("S104 phone wiring and removal (AssistantView holds these; pinned in source)", () => {
  it("the whole S100 pop-up is gone", () => {
    for (const w of ["FilterPanel", "FilterChips", "ProductFilter", "productFilterCore", "applyProductFilter", "Show N", "filter-clear-all"]) expect(APP).not.toContain(w);
  });
  it("the phone bar: ONE button, the camera moved into the second bar, which sits right under it; not in Clothing Refill", () => {
    expect(APP).toContain("split={isRefillMode ? null : { split, setSplit }}");
    const PHONE = readFileSync(new URL("../sky/AssistantPhone.jsx", import.meta.url), "utf8");
    expect(PHONE).toContain("onClick: () => split.setSplit(toggledSplit(split.split))");
    expect(PHONE).toContain("{split ? <SplitBar split={split.split} setSplit={split.setSplit} onLabelFind={onScan} variant=\"phone\"");
    expect(PHONE).toContain('{ icon: "camera", label: "Find by the tongue label", onClick: onScan }');
  });
  it("both halves empty (or Refill): `filtered` is the typed-search list itself", () => {
    expect(APP).toContain("const splitOn = !isRefillMode && isSplitActive(split);");
    expect(APP).toContain("{ list: textFiltered, lastPairIds: NO_LAST_PAIR, loading: false, active: false, priceOrder: false }");
    expect(APP).toContain("const filtered = splitShown.list;");
  });
  it("it clears after an order, on a shop change and on a category change", () => {
    expect(APP).toContain("setSplit(emptySplit());   // S104: the second bar clears after an order");
    // useOnChange, not useEffect: a change by the person clears it; opening the screen by Back does not (wayBack.js).
    expect(APP).toContain("useOnChange(() => { setSplit(emptySplit()); }, [effectiveShop, mode, wantsClothing]);");
  });
  it("it reads only what the screen holds: no listener or read in its block", () => {
    const block = APP.slice(APP.indexOf("// ── S104-SPLITSEARCH"), APP.indexOf("const filtered = splitShown.list;"));
    expect(block).not.toMatch(/\b(onValue|get\(|usePathState|useStockCells|ref\(database)/);
    expect(block).toContain("sizeOrderState(p, sz, {");
  });
  it("the price is the price the cards show", () => {
    expect(APP).toContain("applySplit(textFiltered, split, { retailPriceOf,");
  });
  it("a price keeps nearest-first on the phone grid and the desktop grid", () => {
    expect(APP).toContain("splitShown.priceOrder ? filtered : unavailableLast(ordered, unavailableIds)");
    expect(APP).toContain("splitUi?.priceOrder && sort === \"feat\" ? list : unavailableLast(list, unavailableIds)");
  });
});

describe("S105 no zoom", () => {
  const CSS = readFileSync(new URL("../../appShell.css", import.meta.url), "utf8");
  const HTML = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
  const MAIN = readFileSync(new URL("../../pageZoom.js", import.meta.url), "utf8"); // S124: the guard now lives here
  it("every text box, select and textarea is at least 16px on touch screens and narrow windows", () => {
    expect(CSS).toMatch(/@media \(pointer: coarse\) \{[\s\S]*select,\s*textarea \{\s*font-size: 16px !important;/);
  });
  it("page zoom is off: viewport meta, touch-action, gesturestart", () => {
    expect(HTML).toContain("maximum-scale=1.0, user-scalable=no");
    expect(CSS).toContain("touch-action: manipulation");
    expect(MAIN).toContain('document.addEventListener("gesturestart"');
    expect(MAIN).toContain("navigator.maxTouchPoints > 0");
  });
});

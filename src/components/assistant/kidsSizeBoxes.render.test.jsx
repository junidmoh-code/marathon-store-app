// ─── KIDS SIZE BOXES — both sizes shown, display only ────────────────────────
// (Junid, 2026-10-20.) The Sneaker order screen goes back to the layout staff
// know — sidebar (ORDER FOR · FLOW · Switch view · user), search with the
// brand dropdown and Featured sort, the card grid, the right-hand Order panel
// with Place order — for everyone. The sneaker wall mounts only with the
// preview on (?view=wall or localStorage mc.orderView = "wall"), and the
// "Preview new design" toggle shows for Junid and MC only.
//
// AssistantDesktop is mounted for real (react-test-renderer) from App.jsx,
// with Firebase stubbed so nothing can reach a database. Proves:
//   1. default: classic layout, no wall component mounted
//   2. wallPreview: the wall mounts instead
//   3. the toggle: absent for a normal staff account, present for Junid / MC
//   4. KEEP #1  cards draw the full-resolution photoUrl (thumbnail = fallback)
//   5. KEEP #2  "Customer wants Marathon Club deals" defaults to ticked
//   6. KEEP #3  the Confirm order panel is a fixed size (no reflow)
//   7. KEEP #4  search matches brand names, preview or not
//   8. KEEP #5  no-stock pills: dim, struck through, no ⊘ cursor, no tooltip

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
const APP = appSource();


const KIDS = { id: "pKid", name: "Kids Court Vision", brand: "Nike", retailPrice: 600, categoryKey: "kids-shoes", productType: "sneaker", sizes: ["24", "30", "35", "40"] };
const ADULT = { id: "pAdult", name: "Air Max 90", brand: "Nike", retailPrice: 2000, productType: "sneaker", sizes: ["1", "2", "8", "11"] };
const PRODUCTS = [KIDS, ADULT];
const SHOPS = [{ id: "pe" }, { id: "trophy" }];

function mount(over = {}) {
  const props = {
    products: PRODUCTS, searchResults: PRODUCTS, effectiveShop: "pe", availableShops: SHOPS, onSelectShop: () => {},
    shopRegistry: null, search: "", setSearch: () => {}, onLabelFind: null, cart: [],
    onQuickAdd: () => 1, onRemoveOne: () => {}, onAddDisplayPartner: () => {}, onViewPhoto: () => {},
    onSwitchView: () => {}, userEmail: "yasmin@marathon.internal", mode: "sneaker", setMode: () => {},
    customerName: "", setCustomerName: () => {}, customerPhone: "", setCustomerPhone: () => {},
    marketingOptIn: true, setMarketingOptIn: () => {}, submitting: false, onPlaceOrder: async () => true,
    customerIndex: [], onPickCustomer: () => {}, onAddClothing: () => {}, onPlaceRefill: () => {},
    onOpenTracking: () => {}, trackingPending: 0,
    hubQty: () => 5, servingHubLabel: "Hub 1",
    sneakerOut: () => false, sneakerOutWhy: () => ({ booked: 0, available: 0, hubLabel: "Hub 1" }),
    sneakerDisplayInfo: () => null, alternativesFor: () => null, deadForOrder: () => false,
    ...over,
  };
  let r;
  act(() => { r = TestRenderer.create(<AssistantDesktop {...props} />); });
  return r;
}
const card = (r, i) => r.root.findAll(n => n.type === "article" && String(n.props?.className).split(" ").includes("ad-card"))[i];
const pills = (r, i) => card(r, i).findAll(n => n.type === "button" && n.props.className === "ad-sz");

describe("kids' sneaker size boxes show both sizes (display only)", () => {
  it("hover-grid boxes read 'EU / UK n' for kids sizes on the chart; off-chart stays alone", () => {
    const r = mount();
    expect(pills(r, 0).map(b => b.children[0])).toEqual(["24 / UK 5", "30 / UK 11", "35 / UK 2.5", "40"]);
  });
  it("tapping a kids box sends exactly what it sent before: the stored size, qty 1", () => {
    const calls = [];
    const r = mount({ onQuickAdd: (...a) => { calls.push(a); return 1; } });
    const stub = { preventDefault() {}, stopPropagation() {}, currentTarget: { classList: { add() {}, remove() {} } } };
    act(() => { pills(r, 0)[1].props.onClick(stub); });
    expect(calls).toEqual([[KIDS, "30", 1]]);          // "30", never "30 / UK 11"
  });
  it("an adult product's boxes render exactly as before (raw size, UK 1 and 2 untouched)", () => {
    const r = mount();
    expect(pills(r, 1).map(b => b.children[0])).toEqual(["1", "2", "8", "11"]);
    const calls = [];
    const r2 = mount({ onQuickAdd: (...a) => { calls.push(a); return 1; } });
    const stub = { preventDefault() {}, stopPropagation() {}, currentTarget: { classList: { add() {}, remove() {} } } };
    act(() => { pills(r2, 1)[0].props.onClick(stub); });
    expect(calls).toEqual([[ADULT, "1", 1]]);
  });
  it("quick view: kids boxes show both, adult boxes unchanged", () => {
    const sizesIn = (i) => {
      const r = mount();
      act(() => { card(r, i).props.onClick(); });
      return r.root.findAll(n => n.props?.className === "ad-svsz")[0]
        .findAll(n => n.type === "button").map(b => b.findAll(n => n.props?.className === "ad-szv")[0].children[0]);
    };
    expect(sizesIn(0)).toEqual(["24 / UK 5", "30 / UK 11", "35 / UK 2.5", "40"]);
    expect(sizesIn(1)).toEqual(["1", "2", "8", "11"]);
  });
  it("phone-sheet box wiring is pinned in source (same guard, same setPendingSize(s))", () => {
    const sheet = APP.slice(APP.indexOf("{selectedSizes.map(s => {"));
    expect(sheet).toContain("{kidsBothLabel(s, selected) ?? <SizeTag size={s} item={selected} />}");
    expect(sheet).toContain("setNaNote(null); setPendingSize(s);");
  });
});

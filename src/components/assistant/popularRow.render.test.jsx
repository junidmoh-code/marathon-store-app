import { describe, it, expect, vi, beforeAll } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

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


const mk = (id, brand = "Nike") => ({ id, name: `Shoe ${id}`, brand, retailPrice: 500, sizes: ["8"], photoUrl: `https://x/${id}.jpg` });
const A = mk("a"), B = mk("b"), C = mk("c"), D = mk("d"), E = mk("e"), F = mk("f");
const ALL = [A, B, C, D, E, F];

function mount(over = {}) {
  const props = {
    products: ALL, searchResults: ALL, effectiveShop: "concrete", availableShops: [{ id: "concrete" }, { id: "marathon-pine" }],
    onSelectShop: () => {}, shopRegistry: null, search: "", setSearch: () => {}, onLabelFind: null, cart: [],
    onQuickAdd: () => 1, onRemoveOne: () => {}, onAddDisplayPartner: () => {}, onViewPhoto: () => {},
    onSwitchView: () => {}, userEmail: "staff@marathon.internal", mode: "sneaker", setMode: () => {},
    customerName: "", setCustomerName: () => {}, customerPhone: "", setCustomerPhone: () => {},
    marketingOptIn: true, setMarketingOptIn: () => {}, submitting: false, onPlaceOrder: async () => true,
    customerIndex: [], onPickCustomer: () => {}, onAddClothing: () => {}, onPlaceRefill: () => {},
    onOpenTracking: () => {}, trackingPending: 0, hubQty: () => 5, servingHubLabel: "Hub 3",
    sneakerOut: () => false, sneakerOutWhy: () => ({ booked: 0, available: 0, hubLabel: "Hub 3" }),
    sneakerDisplayInfo: () => null, alternativesFor: () => null, deadForOrder: () => false,
    unavailableIds: new Set(), unavailableHintFor: () => "",
    ...over,
  };
  let r;
  act(() => { r = TestRenderer.create(<AssistantDesktop {...props} />); });
  r.props = props;
  return r;
}
const row = (r) => r.root.findAll(n => n.props?.["data-testid"] === "popular-row" && typeof n.type === "string");

describe("Popular this week on the assistant search", () => {
  it("shows the row above the grid, and a tap opens that shoe", () => {
    const r = mount({ popular: [C, A] });
    expect(row(r)).toHaveLength(1);
    const buttons = row(r)[0].findAll(n => n.type === "button");
    expect(buttons.map(b => b.props.title)).toEqual(["Shoe c", "Shoe a"]);
    expect(r.root.findAll(n => n.props?.className === "ad-svname")).toHaveLength(0);
    act(() => { buttons[0].props.onClick(); });
    expect(r.root.findAll(n => n.props?.className === "ad-svname")).toHaveLength(1);
  });
  it("shows nothing when there is no list", () => {
    expect(row(mount())).toHaveLength(0);
  });
});

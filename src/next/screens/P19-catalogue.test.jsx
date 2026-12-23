// @vitest-environment jsdom
// P19-catalogue: the three screens draw what their engine returns and call what it gives, nothing else.
// Every engine, store, callable and old part is a fake here: no database, no network, no paid call
// (runAI is a spy and is never the real cleanProductNames).
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ app: null, A: null, D: null, N: null, nav: null, saving: [] }));
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => m.A, useProductDetail: () => m.D, useNameReview: () => m.N }));
vi.mock("../engine", () => ({ useRoot: () => m.app }));
vi.mock("../nav", () => ({ useNav: () => m.nav, useScreen: () => ({ id: 1, top: true, active: true, canBack: true }) }));
vi.mock("./shared", () => ({ ProductPic: () => null, OrderPic: () => null, Photos: () => null, useGrow: (n) => [n, null] }));
vi.mock("../../engine/core", () => ({ HUB_LABELS: { hub1: "Hub 1", hub2: "Hub 2" }, getProductHubs: (p) => p.hubs || [], NAME_HIGH_CONFIDENCE: 0.85, seedSearchIdentityFrom: vi.fn() }));
vi.mock("../../createProduct/outboxBrowser", () => ({ useSavingProducts: () => m.saving }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => vi.fn() }));
vi.mock("../../components/admin/ProductNameEditor.jsx", () => ({ ProductNameEditor: ({ product }) => <span data-testid="name-editor">{product.name}</span> }));
vi.mock("../../components/admin/PrintedBarcodeCapture", () => ({ default: () => <span data-testid="printed-capture" /> }));
vi.mock("../../components/admin/PriceFlag", () => ({ default: () => null }));
vi.mock("../../components/shared/FindBox", () => ({ default: () => <span data-testid="findbox" />, UploadBox: () => <span data-testid="uploadbox" />, hasBoxTools: (p) => p.productType !== "clothing", boxKindOf: () => "shoe" }));
vi.mock("../../components/shared/IdentityLine.jsx", () => ({ default: ({ emptyText }) => <span data-testid="identity">{emptyText}</span> }));
vi.mock("../../components/stock/BarcodePrint", () => ({ default: () => <span data-testid="barcode-print" /> }));
vi.mock("../../components/stock/InitialDistributionWizard", () => ({ default: () => <span data-testid="wizard" /> }));
vi.mock("../../components/stock/printedBarcodeStore", () => ({ labelIsRedundant: () => false }));
vi.mock("../../components/stock/locations", () => ({ labelFor: (id) => (id === "central" ? "Central" : id), transferTargets: () => [{ id: "central" }, { id: "hub1" }] }));
vi.mock("../../components/SizeTag", () => ({ SizeTag: ({ size }) => <>{size}</> }));
vi.mock("../../device/deviceId", () => ({ getDeviceId: () => "device-test" }));
vi.mock("../../utils/labelIdentity", () => ({ identityFor: () => ({ codes: [], aliases: [] }) }));
vi.mock("../../utils/productCategory", () => ({ isPerfume: (p) => p.category === "Perfume" }));
vi.mock("../../utils/sectionRouting", () => ({ TRIAL_HUB: "hubC", warehouseHubGroups: () => [{ items: [{ id: "hub1", label: "Hub 1" }, { id: "hub2", label: "Hub 2" }, { id: "hubC", label: "Trial" }] }] }));
vi.mock("../../utils/networkStore", () => ({ currentNetwork: () => ({}) }));
vi.mock("../../utils/sizeLabel", () => ({ formatSize: (s) => String(s) }));
vi.mock("../lazy", () => ({ screen: (load, name) => ({ load, name }) }));

import { ProductList, rowMeta } from "./P19-catalogue.jsx";
import { ProductDetail } from "./P19-catalogue-detail.jsx";
import { NameCleanup } from "./P19-catalogue-names.jsx";
import pkg from "../packages/P19-catalogue.js";
import { SCREENS } from "../registry";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };

const SHOE = { id: "p1", name: "Test Runner One", productType: "sneaker", sizes: ["7", "8"], hubs: ["hub1", "hub2"], category: "Footwear" };
const SHIRT = { id: "p2", name: "Test Tee", productType: "clothing", sizes: ["S"], hubs: ["hub2"], category: "Clothing" };

let host, root;
beforeEach(() => {
  document.body.innerHTML = "";
  for (const id of ["nx-sheets", "nx-covers", "nx-menus", "nx-alerts", "nx-toasts"]) { const d = document.createElement("div"); d.id = id; document.body.appendChild(d); }
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  m.nav = { tab: "products", stacks: { products: [{ key: "products.home", params: {}, id: 1 }, { key: "products.list", params: {}, id: 2 }] }, scrollers: new Map(), push: vi.fn(), pop: vi.fn() };
  m.app = { products: [SHOE, SHIRT], isSuperAdmin: true, access: { canOpen: () => true } };
  m.saving = [];
});
afterEach(async () => { await act(async () => { root.unmount(); }); });
const draw = async (el) => { await act(async () => { root.render(el); }); };
const tap = async (sel) => { const n = document.querySelector(sel); expect(n, sel).toBeTruthy(); await act(async () => { n.click(); }); };
const text = () => document.body.textContent;
const buttonWith = (t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t);

describe("the package file", () => {
  it("draws the three screens, adds the two new keys, and has one host per screen", async () => {
    expect(Object.keys(pkg.screens).sort()).toEqual(["products.detail", "products.list", "products.names"]);
    expect(pkg.more["products.detail"]).toMatchObject({ card: "admin", role: "admin" });
    expect(pkg.more["products.names"]).toMatchObject({ card: "ai_studio", role: "ai_studio" });
    expect(SCREENS["products.detail"]).toBeUndefined();   // added only by packages.js, never twice
    for (const k of ["products.list", "products.detail", "products.names"]) expect(pkg.hosts.filter((h) => h.for.test(k)), k).toHaveLength(1);
    // The admin host is shared with P20: its add and distribute screens are held by it too, nothing else.
    for (const k of ["products.add", "products.add.saving", "products.distribute"]) expect(pkg.hosts.filter((h) => h.for.test(k)), k).toHaveLength(1);
    for (const k of Object.keys(SCREENS)) if (!/^products\.(list|add|distribute)/.test(k)) expect(pkg.hosts.some((h) => h.for.test(k)), k).toBe(false);
    expect(pkg.hosts.find((h) => h.for.test("products.add")).Host.name).toBe("AdminHost");
    for (const s of Object.values(pkg.screens)) { const mod = await s.load(); expect(mod[s.name], s.name).toBeTruthy(); }
  });
});

describe("products.list", () => {
  const admin = (over = {}) => ({
    categoryTabs: [["Footwear", "Footwear", 1], ["Clothing", "Clothing", 1], ["Accessories", "Accessories", 0], ["Perfume", "Perfume", 0]],
    typeFilter: "Footwear", setTypeFilter: vi.fn(), productSearch: "", setProductSearch: vi.fn(), filteredProducts: [SHOE],
    styleCodeStats: { exempt: 3, exemptPct: 12, exemptByReason: { "no label": 3 } }, showBrandCheck: false,
    brandCheckCount: 0, pendingCategoryCount: 2, assignCategoryCount: 0, missingPriceCount: 4, ...over,
  });
  it("loads, then lists the category's products with today's row line, and a row opens the product", async () => {
    m.A = null; await draw(<ProductList />);
    expect(document.querySelector("[role=status][aria-label=Loading]")).toBeTruthy();
    m.A = admin(); await draw(<ProductList />);
    expect(text()).toContain("Test Runner One"); expect(text()).toContain("Sneaker · Hub 1, Hub 2 · 2 sizes");
    expect(text()).toContain("2 products"); expect(text()).toContain("3 no-code (12%)");
    await tap("[data-act=open-product]");
    expect(m.nav.push).toHaveBeenCalledWith("products.detail", { productId: "p1" });
  });
  it("Add Product opens P20's screen in one tap, and only for whom it is open", async () => {
    m.A = admin(); await draw(<ProductList />);
    await tap("[data-act=add-product]"); expect(m.nav.push).toHaveBeenCalledWith("products.add");
    m.app = { ...m.app, access: { canOpen: (k) => k !== "products.add" } }; await draw(<ProductList />);
    expect(document.querySelector("[data-act=add-product]")).toBeNull();
  });
  it("the category is chosen from today's buckets, with their counts", async () => {
    m.A = admin(); await draw(<ProductList />);
    await tap("[data-act=category]");
    await act(async () => { buttonWith("Clothing  1").click(); });
    expect(m.A.setTypeFilter).toHaveBeenCalledWith("Clothing");
  });
  it("search goes to the engine; an empty search result says so and offers to clear it", async () => {
    m.A = admin({ productSearch: "zzz", filteredProducts: [] }); await draw(<ProductList />);
    expect(text()).toContain("No products match your search.");
    await act(async () => { buttonWith("Clear Search").click(); });
    expect(m.A.setProductSearch).toHaveBeenCalledWith("");
    m.A = admin({ filteredProducts: [] }); await draw(<ProductList />);
    expect(text()).toContain("No Footwear products yet.");
  });
  it("rowMeta is today's AdminProductRow line", () => {
    expect(rowMeta(SHIRT)).toBe("Clothing · Hub 2 · 1 size");
    expect(rowMeta({ name: "x", hubs: [] })).toBe("Sneaker · — · 0 sizes");
  });
});

describe("products.detail", () => {
  const detail = (over = {}) => ({
    product: SHOE, saveError: null, setSaveError: vi.fn(), isClothing: false, productSizes: ["7", "8"], productHubs: ["hub1", "hub2"], sizeChoices: ["6", "7", "8"],
    galleryView: null, setGalleryView: vi.fn(), photos: [], extras: [], identity: { ready: true, map: {} }, nameExtras: vi.fn(),
    fileRef: { current: null }, photoUploading: false, handlePhotoFile: vi.fn(), removePhoto: vi.fn(), canUndoPhoto: false, undoPhoto: vi.fn(),
    recapture: false, savingPrintedBarcode: false, indexWarning: null, indexCheck: {}, printedCode: null, savePrintedBarcode: vi.fn(), clearPrintedBarcode: vi.fn(),
    isSneakerForBox: true, boxFileRef: { current: null }, boxUploading: false, handleBoxFile: vi.fn(), removeBoxPhoto: vi.fn(), typeBusy: false, setType: vi.fn(),
    toggleSize: vi.fn(), toggleHub: vi.fn(), stockPriceDraft: "", setStockPriceDraft: vi.fn(), retailPriceDraft: "1999", setRetailPriceDraft: vi.fn(), priceSaving: false,
    savePrice: vi.fn(), toggleShoebox: vi.fn(), handleDelete: vi.fn(), activity: "Never sold · 0 orders all-time", recvOpen: false, setRecvOpen: vi.fn(),
    recvQtys: {}, setRecvQtys: vi.fn(), recvLoc: "", setRecvLoc: vi.fn(), prefillDropped: [], recvBusy: false, recvMsg: null, lastReceived: null,
    printOpen: false, setPrintOpen: vi.fn(), distribOpen: false, setDistribOpen: vi.fn(), recvRegistry: {}, doReceive: vi.fn(), ...over,
  });
  it("a product that is gone says so; one still loading shows rows", async () => {
    m.D = null; await draw(<ProductDetail productId="gone" />);
    expect(text()).toContain("This product is no longer here");
    await draw(<ProductDetail productId="p1" />);
    expect(document.querySelector("[aria-label=Loading]")).toBeTruthy();
  });
  it("draws every section of today's page, and each tap calls the engine", async () => {
    m.D = detail(); await draw(<ProductDetail productId="p1" />);
    for (const t of ["Never sold · 0 orders all-time", "Replace Photo", "Box Photo", "Name", "Style Code", "Type", "Available Sizes", "Receive Stock", "Pricing (ZAR)", "Shoebox Option", "Identifiers", "Hubs", "Delete Product"]) expect(text(), t).toContain(t);
    expect(document.querySelector("[data-testid=name-editor]")).toBeTruthy();
    expect(document.querySelector("[data-testid=findbox]")).toBeTruthy();
    expect(document.querySelector("[data-hub=hubC]")).toBeNull();
    expect(document.querySelector("[data-size='7']").getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("[data-size='6']").getAttribute("aria-pressed")).toBe("false");
    await tap("[data-size='6']"); expect(m.D.toggleSize).toHaveBeenCalledWith("6");
    await tap("[data-hub=hub2]"); expect(m.D.toggleHub).toHaveBeenCalledWith("hub2");
    await act(async () => { buttonWith("Clothing").click(); }); expect(m.D.setType).toHaveBeenCalledWith("clothing");
    await tap("[role=switch]"); expect(m.D.toggleShoebox).toHaveBeenCalled();
    await tap("[data-act=delete-product]"); expect(m.D.handleDelete).toHaveBeenCalled();
    expect(buttonWith("Add Box Photo")).toBeTruthy();
    await tap("button[aria-expanded]"); expect(m.D.setRecvOpen).toHaveBeenCalled();
  });
  it("prices save when the field is left, as today", async () => {
    m.D = detail(); await draw(<ProductDetail productId="p1" />);
    const input = document.querySelector("[data-testid=retail-price]");
    await act(async () => { input.focus(); input.blur(); });
    expect(m.D.savePrice).toHaveBeenCalledWith("retailPrice", "1999");
  });
  it("receive: a destination first, quantities per size the product has, then one button", async () => {
    m.D = detail({ recvOpen: true }); await draw(<ProductDetail productId="p1" />);
    expect(buttonWith("Pick a Destination First").disabled).toBe(true);
    expect(text()).toContain("Size 7"); expect(text()).toContain("Size 8"); expect(text()).not.toContain("Size 6");
    m.D = detail({ recvOpen: true, recvLoc: "central", recvMsg: { ok: true, text: "Received 2 sizes into Central." } }); await draw(<ProductDetail productId="p1" />);
    await act(async () => { buttonWith("Receive into Central").click(); });
    expect(m.D.doReceive).toHaveBeenCalled(); expect(text()).toContain("Received 2 sizes into Central.");
  });
  it("clothing: no box photo, no shoebox, and Hub 1 cannot be chosen", async () => {
    m.D = detail({ product: SHIRT, isClothing: true, isSneakerForBox: false, productHubs: ["hub2"], productSizes: ["S"], sizeChoices: ["S", "M"] });
    await draw(<ProductDetail productId="p2" />);
    expect(text()).not.toContain("Box Photo"); expect(text()).not.toContain("Shoebox Option");
    expect(document.querySelector("[data-hub=hub1]").disabled).toBe(true);
    expect(text()).toContain("Clothing cannot be stocked at Hub 1.");
  });
  it("a save that did not land is shown until dismissed", async () => {
    m.D = detail({ saveError: "Could not save the hubs." }); await draw(<ProductDetail productId="p1" />);
    expect(document.querySelector("[data-product-save-error]").textContent).toContain("Could not save the hubs.");
    await tap("[data-product-save-error] button[aria-label=Dismiss]"); expect(m.D.setSaveError).toHaveBeenCalledWith(null);
  });
});

describe("products.names", () => {
  const row = (id, over) => ({ id, current: `Old ${id}`, suggested: `New ${id}`, confidence: 0.9, ...over });
  const names = (over = {}) => ({
    pending: [row("p1"), row("p2", { confidence: 0.5, suggested: "Old p2" })], decidedCount: 4, highCount: 1, runN: 20, setRunN: vi.fn(), runBusy: false, runMsg: null,
    bulkBusy: false, busyId: null, edits: {}, setEdits: vi.fn(), finalName: (r) => r.suggested, approve: vi.fn(), reject: vi.fn(),
    approveAllHigh: vi.fn(), approveAll: vi.fn(), runAI: vi.fn(), ...over,
  });
  it("is the owner's only", async () => {
    m.app = { ...m.app, isSuperAdmin: false }; m.N = names(); await draw(<NameCleanup />);
    expect(text()).toContain("For the Owner Only"); expect(document.querySelector("[data-act=approve-name]")).toBeNull();
  });
  it("lists the suggestions with today's buttons, and each calls the engine", async () => {
    m.N = names(); await draw(<NameCleanup />);
    expect(text()).toContain("2 to review"); expect(text()).toContain("4 already decided (hidden).");
    expect(text()).toContain("90% sure"); expect(text()).toContain("No change suggested.");
    expect(text()).toContain("Approve 1 High-Confidence (85% or More)"); expect(text()).toContain("Approve All (2)");
    await tap("[data-act=approve-name]"); expect(m.N.approve).toHaveBeenCalledWith(m.N.pending[0]);
    await tap("[data-act=reject-name]"); expect(m.N.reject).toHaveBeenCalledWith(m.N.pending[0]);
    await tap("[data-act=approve-high]"); expect(m.N.approveAllHigh).toHaveBeenCalled();
    await tap("[data-act=approve-all]"); expect(m.N.approveAll).toHaveBeenCalled();
    await tap("[data-act=generate-names]"); expect(m.N.runAI).toHaveBeenCalledTimes(1);   // a spy: nothing is run
  });
  it("an edited name goes to the engine; nothing to review says so", async () => {
    m.N = names(); await draw(<NameCleanup />);
    const input = document.querySelector("[data-testid=suggested-name]");
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(input, "Better Name"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(m.N.setEdits).toHaveBeenCalled();
    m.N = names({ pending: [], highCount: 0, runMsg: "Done — 0 suggested, 0 failed (≈ $0.0000)." }); await draw(<NameCleanup />);
    expect(text()).toContain("No Name Suggestions"); expect(text()).toContain("Done — 0 suggested");
  });
});

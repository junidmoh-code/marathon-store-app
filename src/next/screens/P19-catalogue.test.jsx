// P19-catalogue: the three screens draw what their engine returns and call what it gives, nothing else.
// Every engine, store, callable and old part is a fake here: no database, no network, no paid call
// (runAI is a spy and is never the real cleanProductNames). No DOM: react-test-renderer, as the other packages.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ app: null, A: null, D: null, N: null, nav: null, saving: [], issues: null, E: null, nameCall: undefined, copied: [], priceWhy: null, codes: [] }));
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => m.A, useProductDetail: () => m.D, useNameReview: () => m.N, useSaveIssues: () => m.issues }));
vi.mock("../engine", () => ({ useRoot: () => m.app }));
vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => m.nav, useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }));
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../parts/osk.jsx", () => ({ oskWanted: () => false, useOsk: (t, o = {}) => ({ props: { inputMode: o.inputMode }, focus() {}, blur() {}, node: null }) }));
vi.mock("./shared", () => ({ ProductPic: () => null, OrderPic: () => null, Photos: () => null, useGrow: (n) => [n, null] }));
vi.mock("../../engine/core", () => ({ HUB_LABELS: { hub1: "Hub 1", hub2: "Hub 2" }, getProductHubs: (p) => p.hubs || [], NAME_HIGH_CONFIDENCE: 0.85, usePersistedTab: (k, d) => [d, (v) => { m.remembered = [k, v]; }], seedSearchIdentityFrom: () => {}, get setProductNameCall() { return m.nameCall; }, get productBoxApi() { return m.boxApi; } }));
vi.mock("../../createProduct/outboxBrowser", () => ({ useSavingProducts: () => m.saving }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => () => { throw new Error("no server calls in tests"); } }));
vi.mock("../../components/admin/ProductNameEditor.engine.jsx", () => ({ useProductNameEditorEngine: () => m.E }));
vi.mock("../../components/shared/IdentityLine.engine.jsx", () => ({ copyText: async (t) => { m.copied.push(t); return true; }, useIdentityChipEngine: () => ({ state: null, setState: () => {}, timer: { current: null } }) }));
vi.mock("../../components/admin/PriceFlag.engine.jsx", () => ({ usePriceFlagEngine: () => ({ why: m.priceWhy }) }));
vi.mock("../../utils/styleCode", () => ({ formatStyleCodeForDisplay: (c) => c }));
vi.mock("../../components/admin/PrintedBarcodeCapture", () => ({ default: () => <span data-testid="printed-capture" /> }));
vi.mock("./P19-catalogue-box.jsx", () => ({ FindBoxPanel: ({ api }) => <span data-act="find-box" data-api={api ? "yes" : "no"} />, UploadBoxPanel: ({ api }) => <span data-act="upload-box" data-api={api ? "yes" : "no"} />, hasBoxTools: (p) => p.productType !== "clothing", boxKindOf: () => "shoe" }));
vi.mock("../../components/stock/printedBarcodeStore", () => ({ labelIsRedundant: () => false }));
vi.mock("../../components/stock/locations", () => ({ labelFor: (id) => (id === "central" ? "Central" : id), transferTargets: () => [{ id: "central" }, { id: "hub1" }] }));
vi.mock("../../components/SizeTag", () => ({ SizeTag: ({ size }) => <>{size}</> }));
vi.mock("../../device/deviceId", () => ({ getDeviceId: () => "device-test" }));
vi.mock("../../utils/labelIdentity", () => ({ identityFor: () => ({ codes: m.codes, aliases: [] }) }));
vi.mock("../../utils/productCategory", () => ({ isPerfume: (p) => p.category === "Perfume" }));
vi.mock("../../utils/sectionRouting", () => ({ TRIAL_HUB: "hubC", warehouseHubGroups: () => [{ items: [{ id: "hub1", label: "Hub 1" }, { id: "hub2", label: "Hub 2" }, { id: "hubC", label: "Trial" }] }] }));
vi.mock("../../utils/networkStore", () => ({ currentNetwork: () => ({}) }));
vi.mock("../../utils/sizeLabel", () => ({ formatSize: (s) => String(s) }));
vi.mock("../lazy", () => ({ screen: (load, name) => ({ load, name }) }));
// The long list measures the page; here it simply draws every row.
vi.mock("../parts", async (orig) => ({ ...(await orig()), LongList: ({ items, keyOf = (x) => x.id, Row, props = (x) => x, on }) => <>{items.map((x) => <Row key={keyOf(x)} rowKey={keyOf(x)} {...props(x)} on={on} />)}</> }));

const listMod = await import("./P19-catalogue.jsx");
const { ProductList, rowMeta, PASSED, tested } = listMod;
const ALL = ["photo", "box-photo", "name.save", "type", "sizes", "receive", "prices", "shoebox", "printed-barcode", "hubs", "delete", "names-decide", "names-bulk", "names-run"];
const allOn = () => { for (const k of ALL) PASSED[k] = true; };
const detailMod = await import("./P19-catalogue-detail.jsx");
const namesMod = await import("./P19-catalogue-names.jsx");
const pkg = (await import("../packages/P19-catalogue.js")).default;
const { SCREENS } = await import("../registry");
const { ProductDetail } = detailMod, { NameCleanup } = namesMod;

const SHOE = { id: "p1", name: "Test Runner One", productType: "sneaker", sizes: ["7", "8"], hubs: ["hub1", "hub2"], category: "Footwear" };
const SHIRT = { id: "p2", name: "Test Tee", productType: "clothing", sizes: ["S"], hubs: ["hub2"], category: "Clothing" };

const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0, focus() {}, blur() {}, click() {} }) });
let r = null;
async function draw(el) { if (r) await act(async () => { r.unmount(); }); await act(async () => { r = create(el, mock()); }); return r; }
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
const text = () => flat(r.toJSON());
const textOf = (inst) => inst.children.map((c) => (typeof c === "string" ? c : textOf(c))).join("").trim();
const all = (f) => r.root.findAll((x) => typeof x.type === "string" && f(x));
const one = (f, what) => { const l = all(f); expect(l.length, what).toBeGreaterThan(0); return l[0]; };
const by = (k, v) => one((x) => x.props[k] === v, `${k}=${v}`);
const button = (t) => one((x) => x.type === "button" && textOf(x) === t, t);
const press = async (inst) => { await act(async () => { inst.props.onClick(); }); };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.nav = { tab: "products", stacks: { products: [{ key: "products.home", params: {}, id: 1 }, { key: "products.list", params: {}, id: 2 }] }, scrollers: new Map(), push: vi.fn(), pop: vi.fn() };
  m.app = { products: [SHOE, SHIRT], isSuperAdmin: true, access: { canOpen: () => true } };
  m.saving = []; m.issues = null; for (const k of Object.keys(PASSED)) delete PASSED[k]; m.E = null; m.nameCall = undefined; m.copied = []; m.priceWhy = null; m.codes = []; m.boxApi = undefined;
  for (const [k, x] of Object.entries(pkg.more)) SCREENS[k] = SCREENS[k] || x;   // as packages.js does in the app
});
afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; });

describe("the package file", () => {
  it("draws the three screens, adds the two new keys, and the one admin host is shared with P20", async () => {
    expect(Object.keys(pkg.screens).sort()).toEqual(["products.detail", "products.list", "products.names"]);
    expect(pkg.more["products.detail"]).toMatchObject({ card: "admin", role: "admin" });
    expect(pkg.more["products.names"]).toMatchObject({ card: "ai_studio", role: "ai_studio" });
    for (const k of ["products.list", "products.detail", "products.names", "products.add", "products.add.saving", "products.distribute"]) expect(pkg.hosts.filter((h) => h.for.test(k)), k).toHaveLength(1);
    expect(pkg.hosts.find((h) => h.for.test("products.add")).Host.name).toBe("AdminHost");
    expect(pkg.hosts.find((h) => h.for.test("products.detail")).Host.name).toBe("AdminHost");
    for (const k of Object.keys(SCREENS)) if (!/^products\.(home|list|detail|names|add|distribute)/.test(k))   /* home: the host mounts there but starts nothing (P20-add-tabtap.test.jsx) */ expect(pkg.hosts.some((h) => h.for.test(k)), k).toBe(false);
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
    expect(text()).not.toContain("Test Runner One");
    m.A = admin(); await draw(<ProductList />);
    expect(text()).toContain("Test Runner One"); expect(text()).toContain("Sneaker · Hub 1, Hub 2 · 2 sizes");
    expect(text()).toContain("3 no-code (12%)");
    expect(text()).toContain("Add products, set sizes & pricing, and manage the catalogue.");
    await press(by("data-act", "open-product"));
    expect(m.nav.push).toHaveBeenCalledWith("products.detail", { productId: "p1" });
  });
  it("Add Product opens P20's screen in one tap, and only for whom it is open", async () => {
    m.A = admin(); await draw(<ProductList />);
    await press(by("data-act", "add-product")); expect(m.nav.push).toHaveBeenCalledWith("products.add");
    m.app = { ...m.app, access: { canOpen: (k) => k !== "products.add" } }; await draw(<ProductList />);
    expect(all((x) => x.props["data-act"] === "add-product")).toHaveLength(0);
  });
  it("the category is one tap, as today: a wrapping row of today's buckets with their counts", async () => {
    m.A = admin(); await draw(<ProductList />);
    expect(by("data-cat", "Footwear").props["aria-checked"]).toBe(true);
    expect(textOf(by("data-cat", "Clothing"))).toBe("Clothing (1)");
    await press(by("data-cat", "Clothing"));
    expect(m.A.setTypeFilter).toHaveBeenCalledWith("Clothing");
  });
  it("the \"…\" menu: Assign Categories goes to P21's products.categories, only for whom it opens", async () => {
    SCREENS["products.categories"] = SCREENS["products.categories"] || { title: "Categories" };
    m.A = admin({ assignCategoryCount: 5 }); await draw(<ProductList />);
    const menu = () => r.root.find((x) => x.props.label === "Other product lists" && Array.isArray(x.props.items));
    const assign = menu().props.items.find((i) => i && i.key === "assign");
    expect(assign.text).toBe("Assign Categories (5)");
    await act(async () => { assign.onClick(); }); expect(m.nav.push).toHaveBeenCalledWith("products.categories");
    m.app = { ...m.app, access: { canOpen: (k) => k !== "products.categories" } }; await draw(<ProductList />);
    expect(menu().props.items.some((i) => i && i.key === "assign")).toBe(false);
  });
  it("an empty search result says so and offers to clear it; an empty category says so", async () => {
    m.A = admin({ productSearch: "zzz", filteredProducts: [] }); await draw(<ProductList />);
    expect(text()).toContain("No products match your search.");
    await press(button("Clear Search"));
    expect(m.A.setProductSearch).toHaveBeenCalledWith("");
    m.A = admin({ filteredProducts: [] }); await draw(<ProductList />);
    expect(text()).toContain("No Footwear products yet.");
  });
  it("Needs a Person: today's rows from the host's one read, no Open as today; the saving link only while one is on its way", async () => {
    SCREENS["products.add.saving"] = SCREENS["products.add.saving"] || { title: "Still Saving" };
    m.A = admin(); await draw(<ProductList />);
    expect(text()).not.toContain("Needs a Person");
    expect(all((x) => x.props["data-to"] === "products.add.saving")).toHaveLength(0);
    m.saving = [{ key: "k1" }];
    m.issues = [{ productId: "p9", name: "Test Trainer Nine", sku: "TT-9", savedAt: Date.UTC(2026, 0, 1, 8, 5), missing: ["photo", "barcode"] }];
    await draw(<ProductList />);
    expect(text()).toContain("Needs a Person · 1"); expect(text()).toContain("Test Trainer Nine"); expect(text()).toContain("SKU TT-9 · saved ");
    expect(text()).toContain("Saved, but no photo arrived — search for it below and add the photo (the phone that saved it may have been cleared); no barcode — open it from Stock → Barcodes and print a label.");
    expect(all((x) => x.props["data-to"] === "products.add.saving")).toHaveLength(1);
    expect(all((x) => x.props["data-act"] === "issue-open")).toHaveLength(0);   // no Open, as today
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
  it("a product that is gone says so", async () => {
    m.D = null; await draw(<ProductDetail productId="gone" />);
    expect(text()).toContain("This Product Is No Longer Here");
    expect(m.nav.pop).not.toHaveBeenCalled();
  });
  it("as today: when the open product disappears, it goes back by itself, once", async () => {
    m.D = detail(); await draw(<ProductDetail productId="p1" />);
    expect(m.nav.pop).not.toHaveBeenCalled();
    m.app = { ...m.app, products: [SHIRT] };
    await act(async () => { r.update(<ProductDetail productId="p1" />); });
    expect(m.nav.pop).toHaveBeenCalledTimes(1);
    m.app = { ...m.app, products: [SHIRT, { ...SHIRT, id: "p3" }] };
    await act(async () => { r.update(<ProductDetail productId="p1" />); });
    expect(m.nav.pop).toHaveBeenCalledTimes(1);
  });
  it("draws every section of today's page", async () => {
    m.D = detail(); await draw(<ProductDetail productId="p1" />);
    for (const t of ["Never sold · 0 orders all-time", "Replace Photo", "Box Photo", "Name", "Style Code", "Type", "Available Sizes", "Receive Stock", "Pricing (ZAR)", "Shoebox Option", "Identifiers", "Hubs", "Delete Product", "Add Box Photo"]) expect(text(), t).toContain(t);
    expect(text()).toContain("Not ready yet");   // here the fake core has no rename callable
    expect(text()).toContain("2 sizes · 2 hubs");   // today's desktop rail chips (P19-catalogue-more.jsx)
    expect(by("data-act", "find-box").props["data-api"]).toBe("no");
    m.boxApi = { boxFind: () => {} }; await draw(<ProductDetail productId="p1" />);
    expect(by("data-act", "find-box").props["data-api"]).toBe("yes"); expect(by("data-act", "upload-box").props["data-api"]).toBe("yes");
    expect(by("data-act", "find-box").props["data-act"]).toBe("find-box");
    expect(all((x) => x.props["data-hub"] === "hubC")).toHaveLength(0);
    expect(by("data-size", "7").props["aria-pressed"]).toBe(true);
    expect(by("data-size", "6").props["aria-pressed"]).toBe(false);
  });
  it("until its writes are tested, every writing control is off and says so; choosing still works", async () => {
    m.D = detail({ recvOpen: true, recvLoc: "central" }); await draw(<ProductDetail productId="p1" />);
    expect(text()).toContain("Not tested yet");
    expect(by("data-size", "6").props.disabled).toBe(true);
    expect(by("data-act", "delete-product").props.disabled).toBe(true);
    expect(by("data-act", "replace-photo").props.disabled).toBe(true);
    expect(by("data-act", "receive").props.disabled).toBe(true);
    expect(one((x) => x.type === "input" && x.props["data-testid"] === "retail-price", "retail").props.disabled).toBe(true);
    // the old parts that write sit in an inert box
    expect(by("data-type", "clothing").props.disabled).toBe(true);
    expect(by("data-hub", "hub2").props.disabled).toBe(true);
    expect(one((x) => x.props.role === "switch", "shoebox").props.disabled).toBe(true);
    expect(text()).toContain("Size 7"); expect(text()).not.toContain("Size 6");
  });
  it("with writes on, each tap calls the engine", async () => {
    allOn();
    m.D = detail(); await draw(<ProductDetail productId="p1" />);
    expect(text()).not.toContain("Not tested yet");
    await press(by("data-size", "6")); expect(m.D.toggleSize).toHaveBeenCalledWith("6");
    await press(by("data-act", "delete-product")); expect(m.D.handleDelete).toHaveBeenCalled();
    await act(async () => { one((x) => x.type === "input" && x.props["data-testid"] === "retail-price", "retail").props.onBlur({ target: {} }); });
    expect(m.D.savePrice).toHaveBeenCalledWith("retailPrice", "1999");
    m.D = detail({ recvOpen: true, recvLoc: "central", recvMsg: { ok: true, text: "Received 2 sizes into Central." } }); await draw(<ProductDetail productId="p1" />);
    await press(by("data-act", "receive"));
    expect(m.D.doReceive).toHaveBeenCalled(); expect(text()).toContain("Received 2 sizes into Central.");
  });
  it("clothing: no box photo, no shoebox, and the clothing note under the hubs", async () => {
    allOn();
    m.D = detail({ product: SHIRT, isClothing: true, isSneakerForBox: false, productHubs: ["hub2"], productSizes: ["S"], sizeChoices: ["S", "M"] });
    await draw(<ProductDetail productId="p2" />);
    expect(text()).not.toContain("Box Photo"); expect(text()).not.toContain("Shoebox Option");
    expect(text()).toContain("Clothing cannot be stocked at Hub 1.");
  });
  it("the gate: the one write switch (../writes.js); nothing has passed, so every write is off and its handler does nothing", async () => {
    expect(Object.keys(PASSED)).toEqual([]);
    expect(ALL.some((k) => tested(k))).toBe(false);
    expect(tested("delete")).toBe(false);
    m.D = detail(); await draw(<ProductDetail productId="p1" />);
    await act(async () => { by("data-act", "delete-product").props.onClick(); by("data-size", "6").props.onClick(); });   // even when pressed anyway
    expect(m.D.handleDelete).not.toHaveBeenCalled(); expect(m.D.toggleSize).not.toHaveBeenCalled();
  });
  it("rename: today's editor logic (lifted), drawn with rows; Save is off until tested", async () => {
    const E = { editing: false, draft: "Test Runner One", setDraft: vi.fn(), status: null, setStatus: vi.fn(), saving: false, canSave: true, start: vi.fn(), cancel: vi.fn(), save: vi.fn(), message: null, bad: false };
    m.nameCall = () => {}; m.E = E; m.D = detail(); await draw(<ProductDetail productId="p1" />);
    expect(by("data-act", "name-edit").props.disabled).toBe(true);
    allOn(); await draw(<ProductDetail productId="p1" />);
    await press(by("data-act", "name-edit")); expect(E.start).toHaveBeenCalled();
    m.E = { ...E, editing: true, message: "That name is already used by another product.", bad: true }; await draw(<ProductDetail productId="p1" />);
    expect(text()).toContain("That name is already used by another product.");
    await press(by("data-act", "name-save")); expect(m.E.save).toHaveBeenCalled();
    await press(by("data-act", "name-cancel")); expect(m.E.cancel).toHaveBeenCalled();
  });
  it("style code: each code copies (today's copyText); a price that looks wrong says so", async () => {
    m.codes = ["QA1000-100"]; m.priceWhy = "the retail price is above the ceiling"; m.D = detail(); await draw(<ProductDetail productId="p1" />);
    await press(one((x) => x.props["data-copy"] === "QA1000-100", "copy")); expect(m.copied).toEqual(["QA1000-100"]);
    expect(text()).toContain("The retail price is above the ceiling."); expect(text()).toContain("It can’t be approved, posted or put on the website");
  });
  it("after a receive: the first distribution and the labels are the other packages' screens", async () => {
    SCREENS["products.distribute"] = SCREENS["products.distribute"] || { title: "Send First Stock Out" };
    m.D = detail({ distribOpen: true, printOpen: false, lastReceived: { productId: "p1", items: [{ size: "7", added: 2 }] } }); await draw(<ProductDetail productId="p1" />);
    // opened by itself, as today's wizard
    expect(m.D.setDistribOpen).toHaveBeenCalledWith(false); expect(m.D.setPrintOpen).toHaveBeenCalledWith(true);
    expect(m.nav.push).toHaveBeenCalledWith("products.distribute", { productId: "p1", from: "detail" });
    m.D = detail({ printOpen: true, lastReceived: { productId: "p1", items: [{ size: "7", added: 2 }] } }); await draw(<ProductDetail productId="p1" />);
    await press(by("data-act", "print-labels"));
    expect(m.nav.push).toHaveBeenCalledWith("stock.barcodes", { productId: "p1", items: [{ size: "7", added: 2 }] });
  });
  it("a save that did not land is shown until dismissed", async () => {
    m.D = detail({ saveError: "Could not save the hubs." }); await draw(<ProductDetail productId="p1" />);
    const box = by("data-product-save-error", "");
    expect(text()).toContain("Could not save the hubs.");
    await press(box); expect(m.D.setSaveError).toHaveBeenCalledWith(null);
  });
});

describe("products.names", () => {
  const row = (id, over) => ({ id, current: `Old ${id}`, suggested: `New ${id}`, confidence: 0.9, ...over });
  const names = (over = {}) => ({
    pending: [row("p1"), row("p2", { confidence: 0.5, suggested: "Old p2" })], decidedCount: 4, highCount: 1, runN: 20, setRunN: vi.fn(), runBusy: false, runMsg: null,
    bulkBusy: false, busyId: null, edits: {}, setEdits: vi.fn(), finalName: (x) => x.suggested, approve: vi.fn(), reject: vi.fn(),
    approveAllHigh: vi.fn(), approveAll: vi.fn(), runAI: vi.fn(), ...over,
  });
  it("opened by the owner, it is remembered on the phone as today's AI Studio does (tabState:aistudio = names, same helper); not for others", async () => {
    m.remembered = null; m.N = names(); await draw(<NameCleanup />);
    expect(m.remembered).toEqual(["aistudio", "names"]);
    m.remembered = null; m.app = { ...m.app, isSuperAdmin: false }; await draw(<NameCleanup />);
    expect(m.remembered).toBe(null);
  });
  it("is the owner's only", async () => {
    m.app = { ...m.app, isSuperAdmin: false }; m.N = names(); await draw(<NameCleanup />);
    expect(text()).toContain("For the Owner Only"); expect(all((x) => x.props["data-act"] === "approve-name")).toHaveLength(0);
  });
  it("lists the suggestions with today's words; until tested every button is off", async () => {
    m.N = names(); await draw(<NameCleanup />);
    expect(text()).toContain("2 to review"); expect(text()).toContain("4 already decided (hidden).");
    expect(text()).toContain("90% sure"); expect(text()).toContain("No change suggested.");
    expect(text()).toContain("Approve 1 High-Confidence (85% or More)"); expect(text()).toContain("Approve All (2)");
    expect(text()).toContain("Not tested yet");
    for (const a of ["approve-name", "reject-name", "approve-high", "approve-all", "generate-names"]) expect(by("data-act", a).props.disabled, a).toBe(true);
    expect(m.N.runAI).not.toHaveBeenCalled();
  });
  it("with writes on, each button calls the engine (the AI run is a spy)", async () => {
    allOn();
    m.N = names(); await draw(<NameCleanup />);
    await press(by("data-act", "approve-name")); expect(m.N.approve).toHaveBeenCalledWith(m.N.pending[0]);
    await press(by("data-act", "reject-name")); expect(m.N.reject).toHaveBeenCalledWith(m.N.pending[0]);
    await press(by("data-act", "approve-high")); expect(m.N.approveAllHigh).toHaveBeenCalled();
    await press(by("data-act", "approve-all")); expect(m.N.approveAll).toHaveBeenCalled();
    await press(by("data-act", "generate-names")); expect(m.N.runAI).toHaveBeenCalledTimes(1);
  });
  it("nothing to review says so, with the run's message", async () => {
    m.N = names({ pending: [], highCount: 0, runMsg: "Done — 0 suggested, 0 failed." }); await draw(<NameCleanup />);
    expect(text()).toContain("No Name Suggestions"); expect(text()).toContain("Done — 0 suggested");
  });
  it("a long new name is shown whole (wrapping), exactly as Approve saves it, not only in the one-line field", async () => {
    const long = "Northpeak Court (Made-up Long Colourway Name, Size Run 3–12)";
    m.N = names({ pending: [row("p1", { suggested: long })], edits: { p1: `  ${long} II ` }, finalName: (x) => ({ p1: `${long} II` })[x.id] }); await draw(<NameCleanup />);
    const whole = by("data-testid", "new-name-whole");
    expect(textOf(whole)).toBe(`Approve saves: “${long} II”`);
    expect(whole.props.className).not.toMatch(/nx-clip/); expect(whole.props.style).toEqual({ overflowWrap: "anywhere", minWidth: 0 });
  });
});

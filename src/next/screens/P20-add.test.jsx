// P20-add (S145-REDESIGN): the new Add Product hands the same handlers to the same
// old code. Made-up data only; every server callable and database read is a mock,
// nothing leaves this process. No browser here (jsdom is not installed): the
// screens are drawn with react-test-renderer and pressed through their props.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const media = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.window = globalThis.window || {
  innerWidth: 390, innerHeight: 844, location: { hash: "", pathname: "/new.html", assign() {} }, matchMedia: media,
  addEventListener() {}, removeEventListener() {}, requestAnimationFrame: (fn) => fn(), confirm: () => false, alert() {},
};
globalThis.document = globalThis.document || {
  getElementById: () => ({}), querySelector: () => null, querySelectorAll: () => [], activeElement: null, body: {},
  addEventListener() {}, removeEventListener() {}, createElement: () => ({ getContext: () => null }),
};
globalThis.requestAnimationFrame = globalThis.requestAnimationFrame || ((fn) => { fn(); return 0; });
globalThis.cancelAnimationFrame = globalThis.cancelAnimationFrame || (() => {});
vi.mock("react-dom", async (orig) => ({ ...(await orig()), createPortal: (c) => c }));

// ── every way out of this process, shut ──
const calls = [];
const callables = {
  resolveStyleCode: vi.fn(async () => ({ data: { status: "unknown", styleCode: "CT8527-016", normalised: "CT8527016" } })),
  labelAlias: vi.fn(async () => ({ data: {} })),
  readStyleCodeLabel: vi.fn(async () => ({ data: {} })),
  productSaveIssues: vi.fn(async () => ({ data: { issues: [] } })),
  createProduct: vi.fn(async () => ({ data: {} })),
};
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => { calls.push(name); return callables[name] || vi.fn(async () => ({ data: {} })); }, getFunctions: () => ({}) }));
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path: path || "" }), child: (r, p) => ({ path: `${r.path}/${p}` }),
  onValue: (_r, cb) => { cb({ val: () => null, exists: () => false }); return () => {}; },
  get: vi.fn(async () => ({ val: () => null, exists: () => false })), update: vi.fn(async () => {}), set: vi.fn(async () => {}), push: vi.fn(() => ({ key: "k" })),
  runTransaction: vi.fn(async () => ({})), serverTimestamp: () => 0, query: (r) => r, orderByChild: () => null, equalTo: () => null, limitToLast: () => null,
}));
vi.mock("firebase/storage", () => ({ ref: () => ({}), uploadBytes: vi.fn(), uploadBytesResumable: vi.fn(), getDownloadURL: vi.fn(), deleteObject: vi.fn() }));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: () => () => {}, getAuth: () => ({}) }));
vi.mock("../../firebase", () => ({ auth: { currentUser: { uid: "made-up-uid" } }, database: {}, functions: {}, storage: {}, app: {} }));
vi.mock("../../utils/useNetwork", async () => {
  const { SEED_REGISTRY } = await vi.importActual("../../utils/networkRegistry");
  return { useNetwork: () => ({ registry: SEED_REGISTRY, settled: true, error: false }) };
});

// ── the app around the screens ──
// The AdminView engine is P19's host (useAdmin): here a made-up one, every handler a mock.
let H = null, APP = null, NAV = null;
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => H }));
// The one write switch, src/next/writes.js, as it is (nothing passed: off). ON = true is the made-up-data build.
let ON = false;
vi.mock("../writes", async (orig) => { const real = await orig(); return { ...real, writeSwitch: (passed) => { const r = real.writeSwitch(passed); return (job) => ON || r(job); } }; });
vi.mock("../engine", () => ({ useRoot: () => APP, useCopy: () => null, createHost: () => ({ Host: () => null, use: () => null }) }));
vi.mock("../nav", async (orig) => ({ ...(await orig()), useNav: () => NAV, useScreen: () => ({ id: 1, top: true, active: true, canBack: true }) }));

// The handlers the screen gives today's engines, caught on their way in (the engines themselves run as they are).
const GIVEN = { gate: null, dup: null };
vi.mock("../../components/admin/StyleCodeGate.engine.jsx", async (orig) => { const real = await orig(); return { ...real, useStyleCodeGateEngine: (a) => { GIVEN.gate = a; return real.useStyleCodeGateEngine(a); } }; });
vi.mock("../../components/admin/DuplicateSuggestPanel.engine.jsx", async (orig) => { const real = await orig(); return { ...real, useDuplicateSuggestEngine: (a) => { GIVEN.dup = a; return real.useDuplicateSuggestEngine(a); } }; });

const { TAXONOMY_SEED } = await import("../../utils/productTaxonomy.js");
const { AddProduct } = await import("./P20-add.jsx");
const pkg = (await import("../packages/P20-add.js")).default;
await import("../packages");   // the packages add their own screens (P19's products.detail) to the registry, as in the app
const { SCREENS } = await import("../registry");

const form = (over) => ({ name: "", categoryKey: null, hubs: ["hub1"], photoUrl: null, stockPrice: "", retailPrice: "", hasShoeBoxOption: false, sizeRun: [], printedBarcode: null, printedBarcodeAuto: false, ...over });
function makeH(over = {}) {
  const fns = ["setShowAdd", "setCategoryChosen", "setIntake", "setForm", "setRecvQtys", "setRecvLoc", "setReceivePrefill", "setPrintOpen", "setDistribProduct",
    "selectCategory", "toggleHub", "toggleShoebox", "handleImageUpload", "handleGuidedPhoto", "useAutoBarcode", "addProduct", "onFixDraft", "onDraftReceived"];
  return {
    ...Object.fromEntries(fns.map((f) => [f, vi.fn()])),
    showAdd: true, categoryChosen: false, intake: null, form: form(), styleCodeConfig: { enforced: ["sneakers"], ready: true },
    taxonomy: TAXONOMY_SEED, taxonomySource: "live", selectedCat: null, formSizes: [], formOneSize: false, formIsClothing: false, formIsPerfume: false,
    recvQtys: {}, recvLoc: "central", recvRegistry: null, dupLocationIds: [], saving: false, saveAttempted: false, fileInputRef: { current: null },
    distribProduct: null, distribUsesPrintedBarcode: false, printOpen: false, lastReceived: null, addFormBusy: false,
    ...over,
  };
}
const makeNav = () => ({ push: vi.fn(), replace: vi.fn(), pop: vi.fn(), popToRoot: vi.fn(), tab: "products", stacks: { products: [{ key: "products.home", id: 1, params: {} }, { key: "products.add", id: 2, params: {} }] }, scrollers: new Map() });

// A stand-in for the page's elements, for the screens' refs.
const nodeMock = () => ({
  addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, setAttribute() {}, removeAttribute() {}, focus() {}, blur() {}, click() {}, closest: () => null,
  scrollTo() {}, scrollTop: 0, offsetHeight: 0, clientHeight: 0, getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 }),
  setSelectionRange() {}, style: {}, isConnected: true, dispatchEvent() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => false,
});
let root = null;
const draw = async (el) => { await act(async () => { if (root) root.update(el); else root = TestRenderer.create(el, { createNodeMock: nodeMock }); }); };
const textOf = (n) => (typeof n === "string" ? n : (n.children || []).map(textOf).join(""));
const all = (type) => root.root.findAll((n) => n.type === type);
const buttons = () => all("button").map((n) => ({ node: n, disabled: !!n.props.disabled, text: textOf(n).trim(), click: () => n.props.onClick?.({ preventDefault() {}, stopPropagation() {}, currentTarget: nodeMock(), target: nodeMock() }) }));
const btn = (t) => buttons().find((b) => b.text.toLowerCase().includes(t.toLowerCase()));
const press = async (t) => { const b = btn(t); if (!b) throw new Error(`no button “${t}” in: ${buttons().map((x) => x.text).filter(Boolean).join(" | ")}`); await act(async () => { if (!b.disabled) b.click(); }); };
const input = (placeholder) => root.root.find((n) => n.type === "input" && n.props.placeholder === placeholder);
const type = async (el, value) => { await act(async () => { el.props.onChange({ target: { value, selectionStart: value.length }, nativeEvent: { isComposing: false } }); }); };
const text = () => textOf(root.root);
const byData = (k, v) => root.root.find((n) => typeof n.type === "string" && n.props[k] === v);

beforeEach(() => {
  ON = false; root = null; NAV = makeNav(); APP = { products: [], access: { canOpen: () => true } }; calls.length = 0;
  for (const f of Object.values(callables)) f.mockClear();
});
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); root = null; });

describe("package", () => {
  it("draws its three keys, adds the two from PACKAGES.md word for word, and only Share Out has a host of its own (P19's runs AdminView's engine)", () => {
    expect(Object.keys(pkg.screens).sort()).toEqual(["products.add", "products.add.saving", "products.distribute"]);
    expect(pkg.more["products.add.saving"]).toEqual({ title: "Still Saving", job: "New products on their way, and any that need you.", card: "admin", role: "admin" });
    expect(pkg.more["products.distribute"]).toEqual({ title: "Share Out", job: "Send the first stock to the shops and hubs.", card: "admin", role: "admin" });
    expect(pkg.hosts.map((h) => h.for.test("products.distribute"))).toEqual([true]);
    expect(pkg.hosts.some((h) => ["products.add", "products.add.saving", "products.list"].some((k) => h.for.test(k)))).toBe(false);
    expect(SCREENS["products.add"]).toBeTruthy();
  });
});

describe("Add Product · step 1, what is it", () => {
  it("opens the form as the old Add Product button did", async () => {
    H = makeH({ showAdd: false }); await draw(<AddProduct />);
    expect(H.setShowAdd).toHaveBeenCalledWith(true);
  });
  it("Continue waits for a category; Cancel closes it as AdminView does", async () => {
    H = makeH(); await draw(<AddProduct />);
    expect(text()).toContain("Step 1 · What is it?");
    expect(btn("Continue").disabled).toBe(true);
    await press("Cancel");
    expect(H.setShowAdd).toHaveBeenCalledWith(false); expect(H.setCategoryChosen).toHaveBeenCalledWith(false); expect(NAV.pop).toHaveBeenCalled();
  });
  it("says Loading… and stays shut while the style-code settings are not read", async () => {
    H = makeH({ form: form({ categoryKey: "sneakers" }), styleCodeConfig: { enforced: ["sneakers"], ready: false } }); await draw(<AddProduct />);
    expect(btn("Loading…").disabled).toBe(true);
  });
  it("a category with a style code goes to the gate; one without gets the empty intake, as AdminView", async () => {
    H = makeH({ form: form({ categoryKey: "sneakers" }) }); await draw(<AddProduct />);
    expect(text()).toContain("Next: the style code from the inside-tongue label.");
    await press("Continue");
    expect(H.setCategoryChosen).toHaveBeenCalledWith(true); expect(H.setIntake).not.toHaveBeenCalled();
    H = makeH({ form: form({ categoryKey: "perfumes" }) }); await draw(<AddProduct />);
    expect(text()).toContain("No style code needed for this category");
    await press("Continue");
    expect(H.setIntake).toHaveBeenCalledWith({ styleCode: "", styleCodeNormalised: "", exempt: null, suggestedName: "", suggestedBrand: null, suggestedImageUrl: null, model: null });
  });
  it("warns when the category list is the built-in one", async () => {
    H = makeH({ taxonomySource: "fallback" }); await draw(<AddProduct />);
    expect(text()).toContain("Using the built-in category list.");
  });
});

describe("Add Product · the style code gate", () => {
  it("looks the typed code up through the same callable (mocked)", async () => {
    ON = true; H = makeH({ form: form({ categoryKey: "sneakers" }), categoryChosen: true }); await draw(<AddProduct />);
    expect(btn("Continue").disabled).toBe(true);
    await type(input("CT8527-016"), "CT8527-016");
    expect(text()).toContain("Will be saved as CT8527016");
    await press("Continue");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(callables.resolveStyleCode).toHaveBeenCalled();
    expect(calls.every((n) => n in callables)).toBe(true);
  });
  it("the tongue label: this app's button with the kit camera icon, no emoji, data-act read-label, on or off", async () => {
    ON = true; H = makeH({ form: form({ categoryKey: "sneakers" }), categoryChosen: true }); await draw(<AddProduct />);
    const on = byData("data-act", "read-label");
    expect(on.type).toBe("button"); expect(on.props.disabled).toBeFalsy();
    expect(textOf(on)).toBe("Photograph the Tongue Label");
    expect(text()).not.toMatch(/📷|\u{1F4F7}/u);
    expect(on.findAll((n) => n.props && n.props.name === "camera").length).toBeGreaterThan(0);   // kit Icon
    ON = false; root.unmount(); root = null; await draw(<AddProduct />);
    const off = byData("data-act", "read-label");
    expect(textOf(off)).toContain("Not tested yet"); expect(text()).not.toMatch(/📷/u);
  });
  it("no style code: the name must be searched and a reason chosen; the exemption is recorded as StyleCodeGate records it", async () => {
    ON = true; H = makeH({ form: form({ categoryKey: "sneakers" }), categoryChosen: true }); await draw(<AddProduct />);
    await press("This shoe has no style code");
    expect(btn("Add Without a Style Code").disabled).toBe(true);
    expect(text()).toContain("Enter the product name first.");
    await type(input("e.g. Gucci Ace Leather Sneaker"), "Made Up Leather Runner");
    expect(text()).toContain("Run the duplicate search for this name before continuing.");
    await press("Search Existing Products");
    expect(text()).toContain("No existing product matches “Made Up Leather Runner”.");
    expect(text()).toContain("Choose a reason.");
    await press("This shoe has no style code at all");
    await press("Add Without a Style Code");
    const payload = H.setIntake.mock.calls.at(-1)[0];
    expect(payload).toMatchObject({ styleCode: "", styleCodeNormalised: "", styleCodeSource: "manual", labelPhoto: null, suggestedName: "Made Up Leather Runner", suggestedBrand: null, suggestedImageUrl: null, model: null });
    expect(payload.exempt).toMatchObject({ reason: "no_code_exists", by: "made-up-uid" });
    expect(typeof payload.styleCodeFetchedAt).toBe("number");
    expect(H.setForm).toHaveBeenCalled();
  });
});

describe("Add Product · the form", () => {
  const sneaker = (over) => makeH({ categoryChosen: true, intake: { styleCode: "CT8527-016", suggestedImageUrl: null }, selectedCat: TAXONOMY_SEED.cats.sneakers,
    formSizes: TAXONOMY_SEED.cats.sneakers.sizes, ...over });
  it("Save Product stays off until everything is there; and it writes, so it stays off with “Not tested yet” until tested", async () => {
    H = sneaker({ form: form({ categoryKey: "sneakers" }) }); await draw(<AddProduct />);
    expect(text()).toContain("Step 2 of 2"); expect(btn("Save Product").disabled).toBe(true);
    await press("Change"); expect(H.setIntake).toHaveBeenCalledWith(null);
    H = makeH({ categoryChosen: true, intake: { styleCode: "" }, selectedCat: TAXONOMY_SEED.cats.perfumes, formSizes: ["_"], formOneSize: true, formIsPerfume: true,
      form: form({ name: "Made Up Scent", categoryKey: "perfumes", printedBarcode: "6291106065114" }), recvQtys: { _: "2" } });
    await draw(<AddProduct />);
    expect(text()).toContain("2 units →");
    expect(text()).toContain("Not tested yet");
    const save = btn("Save Product"); expect(save.disabled).toBe(true);
    await act(async () => { save.click(); }); expect(H.addProduct).not.toHaveBeenCalled();
  });
  it("a size is tapped, as today, by its text", async () => {
    H = sneaker({ form: form({ name: "Made Up Runner", categoryKey: "sneakers" }) }); await draw(<AddProduct />);
    await act(async () => { byData("data-size", "9").props.onClick(); });
    expect(H.setForm).toHaveBeenCalled(); expect(H.setRecvQtys).toHaveBeenCalled();
    expect(text()).toContain("Only the sizes you select exist on this product");
  });
  it("a perfume asks for the barcode on its box, and the fallback is the same useAutoBarcode", async () => {
    H = makeH({ categoryChosen: true, intake: { styleCode: "" }, selectedCat: TAXONOMY_SEED.cats.perfumes, formSizes: ["_"], formOneSize: true, formIsPerfume: true,
      form: form({ name: "Made Up Scent", categoryKey: "perfumes" }), saveAttempted: true });
    await draw(<AddProduct />);
    expect(text()).toContain("Photograph the barcode on the box — or tap “generate a shop barcode instead” if it will not read.");
    await press("Barcode unreadable — generate a shop barcode instead"); expect(H.useAutoBarcode).toHaveBeenCalled();
  });
  it("after the save it waits where the old screen did, then opens Share Out or the print step when the engine asks", async () => {
    H = sneaker({ form: form({ categoryKey: "sneakers" }) }); await draw(<AddProduct />);
    H = { ...H, showAdd: false }; await draw(<AddProduct />);
    expect(text()).toContain("Saved."); expect(NAV.replace).not.toHaveBeenCalled();
    H = { ...H, printOpen: true, lastReceived: { productId: "p1", productName: "Made Up One", items: [{ size: "9", added: 2 }] } }; await draw(<AddProduct />);
    expect(text()).toContain("9×2"); await press("Not Now"); expect(H.setPrintOpen).toHaveBeenCalledWith(false);
    H = { ...H, printOpen: false, distribProduct: { id: "p1", name: "Made Up One" } }; await draw(<AddProduct />);
    expect(NAV.replace).toHaveBeenCalledWith("products.distribute", { productId: "p1", from: "add" });
    const { productIdOf, productFor } = await import("../hosts/P20-add-distribute.jsx");   // Share Out finds it by that id
    const params = NAV.replace.mock.calls.at(-1)[1]; expect(productFor(productIdOf(params), [], H.distribProduct)).toBe(H.distribProduct);
    await press("Add Another Product"); expect(H.setShowAdd).toHaveBeenCalledWith(true);
  });
});

// Every button that calls a server function or writes: off with "Not tested yet" while its job has not passed,
// its handler refusing too; on in the made-up-data build (ON), calling the same code.
describe("writing buttons, through src/next/writes.js", () => {
  const gate = () => makeH({ form: form({ categoryKey: "sneakers" }), categoryChosen: true });
  const perfume = () => makeH({ categoryChosen: true, intake: { styleCode: "" }, selectedCat: TAXONOMY_SEED.cats.perfumes, formSizes: ["_"], formOneSize: true, formIsPerfume: true,
    form: form({ name: "Made Up Scent", categoryKey: "perfumes", printedBarcode: "6291106065114" }), recvQtys: { _: "1" } });
  const printing = () => makeH({ printOpen: true, lastReceived: { productId: "p1", productName: "Made Up One", items: [{ size: "_", added: 1 }] } });
  it("nothing has passed: every P20-add job is off in the real switch", async () => {
    const { mayWrite } = await import("./P20-add-parts.jsx");
    for (const job of ["add.save", "add.lookup", "add.readlabel", "add.exempt", "print.open"]) expect(mayWrite(job), job).toBe(false);
  });
  it("lookup off: Continue and Enter call no server function; the tongue-label reader is not there", async () => {
    H = gate(); await draw(<AddProduct />);
    await type(input("CT8527-016"), "CT8527-016");
    expect(btn("Continue").disabled).toBe(true); expect(text()).toContain("Not tested yet");
    await act(async () => { btn("Continue").click(); input("CT8527-016").props.onKeyDown({ key: "Enter", nativeEvent: { isComposing: false }, preventDefault() {}, target: { value: "CT8527-016" } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(calls).toEqual([]); expect(callables.resolveStyleCode).not.toHaveBeenCalled();
    expect(root.root.findAll((n) => n.props && n.props.onCode).length).toBe(0);
  });
  it("exemption off: Add Without a Style Code stays off and records nothing", async () => {
    H = gate(); await draw(<AddProduct />);
    await press("This shoe has no style code");
    await type(input("e.g. Gucci Ace Leather Sneaker"), "Made Up Leather Runner");
    await press("Search Existing Products"); await press("This shoe has no style code at all");
    expect(btn("Add Without a Style Code").disabled).toBe(true);
    await act(async () => { btn("Add Without a Style Code").click(); }); expect(H.setIntake).not.toHaveBeenCalled();
  });
  it("save off: Save Product calls nothing; on: the same addProduct", async () => {
    H = perfume(); await draw(<AddProduct />);
    expect(btn("Save Product").disabled).toBe(true);
    await act(async () => { btn("Save Product").click(); }); expect(H.addProduct).not.toHaveBeenCalled();
    ON = true; H = perfume(); await draw(<AddProduct />);
    expect(text()).not.toContain("Not tested yet");
    await press("Save Product"); expect(H.addProduct).toHaveBeenCalledTimes(1);
  });
  it("box barcode photo off while the label reader is off (it reads with readStyleCodeLabel)", async () => {
    H = makeH({ ...perfume(), form: form({ name: "Made Up Scent", categoryKey: "perfumes" }) }); await draw(<AddProduct />);
    expect(byData("data-act", "barcode-photo").props.disabled).toBe(true);
  });
  it("print step: off opens nothing; on opens the print screen with the received items", async () => {
    const { PrintStep } = await import("./P20-add-parts.jsx");
    H = printing(); await draw(<PrintStep H={H} app={APP} />);
    expect(btn("Print Labels").disabled).toBe(true); expect(text()).toContain("Not tested yet");
    await act(async () => { btn("Print Labels").click(); }); expect(H.setPrintOpen).not.toHaveBeenCalled();
    ON = true; await draw(<PrintStep H={H} app={APP} />);
    await press("Print Labels"); expect(H.setPrintOpen).toHaveBeenCalledWith(false);
    expect(NAV.push).toHaveBeenCalledWith("stock.barcodes", { productId: "p1", items: H.lastReceived.items });
  });
});

describe("Add Product · going to a product we already have", () => {
  const between = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`no ${a}…${b}`); return src.slice(i + a.length, j); };
  const lines = (s) => s.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//"));
  it("onPick is today's whole handler (makePickExisting) word for word, but for its window.location.hash line", async () => {
    const fs = await vi.importActual("node:fs");
    const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    const today = lines(between(read("../../engine/adminPickExisting.jsx"), "/*@lift makePickExisting*/", "/*@end makePickExisting*/"));
    const ours = lines(between(read("./P20-add.jsx"), "/*@copy makePickExisting*/", "/*@end makePickExisting*/").replace(/\bH\./g, ""));
    expect(today.some((l) => l.includes("setReceivePrefill({ productId: p.id, loc: recvLoc, qtys: recvQtys, at: serverNowMs() });"))).toBe(true);
    expect(today.filter((l) => !l.includes("window.location.hash"))).toEqual(ours.filter((l) => l !== "open(app, p.id);"));
    expect(today.filter((l) => l.includes("window.location.hash"))).toHaveLength(1);
    expect(ours.filter((l) => l === "open(app, p.id);")).toHaveLength(1);
  });
  it("picking a product carries what was typed (receivePrefill) and opens its page through nav, never by the address", async () => {
    H = makeH({ categoryChosen: true, intake: { styleCode: "" }, selectedCat: TAXONOMY_SEED.cats.perfumes, formSizes: ["_"], formOneSize: true, formIsPerfume: true,
      form: form({ name: "Made Up Scent", categoryKey: "perfumes" }), recvQtys: { _: "2" }, recvLoc: "central" });
    await draw(<AddProduct />);
    const hash = window.location.hash;
    await act(async () => { GIVEN.dup.onPick({}); });
    expect(H.setReceivePrefill).not.toHaveBeenCalled();
    await act(async () => { GIVEN.dup.onPick({ id: "p-made-up-8" }); });
    expect(H.setReceivePrefill).toHaveBeenCalledWith({ productId: "p-made-up-8", loc: "central", qtys: { _: "2" }, at: expect.any(Number) });
    expect(H.setShowAdd).toHaveBeenCalledWith(false); expect(H.setIntake).toHaveBeenCalledWith(null); expect(H.setCategoryChosen).toHaveBeenCalledWith(false);
    expect(NAV.replace).toHaveBeenCalledWith("products.detail", { productId: "p-made-up-8", prefill: null });
    expect(window.location.hash).toBe(hash);
  });
  it("the gate's Add Stock: AdminView's lifted handler closes the form, and the product's page opens through nav", async () => {
    expect(SCREENS["products.detail"]).toBeTruthy();   // P19's package is registered
    H = makeH({ form: form({ categoryKey: "sneakers" }), categoryChosen: true }); await draw(<AddProduct />);
    const hash = window.location.hash;
    await act(async () => { GIVEN.gate.onAddStock("p-made-up-9"); });
    expect(H.setShowAdd).toHaveBeenCalledWith(false); expect(H.setIntake).toHaveBeenCalledWith(null); expect(H.setCategoryChosen).toHaveBeenCalledWith(false);
    expect(NAV.replace).toHaveBeenCalledWith("products.detail", { productId: "p-made-up-9", prefill: null });
    expect(window.location.hash).toBe(hash);
  });
});

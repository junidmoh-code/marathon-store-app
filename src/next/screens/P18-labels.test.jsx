// ─── P18-labels: THE SAME LABELS, BYTE FOR BYTE (S145-REDESIGN) ──────────────
// Made-up products go through today's screens (BarcodeCatalog, BarcodePrint,
// PriceLabels: drawn, tapped as a person would) and through the new screens' own
// button functions (./P18-labels-act.jsx, which the new screens and the host call),
// on the same made-up database. What reaches the print functions must be the same
// arguments, and the TSPL bytes and the system-print page made from them must be
// the same, byte for byte. The database writes (the barcode reservation) must be
// the same too. Nothing is ever sent to a printer: the transports are replaced by
// recorders; the label makers (tsplLabel, labelHtml, tsplPriceLabel, priceLabelHtml)
// are today's, untouched.
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const db = vi.hoisted(() => ({ data: {}, writes: [] }));
const rec = vi.hoisted(() => ({ connect: [], print: [], prices: [] }));
const at = (path) => path.split("/").reduce((o, k) => (o == null ? undefined : o[k]), db.data);
const put = (path, v) => { const ks = path.split("/"); let o = db.data; ks.slice(0, -1).forEach((k) => { o[k] = o[k] && typeof o[k] === "object" ? o[k] : {}; o = o[k]; }); o[ks.at(-1)] = v; };

vi.mock("../../firebase", () => ({ database: { fake: true }, auth: { currentUser: { uid: "u1" } } }));
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path }),
  get: async (r) => { const v = at(r.path); return { val: () => (v === undefined ? null : v), exists: () => v != null }; },
  set: async (r, v) => { db.writes.push(["set", r.path, structuredClone(v)]); put(r.path, structuredClone(v)); },
  runTransaction: async (r, fn) => {
    const cur = at(r.path) ?? null; const next = fn(cur === null ? null : structuredClone(cur));
    if (next === undefined) return { committed: false, snapshot: { val: () => cur } };
    db.writes.push(["transaction", r.path, structuredClone(next)]); put(r.path, structuredClone(next));
    return { committed: true, snapshot: { val: () => next } };
  },
  onValue: () => () => {},
}));
vi.mock("../../utils/serverTime", async (orig) => ({ ...(await orig()), serverNowIso: () => "2026-12-23T08:00:00.000Z", serverNowMs: () => 1798012800000 }));
vi.mock("../../components/stock/useStock", () => ({
  useLocations: () => ({}),
  useStockCells: () => ({ hub1: { p1: { "8": { qty: 3 } }, p2: { M: { qty: 5 } } }, trophy: { p1: { "9": { qty: 0 } } } }),
}));
// The transports only: nothing reaches Bluetooth, USB or the system print dialog.
vi.mock("../../components/stock/printers", async (orig) => ({
  ...(await orig()),
  connectTransport: async (transport) => { rec.connect.push(transport); return { route: "test" }; },
  printLabels: async (args) => { rec.print.push(structuredClone({ ...args })); return { ok: true, printed: args.items.length, routeLabel: "Test" }; },
  printTest: async () => ({ ok: true, diag: "test" }),
}));
vi.mock("../../components/stock/printers/priceLabel", async (orig) => ({
  ...(await orig()),
  printPriceLabels: async (args) => { rec.prices.push(structuredClone(args)); return { ok: true, printed: 1, routeLabel: "Test" }; },
}));
vi.mock("../../components/stock/PrinterStatus", () => ({ default: () => null }));
// The write switch on, as in the made-up build; "the switch is off on the preview" is shown at the end without it.
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));

// Just enough browser (no jsdom in this repo's tests), as oneShopScreens.render.test.jsx.
const store = new Map();
globalThis.window ??= { innerWidth: 400, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
globalThis.localStorage ??= { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.navigator ??= { userAgent: "test" };

const { default: BarcodeCatalog } = await import("../../components/stock/BarcodeCatalog.jsx");
const { default: BarcodePrint } = await import("../../components/stock/BarcodePrint.jsx");
const { default: PriceLabels } = await import("../../components/stock/PriceLabels.jsx");
const { useBarcodeCatalogEngine } = await import("../../components/stock/BarcodeCatalog.engine.jsx");
const { useBarcodePrintEngine } = await import("../../components/stock/BarcodePrint.engine.jsx");
const { usePriceLabelsEngine } = await import("../../components/stock/PriceLabels.engine.jsx");
const A = await import("./P18-labels-act.jsx");
const { tsplLabel } = await import("../../components/stock/printers/xprinter");
const { labelHtml } = await import("../../components/stock/printers/osPrint");
const { tsplPriceLabel, priceLabelHtml, toJob } = await import("../../components/stock/printers/priceLabel");

const PRODUCTS = [
  { id: "p1", name: "Made-up Runner 1", category: "Footwear", sizes: ["8", "9"], retailPrice: 1299 },
  { id: "p2", name: "Made-up \"Tee\" Two", category: "Clothing", sizes: ["M"] },
];
const SEED = { products_meta: { lastBarcode: 41 }, products: { p2: { barcodes: { M: "00000007" } } } };
const enc = new TextEncoder();
const copiesOf = (it) => { const n = Number(it.count); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1; };
// What a USB label printer would be sent (TSPL), and the system-print page: today's makers, unchanged.
const bytesOf = (items) => ({
  tspl: items.filter((it) => it && it.code).map((it) => Array.from(enc.encode(tsplLabel(it, copiesOf(it))))),
  page: labelHtml(items),
});
const priceBytesOf = (lines) => { const jobs = lines.map(toJob); return { tspl: jobs.map((j) => Array.from(enc.encode(tsplPriceLabel(j, j.copies)))), page: priceLabelHtml(jobs) }; };

const settle = async () => { for (let i = 0; i < 25; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const text = (n) => (typeof n === "string" ? n : (n?.children || []).map(text).join(""));
function fresh() {
  db.data = structuredClone(SEED); db.writes = [];
  rec.connect = []; rec.print = []; rec.prices = [];
  store.clear();
}
function Probe({ use, out }) { out.E = use(); return null; }
async function probe(use) { const out = {}; await act(async () => { TestRenderer.create(<Probe use={use} out={out} />); }); return out; }
const run = async (out, f) => { await act(async () => { await f(out.E); }); await settle(); };

// ── Barcodes ──
async function oldCatalog(canMint) {
  fresh();
  let t; await act(async () => { t = TestRenderer.create(<BarcodeCatalog products={PRODUCTS} canMint={canMint} myShop={null} onExit={() => {}} />); });
  const openRow = (name) => act(() => { t.root.findAll((n) => n.type === "div" && typeof n.props.onClick === "function" && text(n).includes(name))[0].props.onClick(); });
  const boxes = () => t.root.findAll((n) => n.type === "input" && n.props.type === "checkbox");
  const counts = () => t.root.findAll((n) => n.type === "input" && n.props.type === "number");
  openRow("Made-up Runner 1");
  act(() => { boxes()[0].props.onChange(); });                               // size 8
  act(() => { counts()[0].props.onChange({ target: { value: "2" } }); });   // 2 copies
  act(() => { boxes()[1].props.onChange(); });                               // size 9
  openRow("Made-up \"Tee\" Two");
  act(() => { boxes()[0].props.onChange(); });                               // size M
  const print = t.root.findAll((n) => n.type === "button" && text(n) === "Print barcodes")[0];
  await act(async () => { await print.props.onClick(); }); await settle();
  const toast = t.root.findAll((n) => n.props && "msg" in n.props)[0]?.props.msg?.text;
  return { connect: rec.connect, print: rec.print, writes: db.writes, toast };
}
async function newCatalog(canMint) {
  fresh();
  const app = { products: PRODUCTS, canMint, myShop: null };
  const out = await probe(() => useBarcodeCatalogEngine(A.catalogArgs(app, () => {})));
  const [p1, p2] = PRODUCTS;
  await run(out, (E) => A.tapSize(E, p1, "8"));
  await run(out, (E) => A.setCopies(E, "p1|8", 2));
  await run(out, (E) => A.tapSize(E, p1, "9"));
  await run(out, (E) => A.tapSize(E, p2, "M"));
  await run(out, (E) => A.printChosen(E));
  return { connect: rec.connect, print: rec.print, writes: db.writes, toast: out.E.toast?.text };
}

describe("Barcodes: the new screen prints what today's prints", () => {
  beforeEach(() => fresh());

  it("canMint (warehouse, admin, owner, barcode grant): same reservation writes, same print call, same bytes", async () => {
    const before = await oldCatalog(true), after = await newCatalog(true);
    expect(before.print).toHaveLength(1);
    expect(before.print[0].items.map((i) => i.code)).toEqual(["00000042", "00000043", "00000007"]);   // two minted, one reused
    expect(after.connect).toEqual(before.connect);
    expect(after.print).toEqual(before.print);
    expect(bytesOf(after.print[0].items)).toEqual(bytesOf(before.print[0].items));
    expect(after.writes).toEqual(before.writes);
    expect(after.toast).toBe(before.toast);
  });

  it("without canMint: reprint only, nothing written, sizes with no code left out with today's message", async () => {
    const before = await oldCatalog(false), after = await newCatalog(false);
    expect(before.writes).toEqual([]);
    expect(before.print[0].items.map((i) => i.code)).toEqual(["00000007"]);
    expect(after.writes).toEqual([]);
    expect(after.print).toEqual(before.print);
    expect(bytesOf(after.print[0].items)).toEqual(bytesOf(before.print[0].items));
    expect(after.toast).toBe(before.toast);
    expect(after.toast).toContain("2 had no code");
  });

  it("passes canMint, products and myShop exactly as App.jsx gives them to <BarcodeCatalog>", () => {
    const app = { products: PRODUCTS, canMint: true, myShop: "trophy", other: 1 }, onExit = () => {};
    expect(A.catalogArgs(app, onExit)).toEqual({ products: PRODUCTS, canMint: true, onExit, myShop: "trophy" });
    expect(A.catalogArgs({ products: PRODUCTS, canMint: false }, onExit).canMint).toBe(false);
  });
});

// ── Wide screens: today's Barcode Studio, with its print tray (take one size out, then print) ──
async function wide(f) {
  const was = globalThis.window.matchMedia;
  globalThis.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  try { return await f(); } finally { globalThis.window.matchMedia = was; }
}
async function oldStudio() {
  fresh();
  let t; await act(async () => { t = TestRenderer.create(<BarcodeCatalog products={PRODUCTS} canMint myShop={null} onExit={() => {}} />); });
  const openCard = (name) => act(() => { t.root.findAll((n) => n.type === "div" && typeof n.props.onClick === "function" && text(n).includes(name) && !text(n).includes("Print tray"))[0].props.onClick(); });
  const boxes = () => t.root.findAll((n) => n.type === "input" && n.props.type === "checkbox");
  openCard("Made-up Runner 1");
  await act(async () => { boxes()[0].props.onChange(); }); await settle();
  await act(async () => { boxes()[1].props.onChange(); }); await settle();
  // the tray line of size 8: its ✕
  const x = t.root.findAll((n) => n.type === "button" && text(n) === "✕" && n.parent && text(n.parent).includes("Size 8"))[0];
  await act(async () => { x.props.onClick({ stopPropagation() {} }); }); await settle();
  const print = t.root.findAll((n) => n.type === "button" && /Print \d+ label/.test(text(n)))[0];
  await act(async () => { await print.props.onClick(); }); await settle();
  return { print: rec.print, writes: db.writes };
}
async function newStudio() {
  fresh();
  const out = await probe(() => useBarcodeCatalogEngine(A.catalogArgs({ products: PRODUCTS, canMint: true, myShop: null }, () => {})));
  const [p1] = PRODUCTS;
  expect(out.E.wide).toBe(true);
  await run(out, (E) => A.tapSize(E, p1, "8"));
  await run(out, (E) => A.tapSize(E, p1, "9"));
  await run(out, (E) => A.removeChosen(E, "p1|8", E.sel["p1|8"]));
  expect(out.E.lastKey).toBe("p1|9");
  await run(out, (E) => A.printChosen(E));
  return { print: rec.print, writes: db.writes };
}
describe("Wide screens: the print tray takes a size out as today's Studio does", () => {
  it("same print call, same bytes, same writes after a size is taken out of the tray", async () => {
    const before = await wide(oldStudio), after = await wide(newStudio);
    expect(before.print[0].items.map((i) => i.size)).toEqual(["9"]);
    expect(after.print).toEqual(before.print);
    expect(bytesOf(after.print[0].items)).toEqual(bytesOf(before.print[0].items));
    expect(after.writes).toEqual(before.writes);
  });
});

// ── The print sheet after stock is added ──
const SHEET_PRODUCT = { id: "p1", name: "Made-up Runner 1", photoUrl: undefined };
const SHEET_ITEMS = [{ size: "8", added: 2 }, { size: "9", added: 0 }];
async function oldSheet() {
  fresh();
  let t; await act(async () => { t = TestRenderer.create(<BarcodePrint product={SHEET_PRODUCT} items={SHEET_ITEMS} onClose={() => {}} />); }); await settle();
  act(() => { t.root.findAll((n) => n.type === "input" && n.props.type === "number")[1].props.onChange({ target: { value: "1" } }); });
  const print = t.root.findAll((n) => n.type === "button" && text(n) === "Print selected")[0];
  await act(async () => { await print.props.onClick(); }); await settle();
  return { print: rec.print, writes: db.writes };
}
async function newSheet() {
  fresh();
  const out = await probe(() => useBarcodePrintEngine(A.printSheetArgs(SHEET_PRODUCT, SHEET_ITEMS, () => {}))); await settle();
  await run(out, (P) => A.setSheetCopies(P, "9", 1));
  await run(out, (P) => A.printSheet(P));
  return { print: rec.print, writes: db.writes };
}
describe("The print sheet: the same reservation on opening, the same labels", () => {
  it("same writes, same print call, same bytes", async () => {
    const before = await oldSheet(), after = await newSheet();
    expect(before.writes.length).toBeGreaterThan(0);
    expect(before.print[0].items.map((i) => [i.code, i.count])).toEqual([["00000042", 2], ["00000043", 1]]);
    expect(after.writes).toEqual(before.writes);
    expect(after.print).toEqual(before.print);
    expect(bytesOf(after.print[0].items)).toEqual(bytesOf(before.print[0].items));
  });
});

// ── Price labels ──
const LINES = [{ id: "a", name: "", price: "", count: "1", on: true }, { id: "b", name: "Made-up Socks", price: "89,50", count: "3", on: true }];
const KEY = "marathon.priceLabels.lines";
async function oldPrices() {
  fresh(); store.set(KEY, JSON.stringify(LINES));
  let t; await act(async () => { t = TestRenderer.create(<PriceLabels onExit={() => {}} />); });
  const inputs = (pred) => t.root.findAll((n) => n.type === "input" && pred(n.props));
  act(() => { inputs((p) => p["aria-label"] === "Product name")[0].props.onChange({ target: { value: "Made-up \"Cap\"" } }); });
  act(() => { inputs((p) => p.inputMode === "decimal")[0].props.onChange({ target: { value: "1299" } }); });
  act(() => { inputs((p) => p.inputMode === "numeric")[0].props.onChange({ target: { value: "2x" } }); });
  const print = t.root.findAll((n) => n.type === "button" && /^Print \d/.test(text(n)))[0];
  await act(async () => { await print.props.onClick(); }); await settle();
  return { prices: rec.prices, kept: store.get(KEY) };
}
async function newPrices() {
  fresh(); store.set(KEY, JSON.stringify(LINES));
  const out = await probe(() => usePriceLabelsEngine(A.priceArgs(() => {})));
  await run(out, (L) => A.editLine(L, "a", { name: "Made-up \"Cap\"" }));
  await run(out, (L) => A.editLine(L, "a", { price: "1299" }));
  await run(out, (L) => A.editLine(L, "a", { count: A.onlyDigits("2x") }));
  await run(out, (L) => A.printPrices(L));
  return { prices: rec.prices, kept: store.get(KEY) };
}
describe("Price labels: the same lines, the same bytes, nothing written to the database", () => {
  it("same printPriceLabels call, same TSPL and system-print page, same lines kept on the device", async () => {
    const before = await oldPrices(), after = await newPrices();
    expect(before.prices).toHaveLength(1);
    expect(after.prices).toEqual(before.prices);
    expect(priceBytesOf(after.prices[0].lines)).toEqual(priceBytesOf(before.prices[0].lines));
    expect(after.kept).toBe(before.kept);
    expect(db.writes).toEqual([]);
  });
});

// ── The switch itself, without the mock: KEYS ONLY turned on the three passed print keys; the rest stay off ──
describe("Write switch: off until a passed same-writes test and review", () => {
  it("on a build without made-up data, only barcodesPrint, barcodesTestPrint and priceLabelsPrint are on", async () => {
    const { writeSwitch } = await vi.importActual("../writes");
    const off = writeSwitch(A.PASSED, false);
    for (const job of ["printSheetOpen", "printSheetPrint", "printerWatch"]) expect(off(job)).toBe(false);
    for (const job of ["barcodesPrint", "barcodesTestPrint", "priceLabelsPrint"]) expect(off(job)).toBe(true);
    expect(Object.keys(A.PASSED).filter((k) => A.PASSED[k] === true).sort()).toEqual(["barcodesPrint", "barcodesTestPrint", "priceLabelsPrint"]);
  });
});

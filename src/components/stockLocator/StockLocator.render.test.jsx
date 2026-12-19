// ─── STOCK LOCATOR — THROUGH THE REAL COMPONENT, AGAINST A FAKED RTDB ─────────
// Mocking approach copied from stock/NetworkTotals.render.test.jsx.
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const cell = (qty) => ({ qty, v: 2, mv: "mv1", lastType: "received", state: "live", updatedAt: "2026-08-01T00:00:00.000Z", updatedBy: "u1" });

const reads = {
  locations: {},
  "stock/central/p1": { 6: cell(2), 7: cell(3) },
  "stock/trophy/p1": { "7_5": cell(1), XXL: cell(4) },       // XXL not declared
  "stock/marathon-pe/p1": { 7: cell(-2) },                    // negative -> shown as none
  "stock/hub1/p1": (() => { const a = []; a[6] = cell(5); return a; })(),
  "stock/central/p2": { S: cell(9) },
};

const writeSpies = {};
for (const name of ["set", "update", "push", "remove", "runTransaction", "setWithPriority", "child"]) {
  writeSpies[name] = vi.fn(() => { throw new Error(`StockLocator called a write API: ${name}`); });
}
const readCalls = [];
// Never cleared: the app keeps ONE live listener per path across screens
// (utils/sharedLiveRead.js), so a later test may reuse an earlier test's listener.
const allReads = [];
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path }),
  get: (r) => { readCalls.push(r.path); allReads.push(r.path); return Promise.resolve({ val: () => reads[r.path] ?? null }); },
  onValue: (r, cb) => { readCalls.push(r.path); allReads.push(r.path); cb({ val: () => reads[r.path] ?? null }); return () => {}; },
  ...writeSpies,
}));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { cb({ uid: "u1" }); return () => {}; } }));
vi.mock("../../firebase", () => ({ database: {}, auth: { currentUser: { uid: "u1" } } }));

const { default: StockLocator } = await import("./StockLocator.jsx");
const { STOCK_LOCATOR_NAME } = await import("./locatorName.js");

const PRODUCTS = [
  { id: "p1", name: "Nike Air Force 1 White", sizes: ["6", "7", "7.5"], barcodes: { _: "00041487" }, retailPrice: 1299 },
  { id: "p2", name: "Adidas Samba OG Black", sizes: ["S"] },
  { id: "p3", name: "Dior Sauvage EDP 100ml", sizes: [] },
];

const textOf = (n) => {
  if (n == null || n === false || n === true) return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  if (n.children !== undefined) return textOf(n.children);
  if (n.props) return textOf(n.props.children);
  return "";
};
const screen = (tree) => textOf(tree.toJSON());
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => {}); };
async function mount() {
  let tree;
  await act(async () => { tree = TestRenderer.create(<StockLocator products={PRODUCTS} onExit={() => {}} />, { createNodeMock: () => ({ focus() {} }) }); });
  await settle();
  return tree;
}
const type = async (tree, q) => {
  const box = tree.root.findAll((n) => n.type === "input")[0];
  await act(async () => { box.props.onChange({ target: { value: q } }); });
  await settle();
};
const hasCls = (n, c) => typeof n.type === "string" && typeof n.props.className === "string" && n.props.className.split(" ").includes(c);
const rows = (tree) => tree.root.findAll((n) => hasCls(n, "sl-row"));
const byClass = (tree, c) => tree.root.findAll((n) => hasCls(n, c));
const rowText = (tree, label) => textOf(rows(tree).find((r) => textOf(r.props.children).includes(label)).props.children);
const rowOf = (tree, label) => rows(tree).find((r) => textOf(r.props.children).includes(label));

beforeEach(() => { readCalls.length = 0; for (const s of Object.values(writeSpies)) s.mockClear(); });

describe("Stock Locator", () => {
  it("shows results when a name is typed", async () => {
    const tree = await mount();
    await type(tree, "air force");
    expect(screen(tree)).toContain("Nike Air Force 1 White");
    expect(screen(tree)).toContain("#41487");
  });

  it("an exact label number renders the product's location rows directly", async () => {
    const tree = await mount();
    await type(tree, "41487");
    expect(rows(tree)).toHaveLength(8);       // 8 locations, no transit (0)
  });

  it("totals match the fixture; undeclared size, half size and array cells counted, negatives not", async () => {
    const tree = await mount();
    await type(tree, "41487");
    // central 5 + trophy 5 + hub1 5 + pe 0
    expect(screen(tree)).toContain("15");
    expect(rowText(tree, "Central")).toMatch(/5$/);
    expect(rowText(tree, "Trophy")).toContain("×4");   // XXL, not in sizes[]
    expect(rowText(tree, "Trophy")).toContain("×1");   // 7_5
    expect(rowText(tree, "Trophy")).toMatch(/5$/);
    expect(rowText(tree, "Hub 1")).toMatch(/5$/);
    expect(screen(tree)).toContain("at 3 locations");
  });

  it("a location with 0 is rendered, muted, not hidden", async () => {
    const tree = await mount();
    await type(tree, "41487");
    const r = rows(tree).find((x) => textOf(x.props.children).includes("Concrete"));
    expect(r).toBeTruthy();
    expect(r.props.className).toContain("sl-zero");
    expect(textOf(r.props.children)).toContain("None");
    expect(textOf(r.props.children)).toMatch(/0$/);
    expect(rowOf(tree, "Marathon PE").props.className).toContain("sl-zero");   // -2 shows as none
  });

  it("every stock read is stock/{loc}/{pid} — never stock or stock/{loc}", async () => {
    const tree = await mount();
    await type(tree, "41487");
    await type(tree, "samba");
    const stock = allReads.filter((p) => p.startsWith("stock"));
    expect(stock.length).toBeGreaterThan(0);
    for (const p of stock) expect(p).toMatch(/^stock\/[^/]+\/[^/]+$/);
    expect(new Set(stock.map((p) => p.split("/")[1]))).toEqual(new Set(["marathon-pe", "trophy", "marathon-pine", "concrete", "hub1", "hub2", "hub3", "central", "in_transit"]));
  });

  it("calls no write function of any kind", async () => {
    const tree = await mount();
    await type(tree, "41487");
    await type(tree, "zzqx");
    for (const [name, spy] of Object.entries(writeSpies)) expect(spy, name).not.toHaveBeenCalled();
  });

  it("never says Where is it, and says Stock Locator", async () => {
    const tree = await mount();
    expect(screen(tree)).toContain("Stock Locator");
    await type(tree, "41487");
    expect(screen(tree)).not.toMatch(/where is it/i);
  });

  it("title, subtitle and Live pill; no Exit button, no Display History", async () => {
    const tree = await mount();
    expect(screen(tree)).toContain(STOCK_LOCATOR_NAME);
    expect(screen(tree)).toContain("Find and track stock across all locations");
    expect(screen(tree)).toContain("Live");
    expect(screen(tree)).not.toContain("Exit");
    await type(tree, "41487");
    expect(screen(tree)).not.toMatch(/display history/i);
  });

  it("round back button: a product shown by its exact code goes back to an empty search, not out", async () => {
    const onExit = vi.fn();
    let tree;
    await act(async () => { tree = TestRenderer.create(<StockLocator products={PRODUCTS} onExit={onExit} />, { createNodeMock: () => ({ focus() {} }) }); });
    await settle();
    await type(tree, "41487");
    expect(rows(tree).length).toBeGreaterThan(0);
    const back = tree.root.findByProps({ "aria-label": "Back" });
    await act(async () => { back.props.onClick(); });
    await settle();
    expect(rows(tree)).toHaveLength(0);
    expect(tree.root.findAll((n) => n.type === "input")[0].props.value).toBe("");
    expect(onExit).not.toHaveBeenCalled();
    await act(async () => { back.props.onClick(); });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  describe("phone keyboard only, results stacked from the bottom (19 Dec)", () => {
    const NIKES = [
      { id: "n1", name: "Nike Air Max 90 White", sizes: ["8"], retailPrice: 1500 },
      { id: "n2", name: "Nike Air Force 1 Low", sizes: ["8"], retailPrice: 1300 },
      { id: "n3", name: "Nike Dunk Low Panda", sizes: ["8"], retailPrice: 1400 },
    ];
    const mountWith = async (products) => {
      let tree;
      await act(async () => { tree = TestRenderer.create(<StockLocator products={products} onExit={() => {}} />, { createNodeMock: () => ({ focus() {}, blur() {} }) }); });
      await settle();
      return tree;
    };
    const names = (tree) => byClass(tree, "sl-rname").map((n) => textOf(n.props.children));

    it("our on-screen keyboard is gone and nothing blocks the phone's own keyboard", async () => {
      const tree = await mount();
      expect(byClass(tree, "sl-osk")).toHaveLength(0);
      expect(screen(tree)).not.toMatch(/\bOpen\b/);
      const box = tree.root.findAll((n) => n.type === "input")[0];
      expect(box.props.inputMode).toBeUndefined();
      expect(box.props.readOnly).toBeUndefined();
      expect(box.props.type).toBe("search");
      expect(box.props.enterKeyHint).toBe("search");
      expect(box.props.autoFocus).toBe(true);
      // the only focus handler just notes that the keyboard is up; it never prevents anything
      const ev = { preventDefault: vi.fn() };
      await act(async () => { box.props.onFocus(ev); });
      expect(ev.preventDefault).not.toHaveBeenCalled();
    });

    it("the search results list is stacked from the bottom: best match is the LOWEST row", async () => {
      const { locatorSearch } = await import("./locatorSearch");
      const tree = await mountWith(NIKES);
      await type(tree, "nike");
      const { items } = locatorSearch(NIKES, "nike");
      expect(items.length).toBe(3);
      expect(names(tree)).toEqual([...items].reverse().map((p) => p.name));
      expect(names(tree).at(-1)).toBe(items[0].name);
    });

    it("the page fills the visible screen for the search step and releases it when a product opens", async () => {
      const tree = await mountWith(NIKES);
      const page = () => tree.root.find((n) => hasCls(n, "sl-page"));
      expect(page().props.className).toContain("sl-fit");
      await type(tree, "nike");
      expect(page().props.className).toContain("sl-fit");
      await act(async () => { byClass(tree, "sl-hit")[0].props.onClick(); });
      await settle();
      expect(page().props.className).not.toContain("sl-fit");
    });

    it("the search step follows the visible viewport (phone keyboard open) and cleans up", async () => {
      const listeners = {};
      const vv = { height: 500, offsetTop: 0, addEventListener: (n, f) => { listeners[n] = f; }, removeEventListener: (n) => { delete listeners[n]; } };
      vi.stubGlobal("window", { visualViewport: vv, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {} });
      try {
        const tree = await mountWith(NIKES);
        const page = () => tree.root.find((n) => hasCls(n, "sl-page"));
        expect(page().props.style.height).toBe(500);
        vv.height = 300; vv.offsetTop = 12;
        await act(async () => { listeners.resize(); });
        expect(page().props.style.height).toBe(300);
        expect(page().props.style.top).toBe(12);
        await act(async () => { tree.unmount(); });
        expect(Object.keys(listeners)).toHaveLength(0);
      } finally { vi.unstubAllGlobals(); }
    });

    it("Recent on the empty screen: most recent is the LOWEST row", async () => {
      const mem = { "marathon.stockLocator.recent": JSON.stringify(["n3", "n1", "n2"]) };
      vi.stubGlobal("window", { localStorage: { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } }, addEventListener() {}, removeEventListener() {} });
      try {
        const tree = await mountWith(NIKES);
        expect(names(tree)).toEqual(["Nike Air Force 1 Low", "Nike Air Max 90 White", "Nike Dunk Low Panda"]);
      } finally { vi.unstubAllGlobals(); }
    });

    it("Enter on the phone keyboard still opens the best match", async () => {
      const { locatorSearch } = await import("./locatorSearch");
      const tree = await mountWith(NIKES);
      await type(tree, "nike");
      const best = locatorSearch(NIKES, "nike").items[0];
      const form = tree.root.find((n) => n.type === "form");
      await act(async () => { form.props.onSubmit({ preventDefault() {} }); });
      await settle();
      expect(screen(tree)).toContain(best.name);
      expect(rows(tree).length).toBeGreaterThan(0);
    });
  });

  it("round back button: from an opened product goes to results, otherwise onExit", async () => {
    const onExit = vi.fn();
    let tree;
    await act(async () => { tree = TestRenderer.create(<StockLocator products={PRODUCTS} onExit={onExit} />, { createNodeMock: () => ({ focus() {} }) }); });
    await settle();
    await type(tree, "air force");
    const hit = byClass(tree, "sl-hit")[0];
    await act(async () => { hit.props.onClick(); });
    await settle();
    expect(rows(tree).length).toBeGreaterThan(0);
    const back = tree.root.findByProps({ "aria-label": "Back" });
    await act(async () => { back.props.onClick(); });
    await settle();
    expect(rows(tree)).toHaveLength(0);
    expect(onExit).not.toHaveBeenCalled();
    await act(async () => { back.props.onClick(); });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("brand text: product.brand wins, else derived from the name", async () => {
    let tree = await mount();
    await type(tree, "41487");
    expect(textOf(byClass(tree, "sl-brand")[0].props.children)).toBe("Nike");
    const withBrand = [{ ...PRODUCTS[0], brand: "Custom Co" }];
    await act(async () => { tree = TestRenderer.create(<StockLocator products={withBrand} onExit={() => {}} />, { createNodeMock: () => ({ focus() {} }) }); });
    await settle();
    await type(tree, "41487");
    expect(textOf(byClass(tree, "sl-brand")[0].props.children)).toBe("Custom Co");
  });

  it("top in-stock row has the warm class; only one", async () => {
    const tree = await mount();
    await type(tree, "41487");
    const tops = rows(tree).filter((r) => r.props.className.includes("sl-top"));
    expect(tops).toHaveLength(1);
    expect(textOf(tops[0].props.children)).toMatch(/^(Central|Trophy|Hub 1)/);
  });

  it("size pill selects, highlights the matching chips, dims the rest and deselects", async () => {
    const tree = await mount();
    await type(tree, "41487");
    expect(byClass(tree, "sl-pill").some((p) => p.props.className.includes("on"))).toBe(false);
    const pills = byClass(tree, "sl-pill");
    const six = pills[0]; // declared order: 6 first
    await act(async () => { six.props.onClick(); });
    expect(byClass(tree, "sl-pill").filter((p) => p.props.className.includes(" on"))).toHaveLength(1);
    const hi = byClass(tree, "sl-chip").filter((c) => hasCls(c, "hi"));
    expect(hi.length).toBeGreaterThan(0);
    for (const c of hi) expect(textOf(c.props.children)).toMatch(/×(2|5)$/); // central 6×2 / hub1 6×5
    expect(byClass(tree, "sl-chip").some((c) => hasCls(c, "dim"))).toBe(true);
    expect(rows(tree).some((r) => r.props.className.includes("sl-nosize"))).toBe(true);
    await act(async () => { byClass(tree, "sl-pill")[0].props.onClick(); });
    expect(byClass(tree, "sl-chip").some((c) => (hasCls(c, "hi") || hasCls(c, "dim")))).toBe(false);
  });
});

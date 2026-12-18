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
const rows = (tree) => tree.root.findAll((n) => n.props && n.props.className === "sl-row");
const rowText = (tree, label) => textOf(rows(tree).find((r) => textOf(r.props.children).includes(label)).props.children);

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
    expect(r.props.style.opacity).toBeLessThan(1);
    expect(textOf(r.props.children)).toContain("None");
    const pe = rows(tree).find((x) => textOf(x.props.children).includes("Marathon PE"));
    expect(pe.props.style.opacity).toBeLessThan(1);   // -2 shows as none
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
});

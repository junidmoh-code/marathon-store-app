// @vitest-environment jsdom
// P09-intake: Introduce Products hands migrateToEngine exactly what today's IntroduceExisting hands it,
// and only an admin gets the button. Made-up stock; the writer itself is a fake that records.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const D = vi.hoisted(() => ({
  products: [{ id: "c1", name: "Tee One", productType: "clothing", sizes: ["S", "M", "L"] }, { id: "c2", name: "Jeans Two", productType: "clothing", sizes: ["30", "32"] }, { id: "s1", name: "Shoe", category: "Footwear", sizes: ["8"] }],
  stock: { "marathon-pe": { c1: { M: { qty: 2 } }, c2: { 30: { qty: 1 } }, s1: { 8: { qty: 1 } } }, hub2: { c1: { L: { qty: 1 } } } },
  targets: { hub1: { other: { M: { target: 1 } } } },
  config: { maxIntentsPerRun: 50 },
  perm: { isSuperAdmin: false, permRecord: { stockRole: "admin" } },
  calls: [],
}));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: null } }));
vi.mock("../../components/stock/useStock", () => ({ useStockCells: () => D.stock, useStockTargets: () => D.targets, useEngineConfig: () => D.config }));
vi.mock("../../utils/useNetwork", () => ({ useNetwork: () => ({ registry: undefined }) }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => D.perm }));
vi.mock("../../components/stock/introduceExistingCore", async (orig) => ({
  ...(await orig()),
  migrateToEngine: async (items, opts) => { D.calls.push([items, opts]); return { done: 1, total: 1, cells: 2, failed: [], batchId: "b1", skippedTaken: 0 }; },
}));
vi.mock("../nav", () => ({ useNav: () => ({ stacks: {}, tab: "stock", scrollers: new Map(), pop() {} }), useScreen: () => ({ id: "t", canBack: false, active: true }) }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../engine", () => ({ useRoot: () => ({ products: D.products, ...D.perm }), createHost: (f) => ({ Host: () => null, use: () => f() }) }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { default: IntroduceExisting } = await import("../../components/stock/IntroduceExisting.jsx");
const { IntroduceProducts } = await import("./P09-intake.jsx");
const tick = () => new Promise((r) => setTimeout(r, 0));
let root, box;
beforeEach(() => { box = document.createElement("div"); document.body.appendChild(box); root = createRoot(box); D.calls = []; });
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; D.perm = { isSuperAdmin: false, permRecord: { stockRole: "admin" } }; });

const draw = async (el) => { await act(async () => { root.render(el); await tick(); }); };
const press = async (el) => { await act(async () => { el.click(); await tick(); await tick(); }); };
const button = (re) => [...document.querySelectorAll("button")].find((b) => re.test(b.textContent));

describe("Introduce Products", () => {
  it("applies with the same list and the same options as today", async () => {
    await draw(<IntroduceExisting products={D.products} />);
    await press(button(/^Introduce 1 products to the engine$/));
    await draw(null); await draw(<IntroduceProducts />);
    await press(document.querySelector("[data-act=introduce]"));
    expect(D.calls).toHaveLength(2);
    const [[oldItems, oldOpts], [newItems, newOpts]] = D.calls;
    expect(newItems).toEqual(oldItems);
    expect(oldItems.map((i) => [i.pid, i.migratable])).toEqual([["c1", true], ["c2", false]]);
    const plain = ({ onProgress, ...o }) => ({ ...o, onProgress: typeof onProgress });
    expect(plain(newOpts)).toEqual(plain(oldOpts));
    expect(document.body.textContent).toContain("1 of 1 products introduced");
  });
  it("shows no button to someone who is not an admin, as today", async () => {
    D.perm = { isSuperAdmin: false, permRecord: { stockRole: "warehouse" } };
    await draw(<IntroduceExisting products={D.products} />);
    expect(button(/^Introduce /)).toBeUndefined();
    await draw(null); await draw(<IntroduceProducts />);
    expect(document.querySelector("[data-act=introduce]")).toBeNull();
    expect(document.body.textContent).toContain("Admin only");
  });
  it("waits while the targets have not answered", async () => {
    const keep = D.targets; D.targets = null;
    await draw(<IntroduceProducts />);
    expect(document.querySelector("[role=status]")).toBeTruthy();
    expect(document.querySelector("[data-act=introduce]")).toBeNull();
    D.targets = keep;
  });
});

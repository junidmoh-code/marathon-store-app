// P09-intake: Introduce Products.
// (a) the logic copied from the guarded IntroduceExisting.jsx is found there unchanged, word for word;
// (b) the new screen hands migrateToEngine exactly what today's screen hands it, and only an admin gets the
//     button. Made-up stock; the writer itself is a fake that records. The browser same-writes job is in
//     scripts/diag/newapp/writes/P09-intake.mjs.
import fs from "node:fs";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draw as drawIt, fakePage } from "./P09-intake-testkit";

const D = vi.hoisted(() => ({
  products: [{ id: "c1", name: "Tee One", productType: "clothing", sizes: ["S", "M", "L"] }, { id: "c2", name: "Jeans Two", productType: "clothing", sizes: ["30", "32"] }, { id: "s1", name: "Shoe", category: "Footwear", sizes: ["8"] }],
  stock: { "marathon-pe": { c1: { M: { qty: 2 } }, c2: { 30: { qty: 1 } }, s1: { 8: { qty: 1 } } }, hub2: { c1: { L: { qty: 1 } } } },
  targets: { hub1: { other: { M: { target: 1 } } } },
  config: { maxIntentsPerRun: 50 },
  networkSettled: true,
  perm: { isSuperAdmin: false, permRecord: { stockRole: "admin" } },
  calls: [],
}));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: null } }));
vi.mock("../../components/stock/useStock", () => ({ useStockCells: () => D.stock, useStockTargets: () => D.targets, useEngineConfig: () => D.config }));
vi.mock("../../utils/useNetwork", () => ({ useNetwork: () => ({ registry: undefined, settled: D.networkSettled }) }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => D.perm }));
vi.mock("../../components/stock/introduceExistingCore", async (orig) => ({
  ...(await orig()),
  migrateToEngine: async (items, opts) => { D.calls.push([items, opts]); return { done: 1, total: 1, cells: 2, failed: [], batchId: "b1", skippedTaken: 0 }; },
}));
vi.mock("../nav", () => ({ useNav: () => ({ stacks: {}, tab: "stock", scrollers: new Map(), pop() {} }), useScreen: () => ({ id: "t", canBack: false, active: true }) }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../parts", () => ({ CurrentAppRow: () => null }));   // its own test: parts/currentapp.test.jsx
// The host runs inside the screen here: the same hook, given today's products.
vi.mock("../engine", () => ({ createHost: (f) => ({ Host: () => null, use: () => f({ app: { products: D.products }, onHeld: () => {} }) }) }));

vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));   // the switch is on here; its off state: P09-intake-off.test.jsx

fakePage();
const { default: IntroduceExisting } = await import("../../components/stock/IntroduceExisting.jsx");
const { IntroduceProducts } = await import("./P09-intake.jsx");
let S = null;
beforeEach(() => { D.calls = []; });
afterEach(async () => { if (S) await S.done(); S = null; D.perm = { isSuperAdmin: false, permRecord: { stockRole: "admin" } }; });
const draw = async (el) => { if (S) await S.done(); S = await drawIt(el); return S; };
const act_ = (p) => S.find((x) => x["data-act"] === p);

describe("the copy from IntroduceExisting.jsx", () => {
  it("is found unchanged, word for word, in the old file", () => {
    const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
    const mine = read("../hosts/P09-intake-introduce.jsx"), old = read("../../components/stock/IntroduceExisting.jsx");
    const m = /\/\*@copy IntroduceExisting\.jsx (\d+)-(\d+)\*\/\n([\s\S]*?)\/\*@end copy\*\//.exec(mine);
    expect(m).toBeTruthy();
    const [, from, to, text] = m;
    expect(text.length).toBeGreaterThan(1000);
    expect(old.split("\n").slice(Number(from) - 1, Number(to)).join("\n") + "\n").toBe(text);
  });
});

describe("Introduce Products", () => {
  it("applies with the same list and the same options as today", async () => {
    await draw(<IntroduceExisting products={D.products} />);
    await S.tap(S.button(/^Introduce 1 products to the engine$/));
    await draw(<IntroduceProducts />);
    await S.tap(act_("introduce"));
    expect(D.calls).toHaveLength(2);
    const [[oldItems, oldOpts], [newItems, newOpts]] = D.calls;
    expect(newItems).toEqual(oldItems);
    expect(oldItems.map((i) => [i.pid, i.migratable])).toEqual([["c1", true], ["c2", false]]);
    const plain = ({ onProgress, ...o }) => ({ ...o, onProgress: typeof onProgress });
    expect(plain(newOpts)).toEqual(plain(oldOpts));
    expect(S.text()).toContain("1 of 1 products introduced");
  });
  it("shows the same preview numbers as today", async () => {
    await draw(<IntroduceExisting products={D.products} />);
    const old = S.text();
    await draw(<IntroduceProducts />);
    const now = S.text();
    for (const bit of ["S1 M2 L2 XL1 XXL1 XXXL1", "50 requests per hourly scan"]) { expect(old).toContain(bit); expect(now).toContain(bit); }
  });
  it("shows no button to someone who is not an admin, as today", async () => {
    D.perm = { isSuperAdmin: false, permRecord: { stockRole: "warehouse" } };
    await draw(<IntroduceExisting products={D.products} />);
    expect(S.button(/^Introduce /)).toBeNull();
    await draw(<IntroduceProducts />);
    expect(act_("introduce")).toBeNull();
    expect(S.text()).toContain("Admin only");
  });
  it("waits while the network has not answered (names and runs would change under it)", async () => {
    D.networkSettled = false;
    await draw(<IntroduceProducts />);
    expect(S.find((p) => p.role === "status")).toBeTruthy();
    expect(act_("introduce")).toBeNull();
    D.networkSettled = true;
  });
  it("waits while the targets have not answered", async () => {
    const keep = D.targets; D.targets = null;
    await draw(<IntroduceProducts />);
    expect(S.find((p) => p.role === "status")).toBeTruthy();
    expect(act_("introduce")).toBeNull();
    D.targets = keep;
  });
});

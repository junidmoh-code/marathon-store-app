// The shelf-hold rule (pickableStock.mjs): a cell that rejected a website pick
// counts for nothing on the website until it moves again — and nothing else changes.
import { describe, it, expect, beforeEach } from "vitest";
import {
  CELL_HOLDS_PATH, PICKABLE_CONFIG_PATH, cellQty, cellStampMs, holdStands, rulesFrom, pickableTree, cellHeld, holdRow, oldSingleSizes, OLD_SINGLE_DEFAULT, SHOP_LOCATIONS, PIPELINE_UNKNOWN, readPipeline,
  readPickableRules, readCellHolds, forgetPickableRules, routableTree, readFootwear, FOOTWEAR_ROUTE_LOCATIONS, OTHER_ROUTE_LOCATIONS, routableFor, forgetCentralOff, CENTRAL_OFF_PATH,
} from "./pickableStock.mjs";
import { routeFor } from "./onlineOrders/routing.mjs";
import { networkTotals } from "./inventory.mjs";
import { desiredFor } from "./inventorySync.mjs";
import { createRequire } from "node:module";

const T = Date.parse("2026-11-24T08:00:00Z");
const cell = (qty, updatedAt) => ({ qty, ...(updatedAt ? { updatedAt: new Date(updatedAt).toISOString() } : {}) });

describe("holdStands", () => {
  it("stands while the cell shows a piece and has not moved since the rejection", () => {
    expect(holdStands({ at: T }, cell(1, T - 864e5))).toBe(true);
    expect(holdStands({ at: T }, cell(3, T))).toBe(true); // a movement in the same millisecond is not AFTER
  });
  it("ends by itself the moment the cell moves (a sale, a delivery, a count)", () => {
    expect(holdStands({ at: T }, cell(1, T + 1))).toBe(false);
  });
  it("hides nothing at an empty cell", () => {
    expect(holdStands({ at: T }, cell(0, T - 1))).toBe(false);
    expect(holdStands({ at: T }, null)).toBe(false);
  });
  it("a cell with no stamp, or a bare number, never moved through the ledger: the hold stands", () => {
    expect(holdStands({ at: T }, { qty: 2 })).toBe(true);
    expect(holdStands({ at: T }, 2)).toBe(true);
    expect(holdStands({ at: T }, { qty: 2, updatedAt: "not a date" })).toBe(true);
  });
  it("a row without a usable time is no hold at all", () => {
    for (const hold of [null, {}, { at: 0 }, { at: "x" }, { at: -5 }]) expect(holdStands(hold, cell(1))).toBe(false);
  });
  it("reads a cell the way networkTotals does", () => {
    expect(cellQty({ qty: -2 })).toBe(0);
    expect(cellQty("3")).toBe(3);
    expect(cellStampMs(cell(1, T))).toBe(T);
    expect(cellStampMs(5)).toBe(null);
  });
});

describe("pickableTree", () => {
  const tree = () => ({
    hub1: { P: { 8: cell(1, T - 20 * 864e5), 9: cell(2, T - 864e5) } },
    hub2: { P: { 8: cell(2, T - 864e5) } },
    central: { P: { 8: cell(4, T - 864e5) }, Q: { 8: cell(7) } },
  });
  const holds = { 8: { hub1: { at: T, kind: "hub_out_of_stock" } } };

  it("empties ONLY the held cell: other sizes, other places and other products are untouched", () => {
    const input = tree();
    const { tree: out, hidden } = pickableTree(input, "P", holds);
    expect(networkTotals(out, "P", ["8", "9"])).toEqual({ 8: 6, 9: 2 });
    expect(networkTotals(input, "P", ["8", "9"])).toEqual({ 8: 7, 9: 2 }); // the input is not mutated
    expect(out.central.Q).toBe(input.central.Q);
    expect(hidden).toEqual([{ loc: "hub1", sizeKey: "8", qty: 1, why: "hub_out_of_stock", at: T }]);
  });
  it("gives the same tree back when nothing is held", () => {
    const input = tree();
    expect(pickableTree(input, "P", null).tree).toBe(input);
    expect(pickableTree(input, "P", { 8: { trophy: { at: T } } }).tree).toBe(input);
    expect(pickableTree(input, "P", { 8: { hub2: { at: T - 2 * 864e5 } } }).tree).toBe(input); // hub2 moved since
  });
  it("the kill switch counts every cell again", () => {
    const input = tree();
    const { tree: out, hidden } = pickableTree(input, "P", holds, rulesFrom({ holdsOff: true }));
    expect(out).toBe(input);
    expect(hidden).toEqual([]);
  });
  it("rulesFrom: on unless switched off explicitly", () => {
    expect(rulesFrom(null).holds).toBe(true);
    expect(rulesFrom({ holdsOff: false }).holds).toBe(true);
    expect(rulesFrom({ holdsOff: "true" }).holds).toBe(true); // only the boolean switches it off
    expect(rulesFrom({ holdsOff: true }).holds).toBe(false);
  });
  it("cellHeld answers the router's one-cell question the same way", () => {
    expect(cellHeld(holds[8], "hub1", cell(1, T - 1))).toBe(true);
    expect(cellHeld(holds[8], "hub1", cell(1, T + 1))).toBe(false);
    expect(cellHeld(holds[8], "hub2", cell(1, T - 1))).toBe(false);
    expect(cellHeld(holds[8], "hub1", cell(1, T - 1), rulesFrom({ holdsOff: true }))).toBe(false);
    expect(cellHeld(null, "hub1", cell(1))).toBe(false);
  });
});

describe("the old single piece with nothing behind it (Junid's rule, 24 Nov 2026 — replaces the 14-day Marathon PE rule)", () => {
  const rule = rulesFrom(null).oldSingle;
  const DAY = 864e5;
  const caught = (tree) => [...oldSingleSizes(tree, "P", rule, T).keys()];
  it("the default is 60 days; the retired 14-day rule is gone whatever the config says", () => {
    expect(rule).toEqual({ days: 60 });
    expect(OLD_SINGLE_DEFAULT.days).toBe(60);
    expect(rulesFrom(null).staleSingle).toBe(null);
    expect(rulesFrom({ staleSingle: { days: 14, locations: ["marathon-pe"] } }).staleSingle).toBe(null);
    expect(SHOP_LOCATIONS).toEqual(["marathon-pe", "trophy", "concrete", "marathon-pine"]);
  });
  it("ALL three: every holder a single piece, each untouched 60 days or more, nothing behind it", () => {
    expect(caught({ "marathon-pe": { P: { M: cell(1, T - 60 * DAY) } } })).toEqual(["M"]);       // 60 days exactly counts ("60 days or more")
    expect(caught({ "marathon-pe": { P: { M: cell(1, T - 60 * DAY + 1) } } })).toEqual([]);
    expect(caught({ "marathon-pe": { P: { M: cell(1, T - 90 * DAY) } }, trophy: { P: { M: cell(1, T - 61 * DAY) } } })).toEqual(["M"]);
  });
  it("one holder that is not a lone old piece keeps the size on sale", () => {
    expect(caught({ "marathon-pe": { P: { M: cell(1, T - 90 * DAY) } }, trophy: { P: { M: cell(1, T - 5 * DAY) } } })).toEqual([]);  // one was touched lately
    expect(caught({ "marathon-pe": { P: { M: cell(1, T - 90 * DAY) } }, trophy: { P: { M: cell(2, T - 90 * DAY) } } })).toEqual([]); // one shows two
    expect(caught({ "marathon-pe": { P: { M: cell(2, T - 90 * DAY) } } })).toEqual([]);
  });
  it("a refill pipeline behind it keeps it on sale: anything at Central, a hub, a stockroom or in transit", () => {
    const pe = { "marathon-pe": { P: { M: cell(1, T - 90 * DAY) } } };
    for (const loc of ["central", "hub1", "hub2", "hub3", "in_transit", "concrete-stockroom"]) {
      expect(caught({ ...pe, [loc]: { P: { M: cell(1, T - 90 * DAY) } } })).toEqual([]);
    }
    // …of THAT size: another size at Central does not help size M.
    expect(caught({ ...pe, central: { P: { L: cell(5, T - 1) } } })).toEqual(["M"]);
    // An empty cell behind it is not a pipeline.
    expect(caught({ ...pe, central: { P: { M: cell(0, T - 1) } } })).toEqual(["M"]);
  });
  it("no stamp is no evidence of age: the piece is counted", () => {
    expect(caught({ "marathon-pe": { P: { M: { qty: 1 } } } })).toEqual([]);
    expect(caught({ "marathon-pe": { P: { M: 1 } } })).toEqual([]);
    expect([...oldSingleSizes({ "marathon-pe": { P: { M: cell(1, T - 90 * DAY) } } }, "P", rule, NaN).keys()]).toEqual([]);
  });
  it("the website does not count it, and counts it again the moment a shelf moves or stock arrives", () => {
    const tree = { "marathon-pe": { P: { M: cell(1, T - 70 * DAY), L: cell(1, T - 70 * DAY) } }, trophy: { P: { M: cell(1, T - 80 * DAY), L: cell(1, T - 2 * DAY) } } };
    const { tree: out, hidden } = pickableTree(tree, "P", null, rulesFrom(null), T);
    expect(networkTotals(out, "P", ["M", "L"])).toEqual({ M: 0, L: 2 });
    expect(hidden).toEqual([
      { loc: "marathon-pe", sizeKey: "M", qty: 1, why: "old_single", at: T - 70 * DAY },
      { loc: "trophy", sizeKey: "M", qty: 1, why: "old_single", at: T - 80 * DAY },
    ]);
    const touched = { ...tree, trophy: { P: { ...tree.trophy.P, M: cell(1, T - 1) } } };
    expect(networkTotals(pickableTree(touched, "P", null, rulesFrom(null), T).tree, "P", ["M", "L"])).toEqual({ M: 2, L: 2 });
    const arrived = { ...tree, central: { P: { M: cell(3, T - 1) } } };
    expect(networkTotals(pickableTree(arrived, "P", null, rulesFrom(null), T).tree, "P", ["M", "L"])).toEqual({ M: 5, L: 2 });
  });
  it("stock in transit or in a stockroom is a pipeline too, though the website never counts it", async () => {
    const tree = { "marathon-pe": { P: { M: cell(1, T - 90 * DAY), L: cell(1, T - 90 * DAY) } } };
    const pipeline = { in_transit: { P: { M: cell(2, T - DAY) } } };
    const { tree: out, hidden } = pickableTree(tree, "P", null, rulesFrom(null), T, pipeline);
    expect(hidden.map((h) => h.sizeKey)).toEqual(["L"]);               // M has a box on its way: it stays on sale
    expect(networkTotals(out, "P", ["M", "L"])).toEqual({ M: 1, L: 0 }); // …and the box itself is not counted
    expect(out.in_transit).toBeUndefined();
    // Unreadable is not "nothing behind it": the rule is left off for the product.
    expect(pickableTree(tree, "P", null, rulesFrom(null), T, PIPELINE_UNKNOWN).hidden).toEqual([]);
    const reads = [];
    const get = async (p) => { reads.push(p); return p.endsWith("in_transit/P") ? { M: cell(1, T) } : null; };
    expect(await readPipeline(get, "P", rulesFrom(null))).toEqual({ in_transit: { P: { M: cell(1, T) } } });
    expect(reads).toEqual(["stock/in_transit/P", "stock/concrete-stockroom/P"]);
    expect(await readPipeline(get, "P", rulesFrom({ oldSingle: { off: true } }))).toBeNull();
    expect(await readPipeline(async () => { throw new Error("down"); }, "P", rulesFrom(null))).toBe(PIPELINE_UNKNOWN);
  });
  it("Junid's switches: off, other days", () => {
    expect(rulesFrom({ oldSingle: { off: true } }).oldSingle).toBe(null);
    expect(rulesFrom({ oldSingle: { days: 30 } }).oldSingle).toEqual({ days: 30 });
    expect(rulesFrom({ oldSingle: { days: 0 } }).oldSingle.days).toBe(60);
    const tree = { "marathon-pe": { P: { M: cell(1, T - 90 * DAY) } } };
    expect(pickableTree(tree, "P", null, rulesFrom({ oldSingle: { off: true } }), T).tree).toBe(tree);
    // The two rules are independent: holds off leaves this rule on.
    expect(pickableTree(tree, "P", null, rulesFrom({ holdsOff: true }), T).hidden).toHaveLength(1);
  });
  it("a held cell is reported as held, not as an old single", () => {
    const tree = { "marathon-pe": { P: { M: cell(1, T - 90 * DAY) } } };
    const { hidden } = pickableTree(tree, "P", { M: { "marathon-pe": { at: T - DAY, kind: "shop_not_found" } } }, rulesFrom(null), T);
    expect(hidden).toEqual([{ loc: "marathon-pe", sizeKey: "M", qty: 1, why: "shop_not_found", at: T - DAY }]);
  });
});

describe("holdRow", () => {
  it("builds the row at its exact path", () => {
    expect(holdRow({ pid: "P", sizeKey: "5_5", loc: "hub1", at: T, kind: "hub_out_of_stock", orderId: 9001, line: 2, qty: 1, by: "u1" }))
      .toEqual({ path: `${CELL_HOLDS_PATH}/P/5_5/hub1`, value: { at: T, kind: "hub_out_of_stock", orderId: "9001", line: 2, qty: 1, by: "u1" } });
  });
  it("refuses a key that could not be a path segment, an unknown kind, or no time", () => {
    const ok = { pid: "P", sizeKey: "8", loc: "hub1", at: T, kind: "shop_not_found", orderId: "1", line: 0 };
    expect(holdRow(ok)).not.toBe(null);
    for (const bad of [{ pid: "a/b" }, { sizeKey: "5.5" }, { sizeKey: "" }, { loc: "hub$1" }, { kind: "because" }, { at: 0 }, { at: NaN }]) expect(holdRow({ ...ok, ...bad })).toBe(null);
  });
});

describe("readers", () => {
  beforeEach(() => forgetPickableRules());
  it("the rules are read from the config node, once a minute", async () => {
    let reads = 0;
    const get = async (p) => { reads += 1; expect(p).toBe(PICKABLE_CONFIG_PATH); return { holdsOff: true }; };
    expect((await readPickableRules(get, 1000)).holds).toBe(false);
    expect((await readPickableRules(get, 30e3)).holds).toBe(false);
    expect(reads).toBe(1);
    await readPickableRules(get, 62e3);
    expect(reads).toBe(2);
  });
  it("an unreadable config or hold node never stops a push: the defaults, and no holds", async () => {
    const boom = async () => { throw new Error("PERMISSION_DENIED"); };
    expect((await readPickableRules(boom, 1)).holds).toBe(true);
    expect(await readCellHolds(boom, "P")).toBe(null);
  });
});

describe("desiredFor — what the website is told", () => {
  beforeEach(() => forgetPickableRules());
  const db = (store) => ({ ref: (path) => ({ get: async () => ({ val: () => path.split("/").reduce((n, p) => (n == null ? undefined : n[p]), store) ?? null }) }) });
  // The S76 sellable step is off here (these pin the shelf holds and routes); it has its own file.
  const store = (extra = {}) => ({
    config: { onlineOrders: { pickable: { sellable: { off: true }, ...(extra.config?.onlineOrders?.pickable || {}) } } },
    shopify_sync: { P: { shopifyProductId: "gid://shopify/Product/1", variants: { 8: { shopifyVariantId: "v8" }, 9: { shopifyVariantId: "v9" } } } },
    stock: { hub1: { P: { 8: cell(1, T - 20 * 864e5), 9: cell(1, T - 864e5) } }, central: { P: { 8: cell(2, T - 864e5) } } },
    ...extra,
    config: { onlineOrders: { pickable: { sellable: { off: true }, ...(extra.config?.onlineOrders?.pickable || {}) } } },
  });
  it("a held cell is not counted, and is named in `hidden`", async () => {
    const r = await desiredFor(db(store({ [CELL_HOLDS_PATH]: { P: { 8: { hub1: { at: T, kind: "shop_not_found" } } } } })), "P", ["hub1", "central"]);
    expect(r.totals).toEqual({ 8: 2, 9: 1 });
    expect(r.hidden).toEqual([{ loc: "hub1", sizeKey: "8", qty: 1, why: "shop_not_found", at: T }]);
  });
  it("a sneaker on a shop floor counts again once it has a route (1 Dec 2026); Hub 1 clothing still does not", async () => {
    const st = store({ products: { P: { category: "Footwear" } } });
    st.stock["marathon-pe"] = { P: { 9: cell(1, T) } };
    const r = await desiredFor(db(st), "P", ["hub1", "central", "marathon-pe"]);
    expect(r.totals).toEqual({ 8: 3, 9: 2 });
    expect(r.hidden.filter((h) => h.why === "unroutable")).toEqual([]);
    forgetPickableRules();
    const tee = store({ products: { P: { category: "Clothing" } } });
    const r2 = await desiredFor(db(tee), "P", ["hub1", "central"]);
    expect(r2.totals).toEqual({ 8: 2, 9: 0 });
  });
  it("no hold, or the switch off: exactly the count as before", async () => {
    expect((await desiredFor(db(store()), "P", ["hub1", "central"])).totals).toEqual({ 8: 3, 9: 1 });
    forgetPickableRules();
    const off = store({ [CELL_HOLDS_PATH]: { P: { 8: { hub1: { at: T } } } }, config: { onlineOrders: { pickable: { holdsOff: true } } } });
    expect((await desiredFor(db(off), "P", ["hub1", "central"])).totals).toEqual({ 8: 3, 9: 1 });
  });
});

describe("routableTree — only shelves a route can pick (30 Nov 2026)", () => {
  const tree = () => ({
    "marathon-pe": { P: { 7: cell(1, T), 8: cell(0, T) } },
    concrete: { P: { 7: cell(2, T) } },
    hub1: { P: { 7: cell(1, T) } },
    hub3: { P: { 8: cell(3, T) } },
    central: { P: { 8: cell(1, T) } },
  });
  it("the route lists are the router's own chains", () => {
    expect(FOOTWEAR_ROUTE_LOCATIONS).toEqual(routeFor(true).map((s) => s.locationId));
    expect(OTHER_ROUTE_LOCATIONS).toEqual(routeFor(false).map((s) => s.locationId));
  });
  it("footwear: every hub and shop counts now that shops have a route (1 Dec 2026); nothing hidden", () => {
    const t = tree();
    const { tree: out, hidden } = routableTree(t, "P", true);
    expect(networkTotals(out, "P", ["7", "8"])).toEqual({ 7: 4, 8: 4 });
    expect(hidden).toEqual([]);
    expect(out).toBe(t);
  });
  it("clothing: Hub 1 and Hub 3 leave the count; shops, Hub 2 and Central stay", () => {
    const { tree: out, hidden } = routableTree(tree(), "P", false);
    expect(networkTotals(out, "P", ["7", "8"])).toEqual({ 7: 3, 8: 1 });
    expect(hidden.map((h) => h.loc)).toEqual(["hub1", "hub3"]);
  });
  it("unknown product kind or the switch off: every shelf counted, the input itself returned", () => {
    const t = tree();
    expect(routableTree(t, "P", null).tree).toBe(t);
    expect(routableTree(t, "P", true, rulesFrom({ unroutableOff: true })).tree).toBe(t);
    expect(rulesFrom(null).routableOnly).toBe(true);
  });
  it("the counts themselves are never changed (a new tree; the cell keeps its stamp)", () => {
    const t = tree();
    const { tree: out } = routableTree(t, "P", true);
    expect(t["marathon-pe"].P[7].qty).toBe(1);
    expect(out["marathon-pe"].P[7].updatedAt).toBe(t["marathon-pe"].P[7].updatedAt);
  });
  it("Central follows the router's switch: centralOff → Central not counted either", async () => {
    const { tree: out } = routableTree(tree(), "P", true, rulesFrom(null), { centralOff: true });
    expect(networkTotals(out, "P", ["7", "8"])).toEqual({ 7: 4, 8: 3 });
    forgetCentralOff();
    const get = async (p) => (p === CENTRAL_OFF_PATH ? true : p.endsWith("category") ? "Footwear" : null);
    const r = await routableFor(get, tree(), "P", rulesFrom(null), (x) => x.category === "Footwear", 1);
    expect(networkTotals(r.tree, "P", ["7", "8"])).toEqual({ 7: 4, 8: 3 });
    forgetCentralOff();
    expect((await routableFor(get, tree(), "P", rulesFrom({ unroutableOff: true }), () => true, 2)).tree).toEqual(tree());
  });
  it("readFootwear: two exact reads; nothing on record or a failed read → null", async () => {
    const isF = (p) => p.categoryKey === "footwear" || p.category === "Footwear";
    const reads = [];
    expect(await readFootwear(async (p) => (reads.push(p), p.endsWith("category") ? "Footwear" : null), "P", isF)).toBe(true);
    expect(reads.sort()).toEqual(["products/P/category", "products/P/categoryKey"]);
    expect(await readFootwear(async () => null, "P", isF)).toBe(null);
    expect(await readFootwear(async () => { throw new Error("x"); }, "P", isF)).toBe(null);
  });
});

describe("the Cloud Function writes the same path and kind (functions cannot import an ES module)", () => {
  it("lib.cjs mirrors CELL_HOLDS_PATH and the shop kind", () => {
    const lib = createRequire(import.meta.url)("../../functions/displayChecks/lib.cjs");
    expect(lib.ONLINE_CELL_HOLDS_PATH).toBe(CELL_HOLDS_PATH);
    expect(holdRow({ pid: "P", sizeKey: "8", loc: "trophy", at: T, kind: lib.SHOP_NOT_FOUND_HOLD, orderId: "1", line: 0 })).not.toBe(null);
  });
});

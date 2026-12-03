// Junid, 3 Dec 2026: a website line waiting on Central is asked at a nearer place that shows the size; a reject goes
// back to Central; the POS Order button chooses the place by hand. Through the real poll tick against the fake RTDB.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { runOrdersPoll } from "./poll.mjs";
import { fakeDb, increment } from "./fakeDb.testutil.mjs";
import { CELL_HOLDS_PATH, forgetPickableRules } from "../pickableStock.mjs";
import { chainKey, backToCentralSkips } from "./chainMove.mjs";
import { nearerKey, mayAskNearer } from "./nearerPlace.mjs";
import { planRepick, repickBlocker } from "./agentRepick.mjs";

let fetchGuard;
beforeEach(() => { forgetPickableRules(); fetchGuard = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("NETWORK IS FORBIDDEN IN TESTS"); }); });
afterEach(() => fetchGuard.mockRestore());

const NOW = Date.parse("2026-11-24T10:00:00Z");
const V = (n) => `gid://shopify/ProductVariant/${n}`;
const P = (n) => `gid://shopify/Product/${n}`;
const FRESH = "2026-11-22T08:00:00.000Z";
const cell = (qty, updatedAt = FRESH) => ({ qty, updatedAt, mv: "seed", v: 1, lastType: "received" });
const world = ({ stock = {}, config = {}, over = {} } = {}) => ({
  online_orders_meta: { goLiveAtMs: NOW - 3600e3 },
  config: { onlineOrders: { enabled: true, ...config }, shipping: { deliveryMode: "door" } },
  products: {
    SNK: { name: "Air Runner", categoryKey: "sneakers", category: "Footwear", sizes: ["8"] },
    TEE: { name: "Club Tee", categoryKey: "tees", category: "Clothing", sizes: ["M"] },
  },
  shopify_sync: {
    _claims: { 111: "SNK", 222: "TEE" },
    SNK: { shopifyProductId: P(111), variants: { 8: { shopifyVariantId: V(1108) } } },
    TEE: { shopifyProductId: P(222), variants: { M: { shopifyVariantId: V(2201) } } },
  },
  stock,
  ...over,
});
const shopifyOrder = (id, number, { tee = false } = {}) => ({
  id: `gid://shopify/Order/${id}`, legacyResourceId: String(id), name: `#${number}`, number,
  createdAt: "2026-11-24T09:30:00Z", updatedAt: "2026-11-24T09:31:00Z", cancelledAt: null,
  displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED", email: "buyer@example.com", phone: null,
  customer: { firstName: "T", lastName: "M", defaultPhoneNumber: { phoneNumber: "+27820000000" } },
  shippingAddress: { name: "T M", address1: "1 Main Rd", city: "Gqeberha", zip: "6001", country: "South Africa" },
  currentSubtotalPriceSet: { shopMoney: { amount: "500.00", currencyCode: "ZAR" } }, currentTotalPriceSet: { shopMoney: { amount: "600.00", currencyCode: "ZAR" } },
  totalShippingPriceSet: { shopMoney: { amount: "100.00" } }, currentTotalTaxSet: { shopMoney: { amount: "0" } },
  lineItems: { nodes: [tee
    ? { id: `gid://shopify/LineItem/${id}1`, title: "Club Tee", variantTitle: "M", quantity: 1, currentQuantity: 1, variant: { id: V(2201), product: { id: P(222) } }, discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: "500.00" } } }
    : { id: `gid://shopify/LineItem/${id}1`, title: "Air Runner", variantTitle: "8", quantity: 1, currentQuantity: 1, variant: { id: V(1108), product: { id: P(111) } }, discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: "500.00" } } }] },
});
const shopify = (orders = []) => async (query) => {
  if (query.includes("orders(")) return { orders: { nodes: orders, pageInfo: { hasNextPage: false } } };
  throw new Error(`unexpected query ${query.slice(0, 40)}`);
};
const logs = [];
const deps = (f, orders = [], at = NOW) => ({
  db: f.db, graphql: shopify(orders), nowMs: async () => at, send: async () => {}, increment, saDate: () => "2026-11-24",
  resolveAssignment: () => null, log: (m) => logs.push(m), courierLog: () => {},
  courier: { getRates: async () => { throw new Error("no courier in this test"); } },
  refRand: (() => { let i = 0; return () => ((i++ * 7) % 24 + 0.5) / 24; })(),
});
const line = (f, id = "9001") => f.read(`online_orders/${id}/lines/0`);


const ENTRY = "displayChecks_active/central/online__9001__0";
const stockOf = (f) => JSON.stringify(f.read("stock"));
/** Order 9001 arrives while only Central shows the pair: the line waits on Central. */
async function waitingOnCentral(f, opts) {
  await runOrdersPoll(deps(f, [shopifyOrder(9001, 2511, opts)]));
  expect(line(f).source).toMatchObject({ locationId: "central", status: "display" });
  expect(f.read("online_reservations/" + (opts?.tee ? "TEE/M" : "SNK/8") + "/9001").locs).toEqual({ central: 1 });
  expect(f.read(ENTRY)).toMatchObject({ status: "open" });
}
const hubRejects = async (f, at = NOW + 60e3) => {
  const code = line(f).source.orderKeys[0];
  await f.db.ref(`orders/${code}`).update({ status: "out_of_stock", outOfStockByUid: "u-alli", outOfStockAt: new Date(at - 30e3).toISOString() });
  await runOrdersPoll(deps(f, [], at));
};
const press = (f, to, over = {}) => f.db.ref(`online_orders/9001/agentRepicks/order_0_${line(f).routeGen || 0}`).set({
  lineIndex: 0, expectPid: line(f).pid, expectSizeKey: line(f).sizeKey, expectStatus: line(f).source.status, expectRouteGen: line(f).routeGen || 0,
  to, by: "order-button", byUser: { uid: "u-yusuf", name: "Yusuf" }, at: NOW, state: "pending", ...over,
});

describe("a line waiting on Central is asked at a nearer place that shows the size", () => {
  it("stock lands at Hub 2: asked there in the same tick; the hold follows to that ONE place; Central's entry is closed; no count moves", async () => {
    const f = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } } }));
    await waitingOnCentral(f);
    await f.db.ref("stock/hub2/SNK/8").set(cell(2));
    const before = stockOf(f);
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    const l = line(f);
    expect(l.source).toMatchObject({ locationId: "hub2", status: "pick", movedFrom: "central" });
    expect(l.nearerAsk).toMatchObject({ from: "central", to: "hub2", by: "nearer", gen: 1 });
    expect(l.failedPlaces ?? null).toBeNull(); // Central did not fail the line
    expect(f.read(`orders/${l.source.orderKeys[0]}`)).toMatchObject({ hub: "hub2", channel: "online", status: "incoming" });
    // Blocked from sale ONLY at the place being asked.
    expect(f.read("online_reservations/SNK/8/9001").locs).toEqual({ hub2: 1 });
    expect(f.read(ENTRY)).toMatchObject({ status: "completed", result: "cancelled" });
    expect(f.read(`online_orders/9001/agentRepicks/${nearerKey(0, 0)}`)).toMatchObject({ by: "nearer", state: "ordered", routedTo: "hub2" });
    expect(l.repick.cancelledAt).toBeGreaterThan(0);
    expect(stockOf(f)).toBe(before);
    expect(f.read("stock_movements") ?? null).toBeNull();
    expect(f.writes.map(([, p]) => String(p).split("/")[0]).filter((p) => /refill|restock/.test(p))).toEqual([]);
  });

  it("the nearest first: the chain's own order (Hub 1 before Hub 3 for a sneaker; Marathon PE before Hub 2 for a tee)", async () => {
    const f = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } } }));
    await waitingOnCentral(f);
    await f.db.ref("stock/hub3/SNK/8").set(cell(2));
    await f.db.ref("stock/hub1/SNK/8").set(cell(2));
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    expect(line(f).source).toMatchObject({ locationId: "hub1", status: "pick" });

    const g = fakeDb(world({ stock: { central: { TEE: { M: cell(4) } } }, config: { displayChecks: undefined } }));
    await runOrdersPoll(deps(g, [shopifyOrder(9001, 2511, { tee: true })]));
    expect(line(g).source).toMatchObject({ locationId: "central", status: "display" });
    await g.db.ref("stock/hub2/TEE/M").set(cell(2));
    await runOrdersPoll(deps(g, [], NOW + 60e3));
    expect(line(g).source).toMatchObject({ locationId: "hub2", status: "pick" });
  });

  it("the place asked REJECTS: the line goes straight back to Central, not on to another shelf, and is not asked away again", async () => {
    const f = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } } }));
    await waitingOnCentral(f);
    await f.db.ref("stock/hub2/SNK/8").set(cell(2));
    await f.db.ref("stock/hub3/SNK/8").set(cell(2));
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    expect(line(f).source.locationId).toBe("hub2");
    await hubRejects(f, NOW + 120e3);
    const l = line(f);
    expect(l.source).toMatchObject({ locationId: "central", status: "display" });
    expect(l.failedPlaces).toHaveProperty("hub2");
    expect(f.read("online_reservations/SNK/8/9001").locs).toEqual({ central: 1 });
    expect(f.read(`online_orders/9001/agentRepicks/${chainKey(0, 1)}`)).toMatchObject({ by: "chain", state: "ordered", routedTo: "central" });
    expect(f.read(`online_orders/9001/agentRepicks/${chainKey(0, 1)}`).exclude).toEqual(expect.arrayContaining(["hub2", "hub3", "hub1", "marathon-pe"]));
    // Hub 3 still shows two: the poller does not send the line round again.
    await runOrdersPoll(deps(f, [], NOW + 180e3));
    await runOrdersPoll(deps(f, [], NOW + 240e3));
    expect(line(f).source).toMatchObject({ locationId: "central", status: "display" });
    expect(line(f).routeGen).toBe(2);
    expect(f.read("stock/central/SNK/8/qty")).toBe(4);
  });

  it("a shelf that already rejected this line and has not moved is not asked again by itself (order 2511, Hub 2)", async () => {
    const f = fakeDb(world({ stock: { hub2: { SNK: { 8: cell(2) } }, central: { SNK: { 8: cell(4) } } } }));
    await runOrdersPoll(deps(f, [shopifyOrder(9001, 2511)]));
    expect(line(f).source.locationId).toBe("hub2");
    await hubRejects(f);
    expect(line(f).source).toMatchObject({ locationId: "central", status: "display" });
    expect(f.read("stock/hub2/SNK/8/qty")).toBe(2); // still shows two
    const gen = line(f).routeGen;
    await runOrdersPoll(deps(f, [], NOW + 180e3));
    expect(line(f).routeGen).toBe(gen);
    expect(line(f).source.locationId).toBe("central");
    expect(f.read(`online_orders/9001/agentRepicks/${nearerKey(0, gen)}`) ?? null).toBeNull();
  });

  it("that shelf gets a delivery after its rejection: new stock, asked there once; a second reject and it stays with Central", async () => {
    const f = fakeDb(world({ stock: { hub2: { SNK: { 8: cell(2) } }, central: { SNK: { 8: cell(4) } } } }));
    await runOrdersPoll(deps(f, [shopifyOrder(9001, 2511)]));
    await hubRejects(f);
    expect(line(f).source.locationId).toBe("central");
    await f.db.ref("stock/hub2/SNK/8").set(cell(5, new Date(NOW + 120e3).toISOString()));
    await runOrdersPoll(deps(f, [], NOW + 180e3));
    expect(line(f).source).toMatchObject({ locationId: "hub2", status: "pick" });
    await hubRejects(f, NOW + 240e3);
    expect(line(f).source.locationId).toBe("central");
    await f.db.ref("stock/hub2/SNK/8").set(cell(6, new Date(NOW + 300e3).toISOString()));
    await f.db.ref("stock/hub3/SNK/8").set(cell(6, new Date(NOW + 300e3).toISOString()));
    const gen = line(f).routeGen;
    await runOrdersPoll(deps(f, [], NOW + 360e3));
    expect(line(f)).toMatchObject({ routeGen: gen, source: { locationId: "central", status: "display" } });
  });

  it("nothing nearer shows it: nothing is written; another website order's hold on the only pair counts as not there", async () => {
    const f = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } } }));
    await waitingOnCentral(f);
    await f.db.ref("stock/hub2/SNK/8").set(cell(1));
    await f.db.ref("online_reservations/SNK/8/8000").set({ qty: 1, ref: "#2400", locs: { hub2: 1 } });
    const n = f.writes.length;
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    expect(line(f).source.locationId).toBe("central");
    expect(f.read("online_orders/9001/agentRepicks") ?? null).toBeNull();
    expect(f.writes.slice(n).filter(([, p]) => /agentRepicks|^orders\//.test(String(p)))).toEqual([]);
  });

  it("Central already tapped Found (handed, or its entry just closed): the line stays with Central", async () => {
    const f = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } } }));
    await waitingOnCentral(f);
    await f.db.ref("stock/hub2/SNK/8").set(cell(2));
    await f.db.ref(ENTRY).update({ status: "completed", result: "found", completedAt: NOW + 30e3 });
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    expect(line(f).source.locationId).toBe("central");
    expect(line(f).nearerAsk ?? null).toBeNull();
    expect(f.read("online_reservations/SNK/8/9001").locs).toEqual({ central: 1 });
    expect(f.read(ENTRY)).toMatchObject({ status: "completed", result: "found" });
    expect(Object.values(f.read("orders") || {}).filter((o) => o.channel === "online")).toEqual([]);
    // Not asked again tick after tick (architect review 3).
    const n = f.writes.length;
    await runOrdersPoll(deps(f, [], NOW + 120e3));
    expect(f.writes.slice(n).filter(([, p]) => /agentRepicks/.test(String(p)))).toEqual([]);
  });

  it("the move is refused after Central's entry was taken (the order is claimed for packing in between): the entry is open again", async () => {
    const f = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } } }));
    await waitingOnCentral(f);
    await f.db.ref("stock/hub2/SNK/8").set(cell(2));
    await press(f, "hub2");
    // The claim lands between the request being read and the line's transaction.
    const realRef = f.db.ref.bind(f.db);
    let armed = true;
    f.db.ref = (p) => {
      const r = realRef(p);
      if (armed && p === ENTRY) { const t = r.transaction.bind(r); r.transaction = async (fn) => { const out = await t(fn); if (armed) { armed = false; await realRef("online_orders/9001/packClaim").set({ by: "u1", at: NOW }); } return out; }; }
      return r;
    };
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    f.db.ref = realRef;
    expect(line(f).source).toMatchObject({ locationId: "central", status: "display" });
    expect(f.read("online_orders/9001/agentRepicks/order_0_0")).toMatchObject({ state: "refused" });
    expect(f.read(ENTRY).status).toBe("open");
    expect(f.read(ENTRY).movedRid ?? null).toBeNull();
    expect(f.read("online_reservations/SNK/8/9001").locs).toEqual({ central: 1 });
  });

  it("being packed, or the switch off: left alone", async () => {
    const f = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } }, config: { routing: { nearerOff: true } } }));
    await waitingOnCentral(f);
    await f.db.ref("stock/hub2/SNK/8").set(cell(2));
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    expect(line(f).source.locationId).toBe("central");
    const g = fakeDb(world({ stock: { central: { SNK: { 8: cell(4) } } } }));
    await waitingOnCentral(g);
    await g.db.ref("stock/hub2/SNK/8").set(cell(2));
    await g.db.ref("online_orders/9001/packClaim").set({ by: "u1", at: NOW });
    await runOrdersPoll(deps(g, [], NOW + 60e3));
    expect(line(g).source.locationId).toBe("central");
  });
});

describe("the POS Order button: Junid or Yusuf choose the place by hand", () => {
  it("Hub 2 chosen for a line waiting on Central, although Hub 2 rejected it before: asked at Hub 2, held only there; a reject goes back to Central", async () => {
    const f = fakeDb(world({ stock: { hub2: { SNK: { 8: cell(2) } }, hub3: { SNK: { 8: cell(2) } }, central: { SNK: { 8: cell(4) } } } }));
    await runOrdersPoll(deps(f, [shopifyOrder(9001, 2511)]));
    await hubRejects(f);
    // The chain went to Hub 3 (it shows two); put the line on Central for the case under test.
    if (line(f).source.locationId === "hub3") await hubRejects(f, NOW + 120e3);
    expect(line(f).source).toMatchObject({ locationId: "central", status: "display" });
    const before = stockOf(f);
    await press(f, "hub2");
    await runOrdersPoll(deps(f, [], NOW + 300e3));
    const l = line(f);
    expect(l.source).toMatchObject({ locationId: "hub2", status: "pick", why: "chosen by Yusuf on the POS" });
    expect(l.nearerAsk).toMatchObject({ from: "central", to: "hub2", by: "order-button", byUser: { uid: "u-yusuf", name: "Yusuf" } });
    expect(f.read("online_reservations/SNK/8/9001").locs).toEqual({ hub2: 1 });
    expect(stockOf(f)).toBe(before);
    await hubRejects(f, NOW + 420e3);
    expect(line(f).source).toMatchObject({ locationId: "central", status: "display" });
  });

  it("the place chosen shows none free: not in stock, the line stays where it was; a place off the line's chain is refused", async () => {
    const f = fakeDb(world({ stock: { central: { TEE: { M: cell(4) } } } }));
    await waitingOnCentral(f, { tee: true });
    await press(f, "hub2");
    await runOrdersPoll(deps(f, [], NOW + 60e3));
    expect(f.read("online_orders/9001/agentRepicks/order_0_0")).toMatchObject({ state: "not_in_stock" });
    expect(line(f).source.locationId).toBe("central");
    expect(f.read(ENTRY)).toMatchObject({ status: "open" });
    await f.db.ref("stock/hub1/TEE/M").set(cell(3));
    await press(f, "hub1");
    await runOrdersPoll(deps(f, [], NOW + 120e3));
    expect(f.read("online_orders/9001/agentRepicks/order_0_0")).toMatchObject({ state: "refused" });
    expect(line(f).source.locationId).toBe("central");
  });

  it("only the place chosen is asked, whatever else shows stock", () => {
    const l = { pid: "SNK", sizeKey: "8", qty: 1, isFootwear: true };
    const plan = planRepick({ line: l, available: { hub1: 5, hub3: 1, central: 9 }, only: "hub3", onlyWhy: "chosen by Junid on the POS" });
    expect(plan.pieces).toEqual([{ qty: 1, locationId: "hub3", status: "pick", why: "chosen by Junid on the POS" }]);
    expect(planRepick({ line: l, available: { hub1: 5, central: 9 }, only: "hub3" }).pieces).toEqual([]);
  });

  it("an ordinary line on a pick is never moved by either door", () => {
    const l = { pid: "SNK", sizeKey: "8", qty: 1, isFootwear: true, routeGen: 0, source: { status: "pick", locationId: "hub1" } };
    const req = { lineIndex: 0, expectPid: "SNK", expectSizeKey: "8", expectRouteGen: 0 };
    expect(repickBlocker({ line: l, req: { ...req, by: "nearer" }, enabled: true })).toMatch(/not waiting on Central/);
    expect(repickBlocker({ line: l, req: { ...req, by: "order-button", to: "hub2" }, enabled: true })).toMatch(/not one a place failed/);
    const handed = { ...l, source: { status: "handed", locationId: "central" } };
    expect(repickBlocker({ line: handed, req: { ...req, by: "order-button", to: "hub2" }, enabled: true })).toBeTruthy();
  });

  it("mayAskNearer: only a line waiting on Central that was never asked away", () => {
    const l = { pid: "SNK", sizeKey: "8", source: { status: "display", locationId: "central", entryKey: "displayChecks_active/central/online__1__0" } };
    expect(mayAskNearer(l)).toBe(true);
    expect(mayAskNearer({ ...l, source: { status: "display", locationId: "central" } })).toBe(false); // not on Central's list yet
    // A request written by anyone else as "nearer" is held to the same once-per-line rule.
    const req = { lineIndex: 0, expectPid: "SNK", expectSizeKey: "8", expectRouteGen: 0, by: "nearer" };
    expect(repickBlocker({ line: { ...l, nearerAsk: { gen: 1 } }, req, enabled: true })).toMatch(/already asked/);
    expect(repickBlocker({ line: l, req, enabled: true })).toBeNull();
    expect(mayAskNearer({ ...l, nearerAsk: { gen: 1 } })).toBe(false);
    expect(mayAskNearer({ ...l, source: { status: "handed", locationId: "central" } })).toBe(false);
    expect(mayAskNearer({ ...l, source: { status: "display", locationId: "trophy" } })).toBe(false);
  });

  it("backToCentralSkips: only for the generation that was asked away from Central", () => {
    const l = { isFootwear: true, routeGen: 3, nearerAsk: { gen: 3, from: "central", to: "hub2" } };
    expect(backToCentralSkips(l)).toEqual(["hub1", "hub2", "hub3", "marathon-pe", "trophy", "concrete", "marathon-pine"]);
    expect(backToCentralSkips({ ...l, routeGen: 4 })).toEqual([]);
    expect(backToCentralSkips({ isFootwear: true, routeGen: 1 })).toEqual([]);
  });
});

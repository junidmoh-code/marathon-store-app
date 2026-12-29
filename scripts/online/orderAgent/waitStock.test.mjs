// An order waiting for new stock goes back to picking when the stock is really there (S179, Junid 29 Dec 2026, #3806).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeDb } from "../../shopify/onlineOrders/fakeDb.testutil.mjs";
import { runOrderAgent, waitingFirst } from "./run.mjs";
import { waitRepickAllowed, WAIT_AGAIN_MS } from "./judge.mjs";
import { repickBlocker } from "../../shopify/onlineOrders/agentRepick.mjs";

let fetchGuard;
beforeEach(() => { fetchGuard = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("NETWORK IS FORBIDDEN IN TESTS"); }); });
afterEach(() => fetchGuard.mockRestore());

const T = (s) => Date.parse(s);
const NOW = T("2026-12-29T09:30:00Z");
const answered = (over = {}) => ({ lineIndex: 0, expectRouteGen: 0, by: "chain", state: "not_in_stock", at: T("2026-12-21T08:00:00Z"), answeredAt: T("2026-12-21T08:01:00Z"), checked: { free: [{ loc: "hub1", free: 0 }, { loc: "hub2", free: 0 }, { loc: "hub3", free: 0 }] }, ...over });
const order = (n, over = {}) => ({
  shopifyName: `#${n}`, orderNumber: n, shopifyGid: `gid://shopify/Order/${n}`, status: "picking", createdAt: T("2026-12-15T08:00:00Z") + n,
  lines: [{ pid: "SHOE", size: "8", sizeKey: "8", qty: 1, isFootwear: true, title: "Shoe", shopifyLineItemId: `gid://shopify/LineItem/${n}`, source: { status: "unavailable" } }],
  jimmyStatus: { 0: { pid: "SHOE", size: "8", state: "chose", next: "send it when it arrives", customerSaid: { text: "I will wait", at: T("2026-12-21T09:00:00Z") } } },
  agentRepicks: { chain_0_0: answered() }, ...over,
});
const world = (orders, qty = 1, over = {}) => ({ online_orders: orders, stock: { hub1: { SHOE: { 8: { qty } } } }, ...over });
const clear = { readable: true, money: [], cases: [], batches: [], pin: null, settledInStore: false };
const shopify = (over = {}) => async () => ({ order: { id: "x", cancelledAt: null, displayFinancialStatus: "PAID", refunds: [], ...over } });
const run = (f, over = {}) => runOrderAgent({ db: f.db, chase: { insert: () => false, exists: () => false }, graphql: shopify(), moneyRecords: async () => clear, now: NOW, commit: true, ...over });
const asks = (f, id) => Object.values(f.read(`online_orders/${id}/agentRepicks`) || {}).filter((r) => r.by === "order-agent");

describe("stock is back for a waiting line", () => {
  it("#3806: a week-old 'not in stock' no longer ends it; one request through the usual path, once", async () => {
    const f = fakeDb(world({ 3806: order(3806) }));
    await run(f);
    expect(asks(f, 3806)).toEqual([expect.objectContaining({ state: "pending", lineIndex: 0, expectPid: "SHOE", expectStatus: "unavailable", expectRouteGen: 0 })]);
    await run(f, { now: NOW + 15 * 60e3 }); // not answered yet
    await run(f, { now: NOW + 3600e3 });
    expect(asks(f, 3806)).toHaveLength(1);
    // Stock, requests and everything else stay as they were.
    expect(f.read("stock/hub1/SHOE/8/qty")).toBe(1);
    expect(f.writes.filter(([, p]) => /refill|restock|targets/.test(p))).toEqual([]);
  });
  it("a look-only run writes nothing and names the order", async () => {
    const f = fakeDb(world({ 3806: order(3806) }));
    const r = await run(f, { commit: false });
    expect(r.actions).toEqual([expect.objectContaining({ order: "#3806", type: "repick", to: "hub1" })]);
    expect(f.writes).toEqual([]);
  });
  it("no stock, or stock promised to another order: nothing", async () => {
    const none = fakeDb(world({ 3806: order(3806) }, 0));
    await run(none);
    expect(asks(none, 3806)).toEqual([]);
    const held = fakeDb(world({ 3806: order(3806) }, 1, { online_reservations: { SHOE: { 8: { 9999: { qty: 1, locs: { hub1: 1 } } } } } }));
    await run(held);
    expect(asks(held, 3806)).toEqual([]);
  });
  it("one pair, two waiting orders: the oldest gets it; two pairs: both", async () => {
    const two = () => ({ 100: order(100, { createdAt: T("2026-12-20T00:00:00Z") }), 200: order(200, { createdAt: T("2026-12-10T00:00:00Z"), status: "needs_attention" }) });
    const f = fakeDb(world(two()));
    await run(f);
    expect([asks(f, 200).length, asks(f, 100).length]).toEqual([1, 0]);
    await run(f, { now: NOW + 15 * 60e3 }); // the oldest one's request is still open: the pair is spoken for
    expect(asks(f, 100)).toHaveLength(0);
    const g = fakeDb(world(two(), 2));
    await run(g);
    expect([asks(g, 200).length, asks(g, 100).length]).toEqual([1, 1]);
  });
  it.each([
    ["held", { courierHold: { at: 1 } }, {}, /on hold/],
    ["cancelled on Shopify", {}, { graphql: shopify({ cancelledAt: "2026-12-28T00:00:00Z" }) }, /cancelled on Shopify/],
    ["refunded on Shopify", {}, { graphql: shopify({ refunds: [{ createdAt: "2026-12-29T09:29:00Z", totalRefundedSet: { shopMoney: { amount: "5" } }, refundLineItems: { nodes: [{ quantity: 1, restockType: "NO_RESTOCK", lineItem: { id: "gid://shopify/LineItem/3806" }, subtotalSet: { shopMoney: { amount: "5" } } }] } }] }) }, /refund for this item/],
    ["a refund wish", {}, { moneyRecords: async () => ({ ...clear, cases: [{ id: "R-3806-L0", line_index: 0, state: "DUE", choice: "refund" }] }) }, /refund case/],
    ["on a refund list", {}, { moneyRecords: async () => ({ ...clear, pin: "Requested from PayFast 29 Dec" }) }, /Refunds tab/],
    ["store credit given", {}, { moneyRecords: async () => ({ ...clear, money: [{ id: 1, kind: "credit", status: "done", amount_cents: 78000, reference: "MC-1" }] }) }, /store credit of R780/],
    ["records unreadable", {}, { moneyRecords: async () => ({ readable: false }) }, /could not be checked/],
    ["no records reader", {}, { moneyRecords: null }, /could not be checked/],
    ["Shopify unreadable", {}, { graphql: async () => { throw new Error("429"); } }, /could not be checked/],
  ])("%s: not picked, and it says why", async (_n, over, deps, why) => {
    const f = fakeDb(world({ 3806: order(3806, over) }));
    const r = await run(f, deps);
    expect(asks(f, 3806)).toEqual([]);
    expect(r.outcomes[0].lines.map((l) => l.why).join()).toMatch(why);
  });
  it("switched off: as before, the old answer stands", async () => {
    const f = fakeDb(world({ 3806: order(3806) }, 1, { config: { onlineOrders: { waitStockRepickOff: true } } }));
    await run(f);
    expect(asks(f, 3806)).toEqual([]);
  });
  it("a line nobody waits for keeps the old rule", async () => {
    const f = fakeDb(world({ 3806: order(3806, { jimmyStatus: null }) }));
    await run(f);
    expect(asks(f, 3806)).toEqual([]);
  });
  it("a line already picked again (S176 by hand) is not asked for a second time", async () => {
    const o = order(3806);
    o.lines[0] = { ...o.lines[0], routeGen: 1, source: { status: "pick", locationId: "hub1", orderKeys: ["ABC"] } };
    const f = fakeDb(world({ 3806: o }));
    await run(f);
    expect(asks(f, 3806)).toEqual([]);
  });
});

describe("when an old answer stops standing", () => {
  const ask = (last, facts = {}, opt = {}) => waitRepickAllowed({ routeGen: 0 }, { free: { hub1: 1 }, lastRepick: last, ...facts }, { now: NOW, ...opt }).ok;
  it("only for a place that had none, or was skipped, and may be used now", () => {
    expect(ask(answered())).toBe(true);
    expect(ask(answered({ checked: { free: [{ loc: "hub1", free: 1 }] } }))).toBe(false); // it was there and still no pick
    expect(ask(answered({ checked: { free: [{ loc: "hub1", free: 0, excluded: true }] } }))).toBe(true);
    expect(ask(answered(), {}, { exclude: ["hub1"] })).toBe(false);
    expect(ask(answered(), {}, { qty: 2 })).toBe(false);
    expect(ask(answered(), { free: { hub1: 0 } })).toBe(false);
  });
  it("its own tries are hours apart, never more than the re-pick limit", () => {
    expect(ask(answered({ by: "order-agent", answeredAt: NOW - WAIT_AGAIN_MS + 1 }))).toBe(false);
    expect(ask(answered({ by: "order-agent", answeredAt: NOW - WAIT_AGAIN_MS }))).toBe(true);
    expect(waitRepickAllowed({ routeGen: 0, repickCount: 99 }, { free: { hub1: 1 }, lastRepick: answered() }, { now: NOW }).ok).toBe(false);
  });
  it("a refusal about that moment passes; a lasting one stands", () => {
    expect(ask(answered({ state: "refused", why: "Jamie is waiting on the customer about this line" }))).toBe(true);
    expect(ask(answered({ state: "refused", why: "a line of several units needs a person" }))).toBe(false);
    expect(ask(answered({ state: "refused", why: "money is recorded on this line" }))).toBe(false);
  });
  it("oldest waiting order first, the others in the order they were read", () => {
    const plain = { lines: [], status: "new" };
    expect(waitingFirst({ 5: plain, 9: order(9, { createdAt: 20 }), 7: plain, 11: order(11, { createdAt: 10 }) }).map(([id]) => id)).toEqual(["11", "9", "5", "7"]);
  });
  it("held between the ask and the pick: refused when it is applied", () => {
    const o = order(3806);
    const req = { by: "order-agent", lineIndex: 0, expectPid: "SHOE", expectSizeKey: "8", expectStatus: "unavailable", expectRouteGen: 0 };
    expect(repickBlocker({ line: o.lines[0], req, enabled: true, order: o, i: 0 })).toBeNull();
    expect(repickBlocker({ line: o.lines[0], req, enabled: true, order: { ...o, courierHold: { at: 1 } }, i: 0 })).toBe("the order is on hold");
  });
});

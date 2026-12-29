// An order waiting for new stock goes back to picking when the stock is really there (S179, Junid 29 Dec 2026, #3806).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeDb } from "../../shopify/onlineOrders/fakeDb.testutil.mjs";
import { runOrderAgent, waitingFirst } from "./run.mjs";
import { waitRepickAllowed, WAIT_AGAIN_MS, WAIT_TRIES } from "./judge.mjs";
import { applyWaitingReroutes } from "../../shopify/onlineOrders/waitingReroute.mjs";
import { repickBlocker, applyAgentRepicks } from "../../shopify/onlineOrders/agentRepick.mjs";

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
    ["refunded by amount, no item named", {}, { graphql: shopify({ displayFinancialStatus: "PARTIALLY_REFUNDED", refunds: [{ createdAt: "2026-12-29T09:00:00Z", totalRefundedSet: { shopMoney: { amount: "300" } }, refundLineItems: { nodes: [] } }] }) }, /names no item/],
    ["fully refunded", {}, { graphql: shopify({ displayFinancialStatus: "REFUNDED" }) }, /refunded on Shopify/],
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
  it("an ordinary failed line never gets an alternatives message over a unit kept for a waiting customer", async () => {
    const plain = order(200, { status: "needs_attention", jimmyStatus: null, agentRepicks: null });
    plain.lines[0].source = { status: "not_found", locationId: "hub2", at: 1 };
    const f = fakeDb(world({ 100: order(100), 200: plain }));
    const chased = [];
    await run(f, { chase: { insert: (r) => { chased.push(r.id); return true; }, exists: () => false } });
    expect([asks(f, 100).length, asks(f, 200).length, chased]).toEqual([1, 0, []]);
    const g = fakeDb(world({ 100: order(100), 200: plain }, 2));
    await run(g);
    expect([asks(g, 100).length, asks(g, 200).length]).toEqual([1, 1]);
  });
  it("the longest waiting one is not due yet: the unit is kept for it, not given to a younger order", async () => {
    const old = order(100, { createdAt: 1, agentRepicks: { x: answered({ by: "order-agent", answeredAt: NOW - 3600e3 }) } });
    const f = fakeDb(world({ 100: old, 200: order(200) }));
    await run(f);
    expect([asks(f, 100).length, asks(f, 200).length]).toEqual([1, 0]); // 100: only its old request
    // The shelf moved since that answer: asked at once.
    const g = fakeDb(world({ 100: old }, 1, { stock: { hub1: { SHOE: { 8: { qty: 1, updatedAt: new Date(NOW - 60e3).toISOString() } } } } }));
    await run(g);
    expect(asks(g, 100)).toHaveLength(2);
  });
  it("a younger order's request names the place kept for the older one as one to skip, so the poller cannot give it away", async () => {
    const old = order(100, { createdAt: 1, agentRepicks: { x: answered({ by: "order-agent", answeredAt: NOW - 3600e3 }) } });
    const f = fakeDb(world({ 100: old, 200: order(200) }, 1, { stock: { hub1: { SHOE: { 8: { qty: 1 } } }, hub2: { SHOE: { 8: { qty: 1 } } } } }));
    await run(f);
    expect(asks(f, 200)).toEqual([expect.objectContaining({ exclude: ["hub1"] })]);
    // Two pairs there, one kept: the other may go.
    const g = fakeDb(world({ 100: old, 200: order(200) }, 2));
    await run(g);
    expect(asks(g, 200)[0].exclude || []).toEqual([]);
  });
  it("an ordinary failed line told 'not in stock' only because a unit was kept: no alternatives message; it gets the unit once it is free", async () => {
    const old = order(100, { createdAt: 1, agentRepicks: { x: answered({ by: "order-agent", answeredAt: NOW - 3600e3 }) } });
    const young = order(200, { jimmyStatus: null, agentRepicks: null, lines: [{ ...order(1).lines[0], source: { status: "not_found", locationId: "hub3", at: NOW - 5 * 3600e3 } }] });
    const f = fakeDb(world({ 100: old, 200: young }, 1, { stock: { hub1: { SHOE: { 8: { qty: 1 } } }, hub2: { SHOE: { 8: { qty: 1 } } } } }));
    const sent = [];
    const go = (now) => run(f, { now, chase: { insert: (x) => (sent.push(x), true), exists: () => false } });
    await go(NOW);
    expect(asks(f, 200)[0]).toMatchObject({ exclude: ["hub3", "hub1"], evidence: { kept: ["hub1"] } });
    const rid = Object.keys(f.read("online_orders/200/agentRepicks"))[0];
    await f.db.ref(`online_orders/200/agentRepicks/${rid}`).update({ state: "not_in_stock", answeredAt: NOW + 60e3 });
    await f.db.ref("stock/hub2/SHOE/8/qty").set(0);
    await go(NOW + 15 * 60e3);
    expect(sent).toEqual([]);
    await f.db.ref("online_orders/100/status").set("cancelled");
    await go(NOW + 3600e3);
    expect(asks(f, 200)).toHaveLength(2);
    expect(asks(f, 200).at(-1).exclude).toEqual(["hub3"]);
    // Gone everywhere: the usual ending.
    await f.db.ref("stock/hub1/SHOE/8/qty").set(0);
    for (const [k, r] of Object.entries(f.read("online_orders/200/agentRepicks"))) if (r.state === "pending") await f.db.ref(`online_orders/200/agentRepicks/${k}`).update({ state: "not_in_stock", answeredAt: NOW + 3700e3 });
    await go(NOW + 2 * 3600e3);
    expect(sent.length).toBe(1);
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
  it("a shelf that never moves is asked at most a few times", () => {
    const old = answered({ by: "order-agent", answeredAt: NOW - WAIT_AGAIN_MS });
    expect(ask(old, { waitTries: WAIT_TRIES - 1 })).toBe(true);
    expect(ask(old, { waitTries: WAIT_TRIES })).toBe(false);
    expect(ask(old, { waitTries: WAIT_TRIES, stockAt: { hub1: { updatedAtMs: NOW - 1 } } })).toBe(true);
    // Refusals count the same: a moved shelf revives the line, and until its next try the unit is kept for it.
    const refused = answered({ by: "order-agent", state: "refused", why: "failed: timeout", answeredAt: NOW - 3600e3 });
    expect(ask(refused, { waitTries: WAIT_TRIES, stockAt: { hub1: { updatedAtMs: NOW - 1 } } })).toBe(true);
    expect(waitRepickAllowed({ routeGen: 0 }, { free: { hub1: 1 }, lastRepick: refused, waitTries: 1 }, { now: NOW })).toMatchObject({ ok: false, later: true });
    for (const why of ["failed: timeout", "Jamie's money records could not be read", "the customer no longer waits for this item", "a refund case is on record (R: DUE)", "the order is marked on Jamie's Refunds tab: \"x\"", "the website-order feeds are switched off, so no pick can be raised"]) expect(ask(answered({ state: "refused", why }))).toBe(true);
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

describe("where the request is applied", () => {
  const ctxOf = (f, over = {}) => ({ db: f.db, now: NOW, enabled: true, summary: {}, log: () => {}, get: async (p) => f.read(p), moneyRecords: async () => clear, ...over });
  const helpers = { availabilityFor: async (_c, _i, [r]) => ({ [`${r.pid}|${r.sizeKey}`]: { hub1: 1 } }), cancelLine: async () => [], resolveVariant: async () => ({ pid: "SHOE", sizeKey: "8", isFootwear: true }) };
  const asked = (over = {}) => ({ r1: { lineIndex: 0, by: "order-agent", state: "pending", at: NOW - 60e3, expectPid: "SHOE", expectSizeKey: "8", expectStatus: "unavailable", expectRouteGen: 0, exclude: [], evidence: { waiting: true }, ...over } });
  const apply = async (over = {}, ctx = {}) => {
    const o = order(3806, { agentRepicks: asked(), ...over });
    const f = fakeDb(world({ 3806: o }));
    await applyAgentRepicks(ctxOf(f, ctx), "3806", o, helpers);
    return { r: f.read("online_orders/3806/agentRepicks/r1"), line: f.read("online_orders/3806/lines/0") };
  };
  it("goes to picking at the place that has it, one new route generation", async () => {
    const { r, line } = await apply();
    expect(r).toMatchObject({ state: "ordered", routedTo: "hub1" });
    expect(line).toMatchObject({ routeGen: 1, source: { status: "pick", locationId: "hub1" } });
  });
  it.each([
    ["a refund wish since", {}, { moneyRecords: async () => ({ ...clear, cases: [{ id: "R", line_index: null, state: "DUE", choice: "refund" }] }) }, /refund case/],
    ["records unreadable", {}, { moneyRecords: async () => ({ readable: false }) }, /could not be read/],
    ["asked long ago", { agentRepicks: asked({ at: NOW - 31 * 60e3 }) }, {}, /too long ago/],
    ["held since", { courierHold: { at: 1 } }, {}, /on hold/],
  ])("%s: refused, the line stays", async (_n, over, ctx, why) => {
    const { r, line } = await apply(over, ctx);
    expect(r).toMatchObject({ state: "refused", why: expect.stringMatching(why) });
    expect(line.source.status).toBe("unavailable");
  });
  it.each([["asks for a refund", { jimmyStatus: { 0: { pid: "SHOE", size: "8", state: "refund_pending" } } }], ["is held", { courierHold: { at: 1 } }]])("the order %s while the shelves are read: no pick is written", async (_n, change) => {
    const o = order(3806, { agentRepicks: asked({ expectStatus: "no_stock" }), lines: [{ ...order(1).lines[0], source: { status: "no_stock", locationId: "hub2" } }] });
    const f = fakeDb(world({ 3806: o }));
    await applyAgentRepicks(ctxOf(f), "3806", o, { ...helpers, availabilityFor: async (...a) => { await f.db.ref("online_orders/3806").update(change); return helpers.availabilityFor(...a); } });
    expect(f.read("online_orders/3806/agentRepicks/r1/state")).not.toBe("ordered");
    expect(f.read("online_orders/3806/lines/0/source/status")).toBe("no_stock");
  });
  it("a failed line whose customer stopped waiting: refused", async () => {
    const { r } = await apply({ lines: [{ ...order(1).lines[0], source: { status: "not_found", locationId: "hub2" } }], agentRepicks: asked({ expectStatus: "not_found" }), jimmyStatus: { 0: { pid: "SHOE", state: "refund_pending" } } });
    expect(r).toMatchObject({ state: "refused", why: expect.stringMatching(/no longer waits/) });
  });
  it("the poller's own re-route of a waiting line stops for a hold and for money back too", async () => {
    const go = async (over = {}, ctx = {}) => {
      const o = order(3806, { lines: [{ ...order(1).lines[0], source: { status: "unavailable", by: "jamie", was: "no_stock" } }], ...over });
      const f = fakeDb(world({ 3806: o }));
      const moved = await applyWaitingReroutes(ctxOf(f, ctx), "3806", o, helpers);
      return [moved, f.read("online_orders/3806/lines/0/source/status")];
    };
    expect(await go()).toEqual([true, "reroute"]);
    expect(await go({ courierHold: { at: 1 } })).toEqual([false, "unavailable"]);
    expect(await go({}, { moneyRecords: async () => ({ ...clear, pin: "Requested from PayFast" }) })).toEqual([false, "unavailable"]);
    const wants = { jimmyStatus: { 0: { pid: "SHOE", state: "refund_pending" } } };
    expect(await go(wants, { moneyRecords: async () => ({ ...clear, cases: [{ id: "R", line_index: 0, state: "DUE", choice: "refund" }] }) })).toEqual([false, "unavailable"]);
    expect(await go(wants)).toEqual([false, "unavailable"]); // nothing on record yet, but Jamie knows
    expect(await go({ courierHold: { at: 1 }, jimmyStatus: null })).toEqual([true, "reroute"]); // nobody waits: as before
  });
});

// Orders shipping together (shipGroup.mjs) and "collected in person": one booking, the waybill on every order,
// nothing repeated on a retry, a cancelled member left out. Fake database, fake Courier Guy, fake Shopify.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createFastShipper } from "./fastShip.mjs";
import { fakeDb, increment } from "./fakeDb.testutil.mjs";
import { groupProblems, groupRecord, groupIds, pickBooker, parcelLinesOf, isOutOfParcel } from "./shipGroup.mjs";
import { bookShipment } from "../../shipping/bookShipment.mjs";
import { workStops, refundStops } from "../../shipping/stopCancelled.mjs";
import doorRates from "../../shipping/fixtures/rates-door-capetown.json";
import lockerRates from "../../shipping/fixtures/rates-locker-capetown.json";

let fetchGuard;
beforeEach(() => { fetchGuard = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("NETWORK IS FORBIDDEN IN TESTS"); }); });
afterEach(() => fetchGuard.mockRestore());

const NOW = Date.parse("2026-11-20T10:00:00Z");
const fos = [{ id: "gid://shopify/FulfillmentOrder/7", status: "OPEN", lineItems: { nodes: [{ remainingQuantity: 1 }] } }];
const GROUP = { id: "9001-9002", members: { 9001: 3320, 9002: 3335 }, at: 1, by: "test" };

const rec = (n, over = {}) => ({
  orderNumber: n, shopifyName: `#${n}`, shopifyGid: `gid://shopify/Order/${n}`, status: "packed",
  fulfilState: "pending", fulfil: { state: "pending", attempts: 0 }, pack: { saleId: `S${n}`, by: "u1", at: NOW - 1000 },
  customer: { name: "Test Buyer", phone: "+27820000000", email: "buyer@example.com" },
  shipping: { address: { address1: "5 Esplanade Road", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa" } },
  lines: [{ pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed", orderKeys: [`H${n}`] } }],
  ...over,
});
const unpacked = (over = {}) => ({ status: "ready", fulfilState: undefined, fulfil: undefined, pack: undefined, ...over });

function world(a = {}, b = {}) {
  return {
    online_orders_meta: { goLiveAtMs: 1, cursorMs: NOW },
    config: { onlineOrders: { enabled: false }, shipping: { deliveryMode: "door", live: true, collectionContact: { name: "The Marathon", mobile_number: "0310000000" } } },
    products: { TEE: { name: "Club Tee", categoryKey: "tees", category: "Clothing", productType: "clothing", sizes: ["M"] } },
    online_orders: { 9001: rec(3320, { shipGroup: GROUP, ...a }), 9002: rec(3335, { shipGroup: GROUP, ...b }) },
    orders: { H3320: { onlineOrderId: "9001", channel: "online", status: "ready" }, H3335: { onlineOrderId: "9002", channel: "online", status: "ready" } },
  };
}

function courier({ fail = 0 } = {}) {
  const made = [];
  let failures = fail;
  return {
    made,
    getRates: async (body) => (body.collection_pickup_point_id ? lockerRates : doorRates),
    createShipment: async (payload) => {
      if (failures-- > 0) throw new Error("HTTP 422 refused");
      made.push(payload);
      return { id: 7, short_tracking_reference: "PTJJDH", charged_amount: 129.95 };
    },
    cancelShipment: async () => { made.cancelled = true; },
    trackShipment: async () => ({ shipments: [{ status: "collection-unassigned" }] }),
  };
}
function shopify({ failFor = new Set() } = {}) {
  const sent = [];
  const graphql = async (query, vars) => {
    if (query.includes("orders(")) return { orders: { nodes: [], pageInfo: { hasNextPage: false } } };
    if (query.includes("fulfillmentOrders(")) {
      if (failFor.has(vars.id)) throw new Error("Shopify is down");
      return { order: { id: vars.id, cancelledAt: null, fulfillmentOrders: { nodes: fos } } };
    }
    if (query.includes("fulfillmentCreate")) { sent.push(vars.fulfillment); return { fulfillmentCreate: { fulfillment: { id: "gid://shopify/Fulfillment/1" }, userErrors: [] } }; }
    throw new Error(`unexpected query ${query.slice(0, 40)}`);
  };
  return { graphql, sent, failFor };
}
const setup = (data, c = courier(), sh = shopify()) => {
  const f = fakeDb(data);
  const shipper = createFastShipper({ db: f.db, graphql: sh.graphql, nowMs: async () => NOW, increment, courier: c, courierLog: () => {}, send: async () => {}, saDate: () => "2026-11-20", resolveAssignment: () => null, log: () => {}, clock: () => NOW });
  const o = (id) => f.read(`online_orders/${id}`);
  const ship = async (id) => { const r = await shipper.consider(id, o(id)); await shipper.idle(); return r; };
  const retry = (id) => f.db.ref(`online_orders/${id}`).update({ fulfilState: "pending", "fulfil/state": "pending" });
  return { f, c, sh, o, ship, retry };
};

describe("one parcel, one booking, the waybill on every order", () => {
  it("books nothing until every order is packed, then once for both", async () => {
    const w = setup(world({}, unpacked()));
    expect(await w.ship("9001")).toBe("group_waiting");
    expect(w.c.made).toHaveLength(0);
    expect(w.sh.sent).toHaveLength(0);
    await w.f.db.ref("online_orders/9002").update({ status: "packed", fulfilState: "pending" });
    expect(await w.ship("9002")).toBe("shipped");
    expect(w.c.made).toHaveLength(1);
    for (const id of ["9001", "9002"]) expect(w.o(id)).toMatchObject({ fulfilState: "done", shipping: { waybill: "PTJJDH" } });
    expect(w.o("9002").shipping.sharedParcel).toEqual({ from: "9001", waybill: "PTJJDH" });
    expect(w.o("9002").shipping.shipmentId).toBeUndefined();
    expect(w.sh.sent.map((f) => f.trackingInfo.number)).toEqual(["PTJJDH", "PTJJDH"]);
    expect(w.f.read("orders/H3335/status")).toBe("collected");
  });

  it("both listeners at once, and again after: still one booking and one fulfilment each", async () => {
    const w = setup(world());
    await Promise.all([w.ship("9001"), w.ship("9002")]);
    await w.ship("9001");
    await w.ship("9002");
    expect(w.c.made).toHaveLength(1);
    expect(w.sh.sent).toHaveLength(2);
  });

  it("waybill on one order, Shopify failing for the other: the retry finishes that one only", async () => {
    const sh = shopify({ failFor: new Set(["gid://shopify/Order/3335"]) });
    const w = setup(world(), courier(), sh);
    await w.ship("9001");
    expect(w.o("9001").fulfilState).toBe("done");
    expect(w.o("9002")).toMatchObject({ fulfilState: "failed", shipping: { waybill: "PTJJDH" } });
    sh.failFor.clear();
    await w.retry("9002");
    await w.ship("9002");
    expect(w.o("9002").fulfilState).toBe("done");
    expect(w.c.made).toHaveLength(1);
    expect(sh.sent).toHaveLength(2);
  });

  it("courier refusal: nothing fulfilled, the retry books once", async () => {
    const w = setup(world(), courier({ fail: 1 }));
    await w.ship("9001");
    expect(w.o("9001").fulfilState).toBe("courier_failed");
    expect(w.o("9002").fulfilState).toBe("pending");
    expect(await w.ship("9002")).toBe("group_booking");
    expect(w.c.made).toHaveLength(0);
    expect(w.sh.sent).toHaveLength(0);
    await w.f.db.ref("online_orders/9001/shipping/courierBooking").set({ state: "failed" });
    await w.retry("9001");
    await w.ship("9001");
    expect(w.c.made).toHaveLength(1);
    expect(w.sh.sent).toHaveLength(2);
  });

  it("a cancelled order is left out: the other books alone and the cancelled one gets nothing", async () => {
    const w = setup(world({}, unpacked({ status: "cancelled" })));
    await w.ship("9001");
    expect(w.c.made).toHaveLength(1);
    expect(w.o("9001").fulfilState).toBe("done");
    expect(w.o("9002").shipping.waybill).toBeUndefined();
  });

  it("cancelled or refunded after its own pack: never books one of its own", async () => {
    for (const gone of [{ cancelledAfterPack: true }, { courierHold: { at: 1, refunded: true } }]) {
      const w = setup(world(gone, {}));
      expect(await w.ship("9001")).toBe("out_of_parcel");
      await w.ship("9002");
      expect(w.c.made).toHaveLength(1);
      expect(w.sh.sent.length).toBe(1);
      expect(w.o("9002").shipping.provider).toBe("courier_guy");
    }
  });

  it("the booking order cancelled after booking: the other keeps that waybill, nothing new is booked", async () => {
    const sh = shopify({ failFor: new Set(["gid://shopify/Order/3335"]) });
    const w = setup(world(), courier(), sh);
    await w.ship("9001");
    await w.f.db.ref("online_orders/9001/cancelledAfterPack").set(true);
    sh.failFor.clear();
    await w.retry("9002");
    await w.ship("9002");
    expect(w.c.made).toHaveLength(1);
    expect(w.o("9002").fulfilState).toBe("done");
  });

  it("a courier hold on one order holds the parcel", async () => {
    const w = setup(world({}, { courierHold: { at: 1, note: "wait" } }));
    expect(await w.ship("9001")).toBe("group_held");
    expect(w.c.made).toHaveLength(0);
    expect(w.o("9002").fulfilState).toBe("courier_hold");
    expect(w.o("9001").fulfilState).toBe("pending");
    await w.f.db.ref("online_orders/9002").update({ courierHold: null, fulfilState: "pending" });
    await w.ship("9002");
    expect(w.c.made).toHaveLength(1);
    expect(w.sh.sent).toHaveLength(2);
  });

  it("a line left out of one order's parcel books nothing for any of them", async () => {
    const two = [{ pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed" } }, { pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed" } }];
    const w = setup(world({}, { lines: two, packedLines: { 0: true } }));
    expect(await w.ship("9001")).toBe("group_held");
    expect(w.c.made).toHaveLength(0);
    expect(w.o("9002").fulfilState).toBe("courier_failed");
  });

  it("a stop on one order never cancels the shared booking", async () => {
    const w = setup(world());
    await w.ship("9001");
    const sent = [];
    await w.f.db.ref("online_orders_meta/waybillStops/9001").set({ why: "cancelled on Shopify", at: NOW });
    await workStops({ db: w.f.db, get: async (p) => (await w.f.db.ref(p).get()).val(), path: "online_orders_meta/waybillStops", client: w.c, lock: async () => "t", unlock: async () => {}, send: async (m) => sent.push(m), now: NOW, cancel: async () => { throw new Error("must not cancel"); } });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("#3335");
    expect(w.o("9001").shipping.stop.state).toBe("shared");
    expect(w.o("9001").courierHold).toBeUndefined();
  });
});

describe("cancelled and refunded members of a parcel", () => {
  const stops = async (w, { sent = [], cancelled = [] } = {}) => workStops({ db: w.f.db, get: async (p) => (await w.f.db.ref(p).get()).val(), path: "online_orders_meta/waybillStops", client: w.c, lock: async () => "t", unlock: async () => {}, send: async (m) => sent.push(m), now: NOW, cancel: async (o) => cancelled.push(o.key) });
  // Every call is kept, so a cancellation made too early shows.
  const ask = (w, id) => w.f.db.ref(`online_orders_meta/waybillStops/${id}`).set({ why: "cancelled on Shopify", at: NOW });

  it("every order cancelled, the booking's holder first: the shared booking is cancelled at the end", async () => {
    for (const order of [["9001", "9002"], ["9002", "9001"]]) {
      const w = setup(world());
      await w.ship("9001");
      const cancelled = [];
      await ask(w, order[0]); await stops(w, { cancelled });
      expect(cancelled).toEqual([]);
      await ask(w, order[1]); await stops(w, { cancelled });
      await stops(w, { cancelled });
      expect(cancelled).toEqual(["9001"]);
    }
  });

  it("a full refund of the order without the booking is told, and nothing is cancelled", async () => {
    const w = setup(world({}, { packedLines: { 0: true } }));
    await w.ship("9001");
    await w.f.db.ref("online_orders/9002/shipping/bookedAt").set(Date.parse("2027-01-01"));
    await refundStops({ db: w.f.db, get: async (p) => (await w.f.db.ref(p).get()).val(), path: "online_orders_meta/waybillStops", cases: [{ orderKey: "9002", lineIndex: 0, amountCents: 100, itemsPaidCents: 100 }], now: NOW });
    const sent = [], cancelled = [];
    await stops(w, { sent, cancelled });
    expect(sent[0].text).toContain("#3320");
    expect(cancelled).toEqual([]);
  });

  it("chat-cancelled before booking: the other order still goes, alone, and Junid is told", async () => {
    const w = setup(world({}, {}));
    const sent = [];
    await ask(w, "9002");
    await stops(w, { sent });
    expect(sent).toHaveLength(1);
    expect(await w.ship("9001")).toBe("shipped");
    expect(w.c.made).toHaveLength(1);
    expect(w.sh.sent).toHaveLength(1);
  });
});

describe("a half-booked split, and addresses", () => {
  it("the order holding created parcels has left: the others book nothing again", async () => {
    const w = setup(world({ cancelledAfterPack: true, shipping: { partial: { count: 2, shipments: [{ waybill: "A1" }] }, courierBooking: { state: "failed" } } }, {}));
    expect(await w.ship("9002")).toBe("group_held");
    expect(w.c.made).toHaveLength(0);
    expect(w.o("9002").fulfilState).toBe("courier_failed");
  });
  it("1/23 and 123 are different addresses", () => {
    const at = (id, address1) => ({ id, order: rec(Number(id), unpacked({ shipping: { address: { address1, zip: "7441" } } })) });
    expect(groupProblems([at("9001", "1/23 Main Road"), at("9002", "123 Main Road")])).not.toEqual([]);
    expect(groupProblems([at("9001", "23 Main Road."), at("9002", "23  main road")])).toEqual([]);
  });
});

describe("the rules of marking", () => {
  const e = (id, over = {}) => ({ id, order: rec(Number(id), unpacked(over)) });
  it("two open website orders to one address", () => {
    expect(groupProblems([e("9001"), e("9002")])).toEqual([]);
    expect(groupRecord([e("9002"), e("9001")], { at: 5, by: "x" })).toMatchObject({ id: "9001-9002", members: { 9001: 9001, 9002: 9002 } });
  });
  it("refuses one order, a packed one, a booked one, an exchange and another address", () => {
    expect(groupProblems([e("9001")])).not.toEqual([]);
    expect(groupProblems([e("9001"), e("9002", { status: "packed" })])).not.toEqual([]);
    expect(groupProblems([e("9001"), e("9002", { shipping: { waybill: "X" } })])).not.toEqual([]);
    expect(groupProblems([e("9001"), e("exchange-1-2")])).not.toEqual([]);
    const moved = e("9002", { shipping: { address: { address1: "9 Other Road", zip: "4001" } } });
    expect(groupProblems([e("9001"), moved])).not.toEqual([]);
    expect(groupProblems([e("9001"), moved], { differentAddressOk: true })).toEqual([]);
  });
  it("refuses to re-mark part of a group", () => {
    expect(groupProblems([e("9002", { shipGroup: GROUP }), e("9003")])).not.toEqual([]);
  });
  it("same name and phone never make a group", () => {
    expect(groupIds(rec(1))).toEqual([]);
    expect(groupIds(rec(1, { shipGroup: { id: "a", members: { 9001: 1 } } }))).toEqual([]);
  });
  it("the estimate carries every packed line; an unconfirmed claim keeps its booker", () => {
    const m = [{ id: "1", order: rec(1) }, { id: "2", order: rec(2) }];
    expect(parcelLinesOf(m, "1")).toHaveLength(2);
    expect(parcelLinesOf([m[0], { id: "2", order: rec(2, { status: "cancelled" }) }], "1")).toHaveLength(1);
    expect(pickBooker([m[0], { id: "2", order: rec(2, { status: "cancelled", shipping: { courierBooking: { state: "unknown" } } }) }]).id).toBe("2");
    expect(isOutOfParcel(rec(3, { collected: { at: 1 } }))).toBe(true);
  });
});

describe("collected in person", () => {
  const collected = { collected: { at: 1, by: "u1" }, shipping: { ownCourier: { tag: "collected-in-person", collected: true } }, shipGroup: undefined };
  it("no courier, Shopify fulfilled with no notice and no tracking", async () => {
    const w = setup(world(collected, unpacked()));
    await w.ship("9001");
    expect(w.c.made).toHaveLength(0);
    expect(w.o("9001").fulfilState).toBe("done");
    expect(w.sh.sent).toEqual([expect.objectContaining({ notifyCustomer: false })]);
    expect(w.sh.sent[0].trackingInfo).toBeUndefined();
    await w.ship("9001");
    expect(w.sh.sent).toHaveLength(1);
  });
  it("Shopify down: Packed, Shopify not updated; the retry still books nothing and sends no notice", async () => {
    const sh = shopify({ failFor: new Set(["gid://shopify/Order/3320"]) });
    const w = setup(world(collected, unpacked()), courier(), sh);
    await w.ship("9001");
    expect(w.o("9001").fulfilState).toBe("failed");
    sh.failFor.clear();
    await w.retry("9001");
    await w.ship("9001");
    expect(w.o("9001").fulfilState).toBe("done");
    expect(w.c.made).toHaveLength(0);
    expect(sh.sent).toHaveLength(1);
    expect(sh.sent[0].notifyCustomer).toBe(false);
  });
  it("bookShipment itself refuses a collected order and a shared-parcel member", async () => {
    const w = setup(world(collected, {}));
    expect(await bookShipment(rec(1, { collected: { at: 1 } }), { db: w.f.db, client: w.c })).toMatchObject({ skipped: true });
    expect(await bookShipment(rec(2, { shipping: { sharedParcel: { from: "9001" } } }), { db: w.f.db, client: w.c })).toMatchObject({ skipped: true });
    expect(w.c.made).toHaveLength(0);
  });
});

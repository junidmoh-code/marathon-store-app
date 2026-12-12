// A cancelled order's waybill is cancelled at once (#2275, 4 Dec 2026) — fakes only, never the network.
import { describe, it, expect } from "vitest";
import { liveWaybills, parcelLines, refundCoversParcel, refundStops, requestStop, waybillState, workStops, refundedAway, refundCoversUnshipped, LOST_MS, MAX_TRIES, PAUSE_MS, REFUND_PAID, REFUND_RULE_FROM } from "./stopCancelled.mjs";
import { fakeDb } from "./fakeDb.testutil.mjs";

const PATH = "online_orders_meta/waybillStops";
const NOW = 1_796_500_000_000;
const ORDER = (over = {}, shipping = {}) => ({
  orderNumber: 2275, status: "packed", fulfilState: "done",
  lines: [{ title: "Samba", source: { status: "handed" } }, { title: "Cap", source: { status: "resolved" } }],
  packedLines: [true],
  shipping: { provider: "courier_guy", waybill: "TJQJRL", trackingReference: "TJQJRL", bookedAt: NOW - 1000, ...shipping },
  ...over,
});
const uncollected = { status: "collection-assigned", shipment_collected_date: null };
const inTransit = { status: "collected", shipment_collected_date: "2026-12-04T15:05:23Z" };
const delivered = { status: "delivered", shipment_collected_date: "2026-11-20T15:05:23Z" };

async function run({ order = ORDER(), entry = { why: "cancelled on Shopify", at: NOW }, seen = uncollected, cancelFails = false, locked = false, mailFails = 0, live = true, more = {} } = {}) {
  const db = fakeDb({ config: { shipping: { live } }, online_orders: { 1: order, ...more }, online_orders_meta: { waybillStops: { 1: entry, ...Object.fromEntries(Object.keys(more).map((k) => [k, entry])) } } });
  const cancelled = [], mails = [];
  const client = {
    trackShipment: async (w) => { const s = typeof seen === "function" ? seen(w) : seen; return { shipments: s ? [s] : [] }; },
    cancelShipment: async (w) => { if (cancelFails) throw Object.assign(new Error("refused"), { status: 400 }); cancelled.push(w); return {}; },
  };
  const tick = () => workStops({ db, get: async (p) => (await db.ref(p).get()).val(), path: PATH, client, now: NOW, send: async (m) => { if (mailFails-- > 0) throw new Error("no mail"); mails.push(m); }, lock: async () => (locked ? null : "t"), unlock: async () => {} });
  await tick();
  return { db, cancelled, mails, tick, order: db.root.online_orders[1], queue: db.root.online_orders_meta.waybillStops };
}

describe("workStops", () => {
  it("not collected: the waybill is cancelled, the order held, the queue empty, nobody emailed", async () => {
    const r = await run();
    expect(r.cancelled).toEqual(["TJQJRL"]);
    expect(r.order).toMatchObject({ fulfilState: "courier_hold", shipping: { stop: { state: "cancelled" }, cancelledAt: expect.any(Number) } });
    expect(r.queue?.[1]).toBeUndefined();
    expect(r.mails).toEqual([]);
  });
  it("every waybill of a split parcel is cancelled", async () => {
    const r = await run({ order: ORDER({}, { shipments: [{ waybill: "A1" }, { waybill: "B2" }] }) });
    expect(r.cancelled).toEqual(["A1", "B2"]);
  });
  it("already collected: nothing is cancelled and Junid is emailed once", async () => {
    const r = await run({ seen: inTransit });
    expect(r.cancelled).toEqual([]);
    expect(r.mails).toHaveLength(1);
    expect(r.mails[0].text).toContain("TJQJRL");
    r.db.root.online_orders_meta.waybillStops = { 1: { why: "cancelled on Shopify", at: NOW } };
    await r.tick();
    expect(r.mails).toHaveLength(1);
  });
  it("delivered long ago (an ordinary refund): untouched, and not tracked again", async () => {
    const r = await run({ seen: delivered });
    expect([r.cancelled, r.mails, r.order.courierHold, r.order.shipping.stop.state]).toEqual([[], [], undefined, "over"]);
  });
  it("cancelled while its booking was still to come: held, so it is never booked", async () => {
    const r = await run({ order: ORDER({ fulfilState: "pending", shipping: {} }) });
    expect(r.order).toMatchObject({ fulfilState: "courier_hold", courierHold: { before: "pending" }, shipping: { stop: { state: "held" } } });
  });
  it("a split with one parcel collected: the other one is cancelled, and the email names only the collected one", async () => {
    const r = await run({ order: ORDER({}, { shipments: [{ waybill: "A1" }, { waybill: "B2" }] }), seen: (w) => (w === "A1" ? inTransit : uncollected) });
    expect(r.cancelled).toEqual(["B2"]);
    expect(r.mails[0].text).toContain("A1");
    expect(r.mails[0].text).not.toContain("B2");
  });
  it("a split is never half-cancelled while the courier switch is off", async () => {
    const r = await run({ live: false, order: ORDER({}, { shipments: [{ waybill: "A1" }, { waybill: "B2" }] }), seen: (w) => (w === "A1" ? inTransit : uncollected) });
    expect([r.cancelled, r.mails, !!r.queue[1], r.order.fulfilState]).toEqual([[], [], true, "courier_hold"]);
  });
  it("a booking whose answer was lost waits for it to be found, then Junid is told", async () => {
    const lost = ORDER({ fulfilState: "courier_failed", shipping: { courierBooking: { state: "unknown" } } });
    const early = await run({ order: lost });
    expect([early.mails, !!early.queue[1], early.order.courierHold]).toEqual([[], true, undefined]);
    const late = await run({ order: lost, entry: { why: "cancelled on Shopify", at: NOW - LOST_MS } });
    expect(late.mails).toHaveLength(1);
  });
  it("an order with no courier parcel is left as it is", async () => {
    const r = await run({ order: ORDER({ shipping: {} }) });
    expect([r.order.courierHold, r.order.fulfilState]).toEqual([undefined, "done"]);
  });
  it("reads Courier Guy's status however it is written", () => {
    const at = "2026-12-04T15:05:23Z";
    expect(["Delivered", "returned to sender", "returned-to-hub", "out-for-delivery", ""].map((status) => waybillState({ status, shipment_collected_date: at }))).toEqual(["over", "over", "moving", "moving", "unknown"]);
  });
  it("sent again on purpose after a stop: left alone", async () => {
    const r = await run({ order: ORDER({}, { stop: { state: "cancelled" } }) });
    expect([r.cancelled, r.order.courierHold, r.queue?.[1]]).toEqual([[], undefined, undefined]);
  });
  it("a booking under way (the ship lock is taken): asked again next tick", async () => {
    const r = await run({ locked: true });
    expect([r.cancelled, !!r.queue[1]]).toEqual([[], true]);
  });
  it("Courier Guy gives no answer: held at once, asked again next tick", async () => {
    const r = await run({ seen: null });
    expect([r.cancelled, r.queue[1].tries, r.order.fulfilState]).toEqual([[], 1, "courier_hold"]);
  });
  it("an email that fails is sent on the next tick, once, and never blocks the next order", async () => {
    const r = await run({ seen: inTransit, mailFails: 1, more: { 2: ORDER({ orderNumber: 2 }) } });
    expect(r.mails.map((m) => m.subject.split(":")[0])).toEqual(["#2"]);
    await r.tick(); await r.tick();
    expect(r.mails.map((m) => m.subject.split(":")[0])).toEqual(["#2", "#2275"]);
  });
  it("a cancel that keeps failing: the order stays held and Junid is emailed once, after the last try", async () => {
    const r = await run({ cancelFails: true });
    for (let i = 1; i < MAX_TRIES; i++) { expect(r.mails).toHaveLength(0); await r.tick(); }
    expect(r.mails).toHaveLength(1);
    expect(r.db.root.online_orders[1]).toMatchObject({ fulfilState: "courier_hold", shipping: { stop: { state: "failed" } } });
  });
});

describe("a queued refund stop", () => {
  it("no longer asked for while it waited: cancels nothing, keeps its hold, and Junid is told once after two hours", async () => {
    const held = ORDER({ fulfilState: "courier_hold", courierHold: { at: 1, before: "done", note: "Cancelled: x. Do not hand to the courier." } });
    const go = async (entry, { cases = [], order = held, now = NOW } = {}) => {
      const db = fakeDb({ config: { shipping: { live: true } }, online_orders: { 1: order }, online_orders_meta: { waybillStops: { 1: entry } } }), mails = [], cancelled = [];
      const get = async (p) => (await db.ref(p).get()).val();
      await refundStops({ db, get, path: PATH, now, cases });
      const client = { trackShipment: async () => ({ shipments: [uncollected] }), cancelShipment: async (w) => { cancelled.push(w); return {}; } };
      await workStops({ db, get, path: PATH, client, now, send: async (m) => mails.push(m), lock: async () => "t", unlock: async () => {} });
      return [cancelled.length, mails.length, db.root.online_orders[1].fulfilState, !!db.root.online_orders_meta.waybillStops[1]];
    };
    const e = { why: "x", at: 1, refund: true };
    expect(await go(e)).toEqual([0, 0, "courier_hold", true]);
    expect(await go({ ...e, pausedAt: NOW - PAUSE_MS })).toEqual([0, 1, "courier_hold", false]);
    expect(await go({ ...e, pausedAt: NOW - PAUSE_MS }, { order: ORDER() })).toEqual([0, 0, "done", false]); // never held: ships as usual
    expect(await go({ ...e, pausedAt: NOW - 1 }, { cases: [{ orderKey: "1", lineIndex: 0, askedAt: 5 }] })).toEqual([1, 0, "courier_hold", false]); // asked for again
    expect(await go(e, { cases: Object.assign([], { partial: true }) })).toEqual([1, 0, "courier_hold", false]); // Jamie's records not readable: worked as queued
    expect(await go({ why: "cancelled on Shopify", at: 1 })).toEqual([1, 0, "courier_hold", false]);
  });
  it("a queued refund stop takes the newest request time, and a Shopify cancel replaces it", async () => {
    const db = fakeDb({});
    await requestStop(db, PATH, "1", "items", 1, { askedAt: 30, refund: true });
    await requestStop(db, PATH, "1", "whole", 2, { askedAt: 10, tell: true, refund: true });
    expect(db.root.online_orders_meta.waybillStops[1]).toEqual({ why: "whole", at: 1, askedAt: 10, tell: true, refund: true });
    await requestStop(db, PATH, "1", "items", 3, { askedAt: 30, refund: true, keep: true });
    expect(db.root.online_orders_meta.waybillStops[1]).toMatchObject({ why: "whole", askedAt: 10, tell: true });
    await requestStop(db, PATH, "1", "cancelled on Shopify", 3);
    await requestStop(db, PATH, "1", "items", 4, { askedAt: 30, refund: true });
    expect(db.root.online_orders_meta.waybillStops[1]).toEqual({ why: "cancelled on Shopify", at: 1 });
  });
});

describe("only a refund actually paid blocks (Junid, 12 Dec 2026)", () => {
  const two = (over = {}) => ({ orderNumber: 2487, status: "ready", lines: [{ source: { status: "handed" } }, { source: { status: "handed" } }], ...over });
  const paid = (lineIndex) => ({ orderKey: "1", lineIndex, amountCents: 70000, itemsPaidCents: 140000 });
  const all = { orderKey: "1", lineIndex: null, amountCents: 140000, itemsPaidCents: 140000 };
  const go = async (order, { cases = [], full = new Set() } = {}) => {
    const db = fakeDb({ online_orders: { 1: order } });
    const off = await refundedAway({ db, get: async (p) => (await db.ref(p).get()).val(), cases, full, now: NOW });
    return { off, order: db.root.online_orders[1] };
  };
  it("a payout that fails lifts its hold, and leaves any other hold alone", async () => {
    const db = fakeDb({ online_orders: { 1: two(), 2: two({ courierHold: { at: 1, note: "by hand" } }) }, online_orders_meta: { payoutHolds: { 2: true } } });
    const get = async (p) => (await db.ref(p).get()).val();
    const run = (cases) => refundedAway({ db, get, cases, now: NOW });
    await run([{ ...all, state: "EXECUTING" }]);
    expect(db.root.online_orders[1].courierHold).toBeTruthy();
    await run(Object.assign([], { partial: true }));
    expect(db.root.online_orders[1].courierHold).toBeTruthy();
    await run([]);
    expect(db.root.online_orders[1].courierHold).toBeFalsy();
    expect(db.root.online_orders[2].courierHold.note).toBe("by hand");
  });
  it("asked, approved or waiting cases are not paid states", () => {
    expect(REFUND_PAID).toEqual(["EXECUTING", "DONE"]);
  });
  it("nothing paid and Shopify not refunded: nothing is touched", async () => {
    expect((await go(two())).order.courierHold).toBeUndefined();
  });
  it("the whole unshipped order refunded (a paid case, every line, or Shopify REFUNDED): off the list", async () => {
    for (const how of [{ cases: [all] }, { cases: [paid(0), paid(1)] }, { full: new Set(["1"]) }]) {
      const r = await go(two(), how);
      expect(r.off).toEqual(["1"]);
      expect(r.order.courierHold).toMatchObject({ at: NOW, refunded: true });
    }
  });
  it("one line refunded while the rest ships: the order stays", async () => {
    expect((await go(two(), { cases: [paid(1)] })).off).toEqual([]);
    expect(refundCoversUnshipped(two(), [paid(1)])).toBe(false);
  });
  it("an order held earlier on a request only is marked refunded once the money has gone", async () => {
    const r = await go(two({ courierHold: { at: 1, note: "x" } }), { cases: [all] });
    expect(r.order.courierHold).toEqual({ at: 1, note: "x", refunded: true });
  });
  it("lines given up in store credit are no refund", () => {
    const credit = { source: { status: "resolved" }, resolution: { outcome: { kind: "store_credit" } } };
    expect(refundCoversUnshipped(two({ lines: [credit, credit] }), [])).toBe(false);
    expect(refundCoversUnshipped(two({ lines: [credit, { source: { status: "handed" } }] }), [paid(1)])).toBe(true);
  });
  it("a shipped order is left alone", async () => {
    expect((await go(two({ status: "packed", fulfilState: "done" }), { cases: [all] })).off).toEqual([]);
  });
  it("a packed parcel leaves the list only once its waybill is cancelled; with a live one its card stays", async () => {
    const e = { why: "x", at: NOW, refund: true, paid: true };
    expect((await run({ entry: e })).order.courierHold.refunded).toBe(true);
    expect((await run({ entry: e, seen: inTransit })).order.courierHold.refunded).toBeUndefined();
    const failed = await run({ entry: e, cancelFails: true });
    for (let i = 1; i < MAX_TRIES; i++) await failed.tick();
    expect(failed.db.root.online_orders[1].courierHold.refunded).toBeUndefined();
    expect((await run({ entry: { ...e, paid: false } })).order.courierHold.refunded).toBeUndefined();
    expect((await run()).order.courierHold.refunded).toBeUndefined();
  });
  it("a payout only started holds an unshipped order where it can be seen, and hides it once DONE", async () => {
    const started = await go(two(), { cases: [{ ...all, state: "EXECUTING" }] });
    expect(started.order.courierHold).toMatchObject({ note: "A refund payout for this order has been started." });
    expect(started.order.courierHold.refunded).toBeUndefined();
    expect((await go(started.order, { cases: [{ ...all, state: "DONE" }] })).order.courierHold.refunded).toBe(true);
  });
});

describe("the refund list", () => {
  const line = (lineIndex) => ({ orderKey: "1", lineIndex, amountCents: 70000, itemsPaidCents: 148000 });
  const whole = (amountCents) => ({ orderKey: "1", lineIndex: null, amountCents, itemsPaidCents: 148000 });
  it("covers the parcel only when everything in it is refunded", () => {
    const two = ORDER({ packedLines: [true, true], lines: [{ source: { status: "handed" } }, { source: { status: "handed" } }] });
    expect(refundCoversParcel(two, [line(0)])).toBe(false);
    expect(refundCoversParcel(two, [line(0), line(1)])).toBe(true);
    expect(refundCoversParcel(two, [whole(148000)])).toBe(true);
    expect(refundCoversParcel(two, [whole(65000)])).toBe(false); // #2374: one item's refund filed for the order
    expect(refundCoversParcel(ORDER(), [line(1)])).toBe(false); // the missing cap is refunded, the pair ships
    expect(refundCoversParcel(two, [])).toBe(false);
  });
  it("a refund asked for after the courier had the parcel is an ordinary return; one asked for before it is not", async () => {
    const collected = Date.parse(inTransit.shipment_collected_date);
    const later = await run({ seen: inTransit, entry: { why: "x", at: NOW, askedAt: collected + 1 } });
    expect([later.mails, later.order.courierHold]).toEqual([[], undefined]);
    const before = await run({ seen: inTransit, entry: { why: "x", at: NOW, askedAt: collected - 1 } });
    expect(before.mails).toHaveLength(1);
  });
  it("queues a covered parcel, and leaves one with no live booking or already stopped", async () => {
    const go = async (order) => {
      const db = fakeDb({ online_orders: { 1: order } });
      await refundStops({ db, get: async (p) => (await db.ref(p).get()).val(), path: PATH, cases: [line(0)], now: NOW });
      return !!db.root.online_orders_meta?.waybillStops?.[1];
    };
    expect(await go(ORDER())).toBe(true);
    expect(await go(ORDER({}, { bookedAt: REFUND_RULE_FROM - 1 }))).toBe(false);
    expect(await go(ORDER({}, { cancelledAt: NOW }))).toBe(false);
    expect(await go(ORDER({}, { stop: { state: "cancelled" } }))).toBe(false);
  });
  it("reads the parcel from the packer's ticks, else from the lines still on the order", () => {
    expect(parcelLines(ORDER())).toEqual([0]);
    expect(parcelLines(ORDER({ packedLines: undefined }))).toEqual([0]);
    expect(liveWaybills(ORDER({}, { provider: "own" }))).toEqual([]);
  });
});

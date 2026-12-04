// A cancelled order's waybill is cancelled at once (#2275, 4 Dec 2026) — fakes only, never the network.
import { describe, it, expect } from "vitest";
import { liveWaybills, parcelLines, refundCoversParcel, refundStops, workStops, MAX_TRIES } from "./stopCancelled.mjs";
import { fakeDb } from "./fakeDb.testutil.mjs";

const PATH = "online_orders_meta/waybillStops";
const NOW = 1_796_400_000_000;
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

async function run({ order = ORDER(), entry = { why: "cancelled on Shopify", at: NOW }, seen = uncollected, cancelFails = false, locked = false } = {}) {
  const db = fakeDb({ config: { shipping: { live: true } }, online_orders: { 1: order }, online_orders_meta: { waybillStops: { 1: entry } } });
  const cancelled = [], mails = [];
  const client = {
    trackShipment: async () => ({ shipments: seen ? [seen] : [] }),
    cancelShipment: async (w) => { if (cancelFails) throw Object.assign(new Error("refused"), { status: 400 }); cancelled.push(w); return {}; },
  };
  const tick = () => workStops({ db, get: async (p) => (await db.ref(p).get()).val(), path: PATH, client, now: NOW, send: async (m) => mails.push(m), lock: async () => (locked ? null : "t"), unlock: async () => {} });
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
  it("delivered long ago (an ordinary refund): untouched", async () => {
    const r = await run({ seen: delivered });
    expect([r.cancelled, r.mails, r.order.courierHold]).toEqual([[], [], undefined]);
  });
  it("booked after the Shopify cancel was booked on purpose (#2771): untouched", async () => {
    const r = await run({ entry: { why: "cancelled on Shopify", at: NOW, cancelledAt: NOW - 5000 } });
    expect([r.cancelled, r.order.courierHold, r.queue?.[1]]).toEqual([[], undefined, undefined]);
  });
  it("Courier Guy gives no answer, or a booking is under way: asked again next tick", async () => {
    for (const o of [{ seen: null }, { locked: true }]) {
      const r = await run(o);
      expect(r.cancelled).toEqual([]);
      expect(r.queue[1]).toBeTruthy();
    }
  });
  it("a cancel that keeps failing: the order stays held and Junid is emailed once, after the last try", async () => {
    const r = await run({ cancelFails: true });
    for (let i = 1; i < MAX_TRIES; i++) { expect(r.mails).toHaveLength(0); await r.tick(); }
    expect(r.mails).toHaveLength(1);
    expect(r.db.root.online_orders[1]).toMatchObject({ fulfilState: "courier_hold", shipping: { stop: { state: "failed" } } });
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
  it("queues a covered parcel, and leaves one with no live booking or already stopped", async () => {
    const go = async (order) => {
      const db = fakeDb({ online_orders: { 1: order } });
      await refundStops({ db, get: async (p) => (await db.ref(p).get()).val(), path: PATH, cases: [line(0)], now: NOW });
      return !!db.root.online_orders_meta?.waybillStops?.[1];
    };
    expect(await go(ORDER())).toBe(true);
    expect(await go(ORDER({}, { cancelledAt: NOW }))).toBe(false);
    expect(await go(ORDER({}, { stop: { state: "cancelled" } }))).toBe(false);
  });
  it("reads the parcel from the packer's ticks, else from the lines still on the order", () => {
    expect(parcelLines(ORDER())).toEqual([0]);
    expect(parcelLines(ORDER({ packedLines: undefined }))).toEqual([0]);
    expect(liveWaybills(ORDER({}, { provider: "own" }))).toEqual([]);
  });
});

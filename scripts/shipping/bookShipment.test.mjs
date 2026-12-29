// bookShipment / cancelShipment — recorded fixtures only, never the network.
//
// THE GUARD. With /config/shipping/live anything but the boolean true, no
// code path may reach client.createShipment or client.cancelShipment. The
// "live-flag guard" block below drives every live value that is NOT true
// through every order shape and fails on the first shipment call.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { bookShipment, cancelShipment, readLive } from "./bookShipment.mjs";
import { fakeDb } from "./fakeDb.testutil.mjs";
import doorCpt from "./fixtures/rates-door-capetown.json";
import lockerCpt from "./fixtures/rates-locker-capetown.json";
import shipmentLocker from "./fixtures/shipment-locker.json";

const CONTACT = { name: "The Marathon", mobile_number: "0310000000", email: "" };

function fakeClient({ createResult = shipmentLocker, createError = null } = {}) {
  const calls = [];
  return {
    calls,
    shipmentCalls: () => calls.filter((c) => c[0] !== "getRates"),
    getRates: async (body) => { calls.push(["getRates", body]); return body.collection_pickup_point_id ? lockerCpt : doorCpt; },
    createShipment: async (body) => { calls.push(["createShipment", body]); if (createError) throw createError; return createResult; },
    cancelShipment: async (ref) => { calls.push(["cancelShipment", ref]); return { ok: true }; },
  };
}

const ORDER = (over = {}) => ({
  key: "1001",
  orderNumber: 1801, shopifyGid: "gid://shopify/Order/1001", // no ref since 2026-10-21
  lines: [{ category: "Footwear", subcategory: "Sneakers", name: "Runner", size: "9", qty: 1 }],
  shipping: { address: { street: "5 Esplanade Road", suburb: "Century City", city: "Cape Town", province: "Western Cape", zip: "7441" } },
  customer: { name: "A Customer", phone: "0820000000", email: "a@example.com" },
  ...over,
});
const DOOR_ORDER = () => ORDER({ lines: [{ category: "Footwear", subcategory: "Sneakers", name: "Runner", size: "10", qty: 10 }] });

const db = (live, extra = {}) => fakeDb({
  config: { shipping: { deliveryMode: "door", ...(live === undefined ? {} : { live }), collectionContact: CONTACT } },
  online_orders: { 1001: ORDER() },
  ...extra,
});
const deps = (d, client, logs = []) => ({ db: d, client, geocoder: async () => null, log: (l) => logs.push(l), now: () => 1_700_000_000_000 }); // no map service: a refused door finds no locker

let fetchSpy;
beforeEach(() => { fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("NETWORK IS FORBIDDEN IN TESTS"); }); });
afterEach(() => fetchSpy.mockRestore());

describe("readLive", () => {
  it.each([[undefined, false], [false, false], [null, false], ["true", false], [1, false], [{}, false], [true, true]])(
    "live=%j → %s", async (live, expected) => expect(await readLive(db(live))).toBe(expected));
});

describe("bookShipment — dry run (live off)", () => {
  it("logs and returns the exact payload, makes no shipment call", async () => {
    const client = fakeClient();
    const logs = [];
    const res = await bookShipment(ORDER(), deps(db(false), client, logs));
    expect(client.shipmentCalls()).toEqual([]);
    expect(res.skipped).toBe(true);
    expect(res.dryRun).toEqual({
      collection_address: expect.objectContaining({ company: "Bhoola Centre Shop Nr 9", code: "4001" }),
      collection_contact: CONTACT,
      delivery_address: { type: "residential", company: "", street_address: "5 Esplanade Road", local_area: "Century City", city: "Cape Town", zone: "WC", country: "ZA", code: "7441" },
      delivery_contact: { name: "A Customer", mobile_number: "0820000000", email: "a@example.com" },
      // The small parcel, always (Junid, 29 Dec 2026).
      parcels: [{ parcel_description: "Retail", submitted_length_cm: 34, submitted_width_cm: 23, submitted_height_cm: 13, submitted_weight_kg: 1.5 }],
      // Door-to-door: the cheapest door service quoted (Cape Town → ECO).
      service_level_code: "ECO",
      customer_reference: "#1801",
      customer_reference_name: "Order no.",
      mute_notifications: false,
    });
    expect(logs.join("\n")).toContain("DRY RUN");
    expect(logs.join("\n")).toContain(JSON.stringify(res.dryRun));
  });

  it("ten pairs = ONE shipment of ONE small parcel (Junid, 29 Dec 2026), door-to-door on the cheapest door service", async () => {
    const client = fakeClient();
    const res = await bookShipment(DOOR_ORDER(), deps(db(false), client));
    expect(res.dryRun.parcels).toHaveLength(1);
    expect(res.dryRun.parcels[0]).toMatchObject({ submitted_length_cm: 34, submitted_width_cm: 23, submitted_height_cm: 13, submitted_weight_kg: 1.5 });
    // what the goods really are is kept beside it, for the comparison only
    expect(res.parcel.estimated[0]).toMatchObject({ kind: "shoebox", pairs: 10, lengthCm: 34, widthCm: 46, heightCm: 65 });
    expect(res.dryRun.service_level_code).toBe("ECO");
    expect(res.dryRun).not.toHaveProperty("collection_pickup_point_id");
    expect(res.quote).toMatchObject({ mode: "door", code: "ECO" });
  });

  it("with the drop box switched ON, a one-parcel order may go from a locker", async () => {
    const client = fakeClient();
    const d = fakeDb({ config: { shipping: { deliveryMode: "door", live: false, collectionContact: CONTACT, dropBox: { enabled: true } } }, online_orders: { 1001: { shopifyGid: "gid://shopify/Order/1001" } } });
    const res = await bookShipment(ORDER(), deps(d, client));
    expect(client.calls.map((c) => c[0])).toEqual(["getRates", "getRates"]);
    expect(res.dryRun).toMatchObject({ collection_pickup_point_id: "CG0000", service_level_code: "L2DM - ECO" });
  });

  it("an empty collection contact still dry-runs, naming what would stop a live booking", async () => {
    const d = fakeDb({ config: { shipping: { deliveryMode: "door" } }, online_orders: {} });
    const res = await bookShipment(ORDER(), deps(d, fakeClient()));
    expect(res.dryRun).toBeTruthy();
    expect(res.liveBlockers).toEqual(["collection_contact"]);
  });

  it("refuses an order with no address before pricing anything", async () => {
    const client = fakeClient();
    const res = await bookShipment(ORDER({ shipping: {} }), deps(db(false), client));
    expect(res).toMatchObject({ skipped: true });
    expect(res.reason).toMatch(/street_address, city, code/);
    expect(client.calls).toEqual([]);
  });

  it("rates are allowed with live off (they book nothing)", async () => {
    const client = fakeClient();
    await bookShipment(ORDER(), deps(db(false), client));
    expect(client.calls.map((c) => c[0])).toEqual(["getRates"]); // door-to-door: one quote
  });

  it("writes nothing to the order", async () => {
    const d = db(false);
    await bookShipment(ORDER(), deps(d, fakeClient()));
    expect(d.writes).toEqual([]);
  });
});

describe("THE LIVE-FLAG GUARD — no shipment call can be reached unless live === true", () => {
  const NOT_LIVE = [undefined, false, null, "true", "yes", 1, 0, {}, []];
  const ORDERS = [
    ["locker", ORDER()],
    ["door", DOOR_ORDER()],
    ["booked", ORDER({ shipping: { ...ORDER().shipping, provider: "courier_guy", shipmentId: 1, waybill: "LD-X", trackingReference: "X" } })],
    ["oversize", ORDER({ lines: [{ category: "Accessories", subcategory: "Bags", qty: 30 }] })],
  ];
  for (const live of NOT_LIVE) {
    for (const [name, order] of ORDERS) {
      it(`live=${JSON.stringify(live)} · ${name}: bookShipment and cancelShipment make no shipment call`, async () => {
        const client = fakeClient();
        await bookShipment(order, deps(db(live), client)).catch(() => {});
        await cancelShipment(order, deps(db(live), client)).catch(() => {});
        expect(client.shipmentCalls()).toEqual([]);
      });
    }
  }
});

describe("a suburb TCG can't place (order #1862)", () => {
  // TCG answers 200 with rates: null for a suburb it can't match.
  const suburbBlind = () => {
    const client = fakeClient();
    client.getRates = async (body) => {
      client.calls.push(["getRates", body]);
      return body.delivery_address.local_area === body.delivery_address.city ? doorCpt : { message: "Success", rates: null };
    };
    return client;
  };
  const ODD = () => ORDER({ shipping: { address: { street: "5 Esplanade Road", suburb: "Department of Transport", city: "Cape Town", province: "Western Cape", zip: "7441" } } });

  it("asks again with the town as the suburb, and books with the address that priced", async () => {
    const d = db(true, { online_orders: { 1001: ODD() } });
    const client = suburbBlind();
    await bookShipment(ODD(), deps(d, client));
    expect(client.calls.filter((c) => c[0] === "getRates").map((c) => c[1].delivery_address.local_area)).toEqual(["Department of Transport", "Cape Town"]);
    const created = client.shipmentCalls()[0][1];
    expect(created.delivery_address).toMatchObject({ local_area: "Cape Town", city: "Cape Town", street_address: "5 Esplanade Road" });
  });

  it("no second ask when the suburb already IS the town; still refused when nothing prices", async () => {
    const client = fakeClient();
    client.getRates = async (body) => { client.calls.push(["getRates", body]); return { rates: null }; };
    const res = await bookShipment(ODD(), deps(db(true, { online_orders: { 1001: ODD() } }), client));
    expect(res).toMatchObject({ skipped: true, reason: expect.stringMatching(/no usable rate/) });
    expect(client.calls.filter((c) => c[0] === "getRates")).toHaveLength(2);
    expect(client.shipmentCalls()).toEqual([]);
    const client2 = fakeClient();
    client2.getRates = async (body) => { client2.calls.push(["getRates", body]); return { rates: null }; };
    const SAME = ORDER({ shipping: { address: { street: "5 Esplanade Road", suburb: "Cape Town", city: "Cape Town", province: "Western Cape", zip: "7441" } } });
    await bookShipment(SAME, deps(db(true, { online_orders: { 1001: SAME } }), client2));
    expect(client2.calls.filter((c) => c[0] === "getRates")).toHaveLength(1);
  });
});

describe("bookShipment — live", () => {
  it("creates once, writes {provider, shipmentId, waybill, service, parcel, cost, bookedAt} to the order", async () => {
    const d = db(true);
    const client = fakeClient();
    const res = await bookShipment(ORDER(), deps(d, client));
    expect(client.shipmentCalls().map((c) => c[0])).toEqual(["createShipment"]);
    expect(client.shipmentCalls()[0][1].customer_reference).toBe("#1801");
    expect(res).toEqual({
      provider: "courier_guy", shipmentId: 0, waybill: "LD-TEST01", trackingReference: "TEST01",
      service: "L2DS - ECO", parcel: expect.objectContaining({ parcelCount: 1 }), cost: 100, bookedAt: 1_700_000_000_000,
      // the quote's make-up, for the >R250 email (costAlert.mjs)
      priced: expect.objectContaining({ quoted: 100, mode: "door", base: 100, chargedKg: 3, actualKg: 2, surcharges: expect.any(Array), adjustments: expect.any(Array) }),
      // every service quoted, cheapest first (Junid, 6 Nov 2026: "record the quote list on the order")
      quotes: expect.arrayContaining([expect.objectContaining({ mode: "door", code: "ECO", rate: 100 })]),
    });
    expect(res.quotes.map((q) => q.rate)).toEqual([...res.quotes.map((q) => q.rate)].sort((a, b) => a - b));
    expect(d.root.online_orders["1001"].shipping.quotes).toEqual(res.quotes);
    // A fixed declaration: no rule version, so the reconciliation loop never learns a size from it.
    expect(d.root.online_orders["1001"].shipping.parcel.ruleVersion).toBeUndefined();
    expect(d.root.online_orders["1001"].shipping).toMatchObject({ provider: "courier_guy", waybill: "LD-TEST01", courierBooking: { state: "booked" } });
  });

  it("an order already carrying a shipmentId is never booked again", async () => {
    const client = fakeClient();
    const res = await bookShipment(ORDER({ shipping: { ...ORDER().shipping, shipmentId: 9 } }), deps(db(true), client));
    expect(res.reason).toBe("already booked");
    expect(client.calls).toEqual([]);
  });

  it("a held claim (another packer, or a lost response) blocks a second booking", async () => {
    for (const state of ["booking", "unknown", "booked"]) {
      const d = db(true, { online_orders: { 1001: { shopifyGid: "gid://shopify/Order/1001", shipping: { courierBooking: { state } } } } });
      const client = fakeClient();
      const res = await bookShipment(ORDER(), deps(d, client));
      expect(res.reason).toBe(`booking already ${state}`);
      expect(client.shipmentCalls()).toEqual([]);
    }
  });

  it("a 4xx releases the claim as failed (re-bookable); a 5xx/timeout leaves it unknown", async () => {
    const bad = Object.assign(new Error("HTTP 400 invalid"), { status: 400 });
    const d1 = db(true);
    await expect(bookShipment(ORDER(), deps(d1, fakeClient({ createError: bad })))).rejects.toThrow(/400/);
    expect(d1.root.online_orders["1001"].shipping.courierBooking.state).toBe("failed");
    const d2 = db(true);
    await expect(bookShipment(ORDER(), deps(d2, fakeClient({ createError: Object.assign(new Error("HTTP 502"), { status: 502 }) })))).rejects.toThrow();
    expect(d2.root.online_orders["1001"].shipping.courierBooking.state).toBe("unknown");
    // failed → a retry may book
    const client = fakeClient();
    await bookShipment(ORDER(), deps(d1, client));
    expect(client.shipmentCalls()).toHaveLength(1);
  });

  it("refuses live without a collection contact", async () => {
    const d = fakeDb({ config: { shipping: { deliveryMode: "door", live: true } }, online_orders: { 1001: { shopifyGid: "gid://shopify/Order/1001" } } });
    const client = fakeClient();
    expect((await bookShipment(ORDER(), deps(d, client))).reason).toBe("collection_contact");
    expect(client.shipmentCalls()).toEqual([]);
  });

  // Junid, 29 Dec 2026: "A booking must NEVER fail or wait because 'no standard box fits' or because of estimated size or weight."
  it.each([
    ["#3252: 17 mixed items", [{ category: "Footwear", subcategory: "Sneakers", size: "9", qty: 5 }, { category: "Accessories", subcategory: "Bags", qty: 6 }, { category: "Clothing", subcategory: "Tracksuits & Sets", qty: 6 }]],
    ["12 tracksuits", [{ category: "Clothing", subcategory: "Tracksuits & Sets", qty: 12 }]],
    ["60 bags, 30 kg", [{ category: "Accessories", subcategory: "Bags", qty: 60 }]],
    ["40 pairs", [{ category: "Footwear", subcategory: "Sneakers", size: "9", qty: 40 }]],
    ["one cap", [{ category: "Clothing", subcategory: "Caps & Hats", qty: 1 }]],
  ])("%s: booked, one small parcel, quoted as the same small parcel", async (_name, lines) => {
    const client = fakeClient();
    const res = await bookShipment(ORDER({ lines }), deps(db(true), client));
    expect(res.waybill).toBe("LD-TEST01");
    const creates = client.shipmentCalls();
    expect(creates).toHaveLength(1);
    expect(creates[0][1].parcels).toEqual([{ parcel_description: "Retail", submitted_length_cm: 34, submitted_width_cm: 23, submitted_height_cm: 13, submitted_weight_kg: 1.5 }]);
    for (const [name, body] of client.calls) if (name === "getRates") expect(body.parcels).toEqual(creates[0][1].parcels);
  });

  it("an estimate that cannot be worked out (a broken box list) never stops a booking; an order with nothing to ship still does", async () => {
    const broken = fakeDb({ config: { shipping: { deliveryMode: "door", live: true, collectionContact: CONTACT, boxes: { a: 1 } } }, online_orders: { 1001: { shopifyGid: "gid://shopify/Order/1001" } } });
    const client = fakeClient();
    const res = await bookShipment(ORDER({ lines: [{ category: "Accessories", subcategory: "Bags", qty: 30 }] }), deps(broken, client));
    expect(res.waybill).toBe("LD-TEST01");
    expect(res.parcel.estimated).toEqual([]);
    await expect(bookShipment(ORDER({ lines: [] }), deps(db(true), client))).rejects.toThrow(/no units to ship/);
    expect(client.shipmentCalls()).toHaveLength(1);
  });

  it("an illegal order key is refused before anything", async () => {
    const client = fakeClient();
    await expect(bookShipment({ ...ORDER(), key: "a/b" }, deps(db(true), client))).rejects.toThrow(/not an \/online_orders key/);
    expect(client.calls).toEqual([]);
  });
});

describe("cancelShipment", () => {
  const BOOKED = () => ORDER({ shipping: { provider: "courier_guy", shipmentId: 5, waybill: "LD-TEST01", trackingReference: "TEST01" } });

  it("dry run returns the payload and calls nothing", async () => {
    const client = fakeClient();
    expect(await cancelShipment(BOOKED(), deps(db(false), client))).toEqual({ skipped: true, dryRun: { tracking_reference: "TEST01" } });
    expect(client.calls).toEqual([]);
  });

  it("live cancels by tracking reference and stamps the order", async () => {
    const d = db(true);
    const client = fakeClient();
    const res = await cancelShipment(BOOKED(), deps(d, client));
    expect(client.calls).toEqual([["cancelShipment", "TEST01"]]);
    expect(res.cancelledAt).toBe(1_700_000_000_000);
    expect(d.root.online_orders["1001"].shipping.courierBooking.state).toBe("cancelled");
  });

  it("no booking / already cancelled → nothing", async () => {
    const client = fakeClient();
    expect((await cancelShipment(ORDER(), deps(db(true), client))).reason).toMatch(/no Courier Guy booking/);
    expect((await cancelShipment(ORDER({ shipping: { ...BOOKED().shipping, cancelledAt: 1 } }), deps(db(true), client))).reason).toBe("already cancelled");
    expect(client.calls).toEqual([]);
  });
});

describe("the website-order ingester's real shape (feat/online-orders orderModel.mjs)", () => {
  // /online_orders/{Shopify order id}; ref is a FIELD (the code "KQZ"), lines carry pid.
  const INGESTED = () => ({
    orderNumber: 1042, shopifyGid: "gid://shopify/Order/5551234", shopifyName: "#1042", // no ref: orders since 2026-10-21 have none
    customer: { name: "Ann Bee", phone: "+27820000000", email: "ann@example.com" },
    shipping: { address: { name: "Ann Bee", address1: "5 Esplanade Road", address2: "Century City", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa", phone: "+27820000000" } },
    lines: [{ pid: "p_x", title: "Item 7", category: "Clothing", size: "32", qty: 2 }],
  });

  it("keys by the Shopify id, references by the Shopify order number, classifies from /products/{pid}", async () => {
    const d = fakeDb({
      config: { shipping: { deliveryMode: "door", live: true, collectionContact: CONTACT } },
      products: { p_x: { name: "Item 7", category: "Clothing", subcategory: "Jeans & Denim" } },
      online_orders: { 5551234: { orderNumber: 1042, shopifyGid: "gid://shopify/Order/5551234" } },
    });
    const client = fakeClient();
    await bookShipment(INGESTED(), deps(d, client));
    const body = client.shipmentCalls()[0][1];
    expect(body.customer_reference).toBe("#1042"); // owner decision 2026-10-21: the Shopify number, never a code
    expect(body.delivery_address).toMatchObject({ street_address: "5 Esplanade Road, Century City", zone: "WC", country: "ZA", code: "7441" });
    expect(body.delivery_contact).toEqual({ name: "Ann Bee", mobile_number: "+27820000000", email: "ann@example.com" });
    expect(body.parcels[0]).toMatchObject({ submitted_length_cm: 34, submitted_width_cm: 23, submitted_height_cm: 13, submitted_weight_kg: 1.5 });
    // "Item 7" says nothing; /products/p_x says jeans → 2 × 0.5 kg in the flat courier bag (0.05 kg), 8 cm: kept, not declared
    expect(d.root.online_orders["5551234"].shipping.parcel.estimated[0]).toMatchObject({ kind: "flatBag", lengthCm: 41, widthCm: 34, heightCm: 8, actualKg: 1.05 });
    expect(d.root.online_orders["5551234"].shipping.provider).toBe("courier_guy");
    expect(d.root.online_orders["KQZ"]).toBeUndefined();
  });

  it("an order with no key at all is refused before any call — the ref is never used as a key", async () => {
    const client = fakeClient();
    const { shopifyGid, ...noKey } = INGESTED();
    await expect(bookShipment(noKey, deps(db(true), client))).rejects.toThrow(/no \/online_orders key/);
    expect(client.calls).toEqual([]);
  });
});

describe("review hardening (Sonnet architect review, PR #774)", () => {
  it("a code passed as the key is refused before any call", async () => {
    const client = fakeClient();
    await expect(bookShipment({ ...ORDER(), key: "KQZ" }, deps(db(true), client))).rejects.toThrow(/not an \/online_orders key/);
    expect(client.calls).toEqual([]);
  });

  it("no order at the key → refused, nothing minted, no shipment call", async () => {
    const d = fakeDb({ config: { shipping: { deliveryMode: "door", live: true, collectionContact: CONTACT } } });
    const client = fakeClient();
    expect((await bookShipment(ORDER({ key: "999" }), deps(d, client))).reason).toBe("no order at /online_orders/999");
    expect(client.shipmentCalls()).toEqual([]);
    expect(d.root.online_orders).toBeUndefined();
  });

  it("live switched off after the claim → no create, claim released", async () => {
    const d = db(true);
    const client = fakeClient();
    const realGet = d.ref;
    let liveReads = 0;
    d.ref = (path) => {
      const r = realGet(path);
      if (path !== "config/shipping/live") return r;
      return { ...r, get: async () => { liveReads++; return { exists: () => true, val: () => liveReads === 1 } ; } };
    };
    const res = await bookShipment(ORDER(), deps(d, client));
    expect(res.dryRun).toBeTruthy();
    expect(client.shipmentCalls()).toEqual([]);
    expect(d.root.online_orders["1001"].shipping.courierBooking.state).toBe("failed");
  });

  it("a quote over the spend ceiling is refused live, named in a dry run", async () => {
    const client = fakeClient();
    const low = (live) => fakeDb({ config: { shipping: { deliveryMode: "door", live, collectionContact: CONTACT, maxChargeRand: 50 } }, online_orders: { 1001: { shopifyGid: "gid://shopify/Order/1001" } } });
    expect((await bookShipment(ORDER(), deps(low(true), client))).reason).toMatch(/over the R50 ceiling/);
    expect((await bookShipment(ORDER(), deps(low(false), client))).liveBlockers).toEqual(["quote R100.00 is over the R50 ceiling"]);
    expect(client.shipmentCalls()).toEqual([]);
  });

  it("a 408 leaves the claim UNKNOWN (the create may have run)", async () => {
    const d = db(true);
    await expect(bookShipment(ORDER(), deps(d, fakeClient({ createError: Object.assign(new Error("HTTP 408"), { status: 408 }) })))).rejects.toThrow();
    expect(d.root.online_orders["1001"].shipping.courierBooking.state).toBe("unknown");
  });

  it("a booked waybill whose record write fails is kept on the claim and returned", async () => {
    const d = db(true);
    const realRef = d.ref;
    d.ref = (path) => {
      const r = realRef(path);
      return path === "online_orders/1001/shipping" ? { ...r, update: async () => { throw new Error("write refused"); } } : r;
    };
    const logs = [];
    const res = await bookShipment(ORDER(), deps(d, fakeClient(), logs));
    expect(res.waybill).toBe("LD-TEST01");
    expect(d.root.online_orders["1001"].shipping.courierBooking).toMatchObject({ state: "booked", waybill: "LD-TEST01" });
    expect(logs.join("\n")).toContain("BOOKED BUT NOT RECORDED LD-TEST01");
  });

  it("a non-finite charge is recorded as null, never NaN", async () => {
    const d = db(true);
    const res = await bookShipment(ORDER(), deps(d, fakeClient({ createResult: { id: 7, short_tracking_reference: "ABC", charged_amount: "n/a", rate: "n/a" } })));
    expect(res.cost).toBeNull();
    expect(res.waybill).toBe("ABC");
  });
});

describe("CodeRabbit review (PR #774)", () => {
  it("a create response naming no shipment holds the claim as unknown and throws", async () => {
    for (const createResult of [null, "", {}, { message: "ok" }]) {
      const d = db(true);
      await expect(bookShipment(ORDER(), deps(d, fakeClient({ createResult })))).rejects.toThrow(/named no shipment/);
      expect(d.root.online_orders["1001"].shipping.courierBooking.state).toBe("unknown");
      expect(d.root.online_orders["1001"].shipping.provider).toBeUndefined();
    }
  });

  it("a failed cancel is recorded (refused vs unknown) and rethrown", async () => {
    const BOOKED = ORDER({ shipping: { provider: "courier_guy", shipmentId: 5, waybill: "LD-1", trackingReference: "T1" } });
    for (const [status, state] of [[400, "refused"], [502, "unknown"], [408, "unknown"]]) {
      const d = db(true);
      const client = { ...fakeClient(), cancelShipment: async () => { throw Object.assign(new Error(`HTTP ${status}`), { status }); } };
      await expect(cancelShipment(BOOKED, deps(d, client))).rejects.toThrow();
      expect(d.root.online_orders["1001"].shipping.cancel.state).toBe(state);
      expect(d.root.online_orders["1001"].shipping.cancelledAt).toBeUndefined();
    }
  });
});

describe("an order pulled in after 2026-10-21 has no ref", () => {
  it("is still booked live — the existence gate reads shopifyGid, never ref (Fable review, PR #779)", async () => {
    const d = fakeDb({
      config: { shipping: { deliveryMode: "door", live: true, collectionContact: CONTACT } },
      products: { p_x: { name: "Item 7", category: "Clothing", subcategory: "Jeans & Denim" } },
      online_orders: { 5551234: { orderNumber: 1042, shopifyGid: "gid://shopify/Order/5551234" } },
    });
    const client = fakeClient();
    const out = await bookShipment({ ...ORDER(), key: "5551234", shopifyGid: "gid://shopify/Order/5551234", orderNumber: 1042 }, deps(d, client));
    expect(out.skipped).toBeFalsy();
    expect(client.shipmentCalls()).toHaveLength(1);
    expect(client.shipmentCalls()[0][1].customer_reference).toBe("#1042");
  });
});

// An online exchange's replacement (Jimmy, marathon-dm-agent src/jimmy/reserve.js):
// key exchange-<orderNumber>-<paidAtMs>, no shopifyGid. Same code path as a
// website order; only the key, label and phone come from the exchange record.
describe("an online exchange record (exchange-<n>-<ms>)", () => {
  const EX = "exchange-1789-1761800000000";
  const EXCHANGE = (over = {}) => ({
    key: EX,
    orderNumber: "1789-EX", shopifyName: "#1789-EX",
    customer: { name: "Thandi M" },
    shipping: { address: { street: "5 Esplanade Road", suburb: "Century City", city: "Cape Town", province: "Western Cape", zip: "7441", phone: "0829999999" } },
    lines: [{ category: "Footwear", subcategory: "Sneakers", name: "Runner", size: "9", qty: 1, unitPriceCents: 0 }],
    exchange: { kind: "size", paidCents: 21800, paidAt: 1761800000000, contactPhone: "+27821234567", relatedOrders: ["1001"] },
    ...over,
  });
  const exDb = (live, rec = EXCHANGE()) => fakeDb({
    config: { shipping: { deliveryMode: "door", live, collectionContact: CONTACT } },
    online_orders: { [EX]: (({ key, ...r }) => r)(rec) },
  });

  it("is accepted and booked live with the record's address, exchange.contactPhone and shopifyName", async () => {
    const d = exDb(true);
    const client = fakeClient();
    const res = await bookShipment(EXCHANGE(), deps(d, client));
    expect(res.skipped).toBeFalsy();
    const sent = client.shipmentCalls();
    expect(sent.map((c) => c[0])).toEqual(["createShipment"]);
    expect(sent[0][1]).toMatchObject({
      customer_reference: "#1789-EX",
      customer_reference_name: "Order no.",
      delivery_contact: { name: "Thandi M", mobile_number: "+27821234567", email: "" },
      delivery_address: { street_address: "5 Esplanade Road", local_area: "Century City", city: "Cape Town", zone: "WC", code: "7441" },
      service_level_code: "ECO",
    });
    // The same booking record as a website order, at the exchange's own key.
    expect(d.root.online_orders[EX].shipping).toMatchObject({ provider: "courier_guy", waybill: "LD-TEST01", bookedAt: 1_700_000_000_000, courierBooking: { state: "booked" } });
    expect(d.root.online_orders[EX].shopifyGid).toBeUndefined();
  });

  it("dry run (live off) shows the same payload and books nothing", async () => {
    const client = fakeClient();
    const res = await bookShipment(EXCHANGE(), deps(exDb(false), client));
    expect(client.shipmentCalls()).toEqual([]);
    expect(res.dryRun).toMatchObject({ customer_reference: "#1789-EX", delivery_contact: { mobile_number: "+27821234567" } });
  });

  it("an email on the record goes too; with no contactPhone the record's own phone is used", async () => {
    const client = fakeClient();
    const res = await bookShipment(EXCHANGE({ email: "t@example.com", exchange: { paidAt: 1 } }), deps(exDb(false), client));
    expect(res.dryRun.delivery_contact).toEqual({ name: "Thandi M", mobile_number: "0829999999", email: "t@example.com" });
  });

  it("an exchange key with no paid record behind it is refused live, nothing minted", async () => {
    const d = fakeDb({ config: { shipping: { deliveryMode: "door", live: true, collectionContact: CONTACT } } });
    const client = fakeClient();
    expect((await bookShipment(EXCHANGE(), deps(d, client))).reason).toBe(`no order at /online_orders/${EX}`);
    expect(client.shipmentCalls()).toEqual([]);
    expect(d.root.online_orders).toBeUndefined();
  });

  it.each(["exchange-1789", "exchange-abc-1", "exchange-1789-1761800000000-x", "xexchange-1-2", "refund-1789-1", "1789-EX", "#1789-EX"])(
    "a random non-numeric key %j is still refused before any call", async (key) => {
      const client = fakeClient();
      await expect(bookShipment({ ...EXCHANGE(), key }, deps(exDb(true), client))).rejects.toThrow(/not an \/online_orders key/);
      expect(client.calls).toEqual([]);
    });

  it("a numeric order is unchanged: its reference is still #<orderNumber> and its phone the customer's", async () => {
    const client = fakeClient();
    const res = await bookShipment(ORDER({ exchange: { contactPhone: "+27000000000" }, shopifyName: "#9999" }), deps(db(false), client));
    expect(res.dryRun.customer_reference).toBe("#1801");
    expect(res.dryRun.delivery_contact.mobile_number).toBe("0820000000");
  });
});

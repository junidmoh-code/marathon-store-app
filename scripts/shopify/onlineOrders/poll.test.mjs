import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { runOrdersPoll, attentionMail, ATTENTION_SWEEP_MS, SHIP_LOCKS_PATH, FUNDS_START_BY_MS, fundsCutoffs } from "./poll.mjs";
import { fundsRefused, fundsRetryRound, claimFundsRetry, fundsMailRepeats, FUNDS_RETRY_AFTER_MS, FUNDS_MAIL_EVERY_MS } from "../../shipping/bookShipment.mjs";
import { candidateCode } from "./orderRefs.mjs";
// The hub-unit code poll.mjs mints for order 9001 line i, unit u, routeGen g (attempt k).
const C = (i, u = 0, g = 0, k = 0, id = "9001") => candidateCode(`${id}:${i}:${u}:${g}`, k);
import { hubOrderRecord } from "./orderModel.mjs";
import { fakeDb, increment } from "./fakeDb.testutil.mjs";

// Every escalateOrder call the poller makes, with the order it was handed —
// the real function still runs. ("what a tick downloads" needs to see WHICH
// copy of an order the escalation check was given.)
const escalateCalls = vi.hoisted(() => []);
vi.mock("./escalate.mjs", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    escalateOrder: (ctx, id, order, helpers) => {
      escalateCalls.push([id, JSON.parse(JSON.stringify(order))]);
      return real.escalateOrder(ctx, id, order, helpers);
    },
  };
});
import doorRates from "../../shipping/fixtures/rates-door-capetown.json";
import lockerRates from "../../shipping/fixtures/rates-locker-capetown.json";

// NO TEST IN THIS FILE MAY REACH THE NETWORK (Courier Guy, Shopify, mail):
// fetch throws for every test, and a test that wants to count calls swaps in
// its own counter.
let fetchGuard;
beforeEach(() => { fetchGuard = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("NETWORK IS FORBIDDEN IN TESTS"); }); });
afterEach(() => fetchGuard.mockRestore());

// Courier Guy, faked: rates from the recorded fixtures; a shipment call is
// recorded so a test can prove none happened. Every poll test gets one, so no
// test ever constructs the real client.
function fakeCourier() {
  const calls = [];
  return {
    calls,
    getRates: async (body) => { calls.push(["getRates", body]); return body.collection_pickup_point_id ? lockerRates : doorRates; },
    createShipment: async (body) => { calls.push(["createShipment", body]); throw new Error("createShipment must not be reached"); },
    cancelShipment: async (ref) => { calls.push(["cancelShipment", ref]); throw new Error("cancelShipment must not be reached"); },
  };
}

const NOW = Date.parse("2026-10-21T10:00:00Z");
const GO_LIVE = Date.parse("2026-10-21T09:00:00Z");
const V = (n) => `gid://shopify/ProductVariant/${n}`;
const P = (n) => `gid://shopify/Product/${n}`;

function world(over = {}) {
  return {
    online_orders_meta: { goLiveAtMs: GO_LIVE },
    config: { onlineOrders: { enabled: false }, shipping: { deliveryMode: "door" } },
    products: {
      SNK: { name: "Air Runner", categoryKey: "sneakers", category: "Footwear", sizes: ["8", "9"], photoUrl: "https://x/snk.jpg" },
      TEE: { name: "Club Tee", categoryKey: "tees", category: "Clothing", productType: "clothing", sizes: ["M", "L"], barcodes: { M: "6001", L: "6002" }, photoUrl: "https://x/tee.jpg" },
    },
    shopify_sync: {
      _claims: { 111: "SNK", 222: "TEE" },
      SNK: { shopifyProductId: P(111), variants: { 8: { shopifyVariantId: V(1108) }, 9: { shopifyVariantId: V(1109) } } },
      TEE: { shopifyProductId: P(222), variants: { M: { shopifyVariantId: V(222001) }, L: { shopifyVariantId: V(222002) } } },
    },
    stock: {
      hub1: { SNK: { 8: { qty: 1 } } },
      hub2: { SNK: { 8: { qty: 2 } }, TEE: { M: { qty: 3 } } },
      "marathon-pe": { TEE: { M: { qty: 1 } } },
      trophy: { TEE: { M: { qty: 0 } } },
    },
    ...over,
  };
}

function shopifyOrder(over = {}) {
  return {
    id: "gid://shopify/Order/9001", legacyResourceId: "9001", name: "#1801", number: 1801,
    createdAt: "2026-10-21T09:30:00Z", updatedAt: "2026-10-21T09:31:00Z", cancelledAt: null,
    displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED",
    email: "buyer@example.com", phone: null,
    customer: { firstName: "Thandi", lastName: "M", defaultPhoneNumber: { phoneNumber: "+27820000000" } },
    shippingAddress: { name: "Thandi M", address1: "1 Main Rd", city: "Gqeberha", zip: "6001", country: "South Africa" },
    currentSubtotalPriceSet: { shopMoney: { amount: "1500.00", currencyCode: "ZAR" } },
    currentTotalPriceSet: { shopMoney: { amount: "1600.00", currencyCode: "ZAR" } },
    totalShippingPriceSet: { shopMoney: { amount: "100.00" } },
    currentTotalTaxSet: { shopMoney: { amount: "195.65" } },
    lineItems: { nodes: [
      { id: "gid://shopify/LineItem/1", title: "Air Runner", variantTitle: "8", quantity: 2, currentQuantity: 2, variant: { id: V(1108), product: { id: P(111) } }, discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: "500.00" } } },
      { id: "gid://shopify/LineItem/2", title: "Club Tee", variantTitle: "M", quantity: 2, currentQuantity: 2, variant: { id: V(222001), product: { id: P(222) } }, discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: "250.00" } } },
    ] },
    ...over,
  };
}

// A Shopify double: orders come from `orders`, fulfilment from `fos`.
function shopify({ orders = [], fos = [], fulfilErrors = [], byId = {} } = {}) {
  const calls = [];
  const graphql = async (query, vars) => {
    calls.push({ query, vars });
    if (/order\(id: \$id\) \{\s+id legacyResourceId/.test(query)) return { order: byId[vars.id.split("/").pop()] ?? null };
    if (query.includes("orders(")) return { orders: { nodes: orders, pageInfo: { hasNextPage: false } } };
    if (query.includes("fulfillmentOrders(")) return { order: { id: vars.id, cancelledAt: null, fulfillmentOrders: { nodes: fos } } };
    if (query.includes("fulfillmentCreate")) {
      return { fulfillmentCreate: fulfilErrors.length ? { fulfillment: null, userErrors: fulfilErrors.map((message) => ({ message })) } : { fulfillment: { id: "gid://shopify/Fulfillment/1", status: "SUCCESS" }, userErrors: [] } };
    }
    throw new Error(`unexpected query ${query.slice(0, 40)}`);
  };
  return { graphql, calls };
}

// Deterministic order codes: draws spell KQZ, then BCD, then EFG, … (a code
// already claimed by another order is skipped by the mint, exactly as live).
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ";
function codeSeq(codes = ["KQZ", "BCD", "EFG", "HJK"]) {
  const draws = codes.flatMap((c) => [...c].map((ch) => (ALPHA.indexOf(ch) + 0.5) / ALPHA.length));
  let i = 0;
  return () => draws[i++ % draws.length];
}

function deps(f, sh, over = {}) {
  const mails = [];
  return {
    mails,
    deps: {
      db: f.db, graphql: sh.graphql, nowMs: async () => NOW,
      send: async (m) => { mails.push(m); },
      increment, saDate: () => "2026-10-21",
      resolveAssignment: ({ roster }) => roster?.days?.wed?.uid ?? null,
      log: () => {},
      courier: fakeCourier(),
      courierLog: () => {}, // never write logs/courier.log from a test
      refRand: codeSeq(),
      ...over,
    },
  };
}

const order = (f, id = "9001") => f.read(`online_orders/${id}`);
const lineAt = (f, i, id = "9001") => order(f, id).lines[i];

describe("ingest", () => {
  it("writes the order, routes and splits every line, and holds it — with the switch off", async () => {
    const f = fakeDb(world());
    const sh = shopify({ orders: [shopifyOrder()] });
    const out = await runOrdersPoll(deps(f, sh).deps);
    expect(out.ingested).toBe(1);
    const o = order(f);
    expect(o).toMatchObject({ orderNumber: 1801, status: "new", customer: { name: "Thandi M", phone: "+27820000000", email: "buyer@example.com" } });
    expect(o.totals).toEqual({ subtotalCents: 150000, shippingCents: 10000, taxCents: 19565, totalCents: 160000, currency: "ZAR" });
    expect(o.lines.map((l) => [l.pid, l.size, l.qty, l.source.locationId, l.source.status])).toEqual([
      ["SNK", "8", 1, "hub1", "pick"],
      ["SNK", "8", 1, "hub2", "pick"],
      ["TEE", "M", 1, "marathon-pe", "display"],
      ["TEE", "M", 1, "hub2", "pick"],
    ]);
    expect(lineAt(f, 2)).toMatchObject({ barcode: "6001", isFootwear: false, unitPriceCents: 25000, photoUrl: "https://x/tee.jpg" });
    expect(lineAt(f, 0)).toMatchObject({ isFootwear: true });
    // ONE LINE PER UNIT: each ×2 item is two qty-1 lines on the same Shopify line item, numbered.
    expect(o.lines.map((l) => [l.shopifyLineItemId.split("/").pop(), l.unit, l.units])).toEqual([["1", 1, 2], ["1", 2, 2], ["2", 1, 2], ["2", 2, 2]]);
    expect(f.read("online_reservations/SNK/8/9001")).toMatchObject({ qty: 2, ref: "#1801", locs: { hub1: 1, hub2: 1 } });
    expect(f.read("online_reservations/TEE/M/9001")).toMatchObject({ qty: 2, locs: { "marathon-pe": 1, hub2: 1 } });
    // The reconciler is told: both products' markers moved.
    expect(f.read("shopify_inventory_dirty")).toEqual({ SNK: 1, TEE: 1 });
    // Switch off → no feed anywhere: no hub order, no display entry.
    expect(f.read("orders")).toBeNull();
    expect(f.read("displayChecks_active")).toBeNull();
    // The Shopify query is bounded below by go-live.
    expect(sh.calls[0].vars.q).toContain(`created_at:>='2026-10-21T09:00:00Z'`);
  });

  it("is idempotent on the Shopify order id", async () => {
    const f = fakeDb(world());
    const sh = shopify({ orders: [shopifyOrder()] });
    await runOrdersPoll(deps(f, sh).deps);
    const n = f.writes.length;
    const out = await runOrdersPoll(deps(f, sh).deps);
    expect(out.ingested).toBe(0);
    expect(f.writes.slice(n).filter(([, p]) => p.startsWith("online_orders/9001") || p.startsWith("online_reservations"))).toEqual([]);
    expect(f.read("shopify_inventory_dirty")).toEqual({ SNK: 1, TEE: 1 });
  });

  it("skips unpaid, part-fulfilled and cancelled-on-arrival orders", async () => {
    const f = fakeDb(world());
    const sh = shopify({ orders: [
      shopifyOrder({ legacyResourceId: "1", displayFinancialStatus: "PENDING" }),
      shopifyOrder({ legacyResourceId: "2", displayFulfillmentStatus: "PARTIALLY_FULFILLED" }),
      shopifyOrder({ legacyResourceId: "3", cancelledAt: "2026-10-21T09:40:00Z" }),
    ] });
    await runOrdersPoll(deps(f, sh).deps);
    expect(f.read("online_orders")).toBeNull();
  });

  it("a shop with Display Checks switched off is never routed to", async () => {
    const f = fakeDb(world());
    const sh = shopify({ orders: [shopifyOrder({ lineItems: { nodes: [shopifyOrder().lineItems.nodes[1]] } })] });
    await runOrdersPoll({ ...deps(f, sh).deps, displayFeedEnabled: async (shop) => shop !== "marathon-pe" });
    expect(order(f).lines.map((l) => [l.qty, l.source.locationId])).toEqual([[1, "hub2"], [1, "hub2"]]);
  });

  it("other orders' holds count against availability", async () => {
    const f = fakeDb(world({ online_reservations: { SNK: { 8: { other: { qty: 1, ref: "WEB-1", locs: { hub1: 1 } } } } } }));
    const sh = shopify({ orders: [shopifyOrder({ lineItems: { nodes: [shopifyOrder().lineItems.nodes[0]] } })] });
    await runOrdersPoll(deps(f, sh).deps);
    expect(order(f).lines.map((l) => [l.qty, l.source.locationId])).toEqual([[1, "hub2"], [1, "hub2"]]);
  });

  it("an unresolvable variant never drops: needs_attention, one email, stamped", async () => {
    const f = fakeDb(world());
    const stray = { id: "gid://shopify/LineItem/9", title: "Mystery", variantTitle: "XL", quantity: 1, currentQuantity: 1, variant: { id: V(999), product: { id: P(999) } } };
    const sh = shopify({ orders: [shopifyOrder({ lineItems: { nodes: [shopifyOrder().lineItems.nodes[1], stray] } })] });
    const d = deps(f, sh);
    await runOrdersPoll(d.deps);
    const o = order(f);
    expect(o.status).toBe("needs_attention");
    expect(o.attentionOpen).toBe(true);
    expect(o.attention.kind).toBe("unresolved");
    expect(o.lines.at(-1)).toMatchObject({ title: "Mystery — XL", qty: 1, source: { status: "unresolved" } });
    expect(o.lines.at(-1).reason).toMatch(/not linked/);
    expect(d.mails).toHaveLength(1);
    expect(d.mails[0].subject).toBe("Website order #1801 needs attention");
    expect(order(f).attention.mailedAt).toBe(NOW);
    await runOrdersPoll(d.deps);
    expect(d.mails).toHaveLength(1);
  });

  it("no stock anywhere → no_stock line, needs_attention, and still held for Shopify", async () => {
    const f = fakeDb(world({ stock: {} }));
    const sh = shopify({ orders: [shopifyOrder({ lineItems: { nodes: [shopifyOrder().lineItems.nodes[1]] } })] });
    await runOrdersPoll(deps(f, sh).deps);
    // One line per unit: the ×2 item waits as two qty-1 lines.
    expect(order(f).lines).toHaveLength(2);
    expect(lineAt(f, 0).source).toEqual({ status: "no_stock" });
    expect(lineAt(f, 1)).toMatchObject({ qty: 1, unit: 2, units: 2, source: { status: "no_stock" } });
    expect(order(f).attention.kind).toBe("no_stock");
    expect(f.read("online_reservations/TEE/M/9001")).toMatchObject({ qty: 2 });
    expect(f.read("online_reservations/TEE/M/9001").locs).toBeUndefined();
  });
});

describe("one line per unit (Junid, 20 Nov 2026)", () => {
  const tee3 = () => ({ ...shopifyOrder().lineItems.nodes[1], quantity: 3, currentQuantity: 3,
    originalTotalSet: { shopMoney: { amount: "750.00" } },
    discountAllocations: [{ allocatedAmountSet: { shopMoney: { amount: "0.01" } } }] });

  it("a ×3 item is three qty-1 lines: own place, own hub order or strip entry, prices summing to the line total", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    const sh = shopify({ orders: [shopifyOrder({ lineItems: { nodes: [tee3()] } })] });
    await runOrdersPoll(deps(f, sh).deps);
    const o = order(f);
    expect(o.lines.map((l) => [l.qty, l.unit, l.units, l.source.locationId, l.source.status, l.unitPriceCents])).toEqual([
      [1, 1, 3, "marathon-pe", "display", 25000],
      [1, 2, 3, "hub2", "pick", 25000],
      [1, 3, 3, "hub2", "pick", 24999],
    ]);
    expect(new Set(o.lines.map((l) => l.shopifyLineItemId)).size).toBe(1);
    // Each hub unit is its own line's hub order (unit 0 of that line), never unit 2 of line 1.
    const recs = f.read("orders");
    expect(Object.values(recs).map((r) => [r.onlineLineIndex, r.onlineUnit]).sort()).toEqual([[1, 0], [2, 0]]);
    expect(o.lines[1].source.orderKeys).toHaveLength(1);
    expect(o.lines[2].source.orderKeys).toHaveLength(1);
    expect(f.read("displayChecks_active/marathon-pe/online__9001__0")).toMatchObject({ qty: 1, saleCount: 1, lineIndex: 0 });
    expect(f.read("online_reservations/TEE/M/9001")).toMatchObject({ qty: 3, locs: { "marathon-pe": 1, hub2: 2 } });
  });

  it("one hub unit sent, the other not: only that unit's line is handed", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    const sh = shopify({ orders: [shopifyOrder({ lineItems: { nodes: [tee3()] } })] });
    await runOrdersPoll(deps(f, sh).deps);
    const [k1] = order(f).lines[1].source.orderKeys;
    await f.db.ref(`orders/${k1}/status`).set("ready");
    await runOrdersPoll(deps(f, shopify()).deps);
    expect(lineAt(f, 1).source.status).toBe("handed");
    expect(lineAt(f, 2).source.status).toBe("pick");
  });
});

describe("feed entries", () => {
  it("are created only when the switch is on — and backfilled when it goes on", async () => {
    const f = fakeDb(world());
    const sh = shopify({ orders: [shopifyOrder()] });
    await runOrdersPoll(deps(f, sh).deps);
    expect(f.read("orders")).toBeNull();
    await f.db.ref("config/onlineOrders/enabled").set(true);
    await runOrdersPoll(deps(f, shopify()).deps);
    // HUB-ROUTED LINES ARE HUB ORDERS — the Assistant's /orders shape, field for
    // field, each UNIT keyed by its own three-letter code (three hub units → three codes).
    const hubOrders = f.read("orders");
    expect(Object.keys(hubOrders).sort()).toEqual([C(0), C(1), C(3)].sort());
    const expected = {
      id: C(0), productId: "SNK", productName: "Air Runner", productPhoto: null, productPhotoUrl: "https://x/snk.jpg",
      size: "8", sentSize: null, productType: "sneaker",
      customerName: "Shopify", customerPhone: null, customerId: null, customerCode: null, customerPending: false,
      hub: "hub1", placedAtHub: "hub1", placedStore: "central", destShop: "marathon-pe", section: 2,
      requestDisplay: false, requestDisplayPartner: false, displayPairRequest: false, displayPairStore: null,
      status: "incoming", createdAt: "2026-10-21T10:00:00.000Z", updatedAt: "2026-10-21T10:00:00.000Z",
      readyAt: null, outOfStockAt: null, comingTomorrowAt: null, collectedAt: null,
      displayRefillScheduledAt: null, displayRefillHub: null, displayRefillStatus: null, displayRefilledAt: null,
      displayRefillStockDepletedAt: null, displayRefilledBy: null,
      channel: "online", onlineOrderId: "9001", onlineLineIndex: 0, onlineOrderNumber: 1801, onlineUnit: 0,
    };
    // The pure record carries every Assistant field (nulls included)…
    expect(hubOrderRecord({ key: C(0), line: lineAt(f, 0), onlineOrderId: "9001", lineIndex: 0, section: 2, nowIso: "2026-10-21T10:00:00.000Z", orderNumber: 1801, unit: 0 })).toEqual(expected);
    // …and RTDB stores it as it stores an Assistant order: nulls dropped.
    expect(hubOrders[C(0)]).toEqual(Object.fromEntries(Object.entries(expected).filter(([, v]) => v !== null)));
    expect(hubOrders[C(3)]).toMatchObject({ productType: "clothing", hub: "hub2", size: "M" });
    expect(f.read("online_picks")).toBeNull(); // the old hub feed is gone
    const display = f.read("displayChecks_active/marathon-pe/online__9001__2");
    expect(display).toMatchObject({ kind: "online_pick", status: "open", ref: "#1801", orderNumber: 1801, productId: "TEE", size: "M", sizeKey: "M", qty: 1, orderId: "9001", lineIndex: 2, activatedSaDate: "2026-10-21" });
    expect(display.checkId).toBeTruthy();
    expect(lineAt(f, 0).source).toMatchObject({ entryKey: `orders/${C(0)}`, orderKeys: [C(0)] });
    expect(lineAt(f, 2).source.entryKey).toBe("displayChecks_active/marathon-pe/online__9001__2");
    expect(order(f).status).toBe("picking");
    // Idempotent: a further tick creates nothing new.
    const n = f.writes.length;
    await runOrdersPoll(deps(f, shopify()).deps);
    expect(f.writes.slice(n).filter(([, p]) => p.startsWith("orders") || p.startsWith("displayChecks_active"))).toEqual([]);
  });

  describe("hub orders follow what the hub does (the existing store-order route)", () => {
    const on = () => fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    const tick = async (f) => runOrdersPoll(deps(f, shopify()).deps);
    const first = async (f) => runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);

    it("Mark as Sent (ready) → the line is handed, from the hub that sent it (the Pack deducts there)", async () => {
      const f = on(); await first(f);
      await f.db.ref(`orders/${C(1)}`).update({ status: "ready", readyAt: "x" }); // Hub 2 sent line 1
      await tick(f);
      expect(lineAt(f, 1).source).toMatchObject({ status: "handed", locationId: "hub2", handedBy: "hub" });
      expect(lineAt(f, 0).source.status).toBe("pick"); // hub1 has not sent yet
    });

    it("escalation off: Out of Stock at the hub → no_stock, the order needs attention, Junid is emailed", async () => {
      const f = on(); await first(f);
      await f.db.ref("config/onlineOrders/escalationOff").set(true);
      await f.db.ref("config/onlineOrders/routing/chainOff").set(true); // the chain move has its own cases (chainMove.test.mjs)
      await f.db.ref(`orders/${C(0)}`).update({ status: "out_of_stock" });
      const d = deps(f, shopify());
      await runOrdersPoll(d.deps);
      expect(lineAt(f, 0).source).toMatchObject({ status: "no_stock", reason: "hub1 marked it out of stock" });
      expect(order(f)).toMatchObject({ status: "needs_attention", attentionOpen: true });
      expect(order(f).attention.reason).toMatch(/hub1 marked it out of stock/);
      expect(d.mails).toHaveLength(1);
    });

    it("Out of Stock at the hub asks NOBODY (Junid, 1 Nov 2026: the scan is the only requester) — the line waits on the attention list", async () => {
      const f = on(); await first(f);
      await f.db.ref("config/onlineOrders/routing/chainOff").set(true); // the chain move has its own cases (chainMove.test.mjs)
      await f.db.ref(`orders/${C(0)}`).update({ status: "out_of_stock" });
      const n = f.writes.length;
      const d = deps(f, shopify());
      await runOrdersPoll(d.deps);
      expect(lineAt(f, 0).source).toMatchObject({ status: "no_stock" });
      expect(lineAt(f, 0).escalation).toBeUndefined();
      expect(f.writes.slice(n).filter(([, p]) => p.startsWith("refill_requests/"))).toEqual([]);
      expect(order(f).attentionOpen).toBe(true);
    });

    it("sent in another size → needs attention (Shopify sold the ordered size), never silently handed", async () => {
      const f = on(); await first(f);
      await f.db.ref(`orders/${C(0)}`).update({ status: "ready", sentSize: "9" });
      await tick(f);
      expect(lineAt(f, 0).source).toMatchObject({ status: "needs_attention", reason: "hub1 sent size 9, the website sold size 8" });
      expect(order(f).status).toBe("needs_attention");
    });

    it("after the Pack the hub orders close as collected (off the Warehouse queue and the TV)", async () => {
      const f = on(); await first(f);
      await f.db.ref(`orders/${C(0)}`).update({ status: "ready" });
      await f.db.ref(`orders/${C(3)}`).update({ status: "out_of_stock" });
      await f.db.ref("online_orders/9001").update({ status: "packed", pack: { saleId: "S1" }, fulfilState: "pending", fulfil: { state: "pending", attempts: 0 } });
      await runOrdersPoll(deps(f, shopify({ fos: [] })).deps);
      expect(f.read(`orders/${C(0)}`)).toMatchObject({ status: "collected", collectedAt: "2026-10-21T10:00:00.000Z" });
      expect(f.read(`orders/${C(1)}`)).toMatchObject({ status: "collected" });
      expect(f.read(`orders/${C(3)}`).status).toBe("out_of_stock"); // never rewritten
    });

    it("a cancelled order whose unit was already SENT leaves that hub order alone", async () => {
      const f = on(); await first(f);
      await f.db.ref(`orders/${C(0)}`).update({ status: "ready" });
      await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z", updatedAt: "2026-10-21T09:50:00Z" })] })).deps);
      expect(f.read(`orders/${C(0)}`).status).toBe("ready");
      expect(f.read(`orders/${C(1)}`)).toBeNull();
    });

    it("a key already holding SOMEONE ELSE's record (a code reused after 180 days) is never adopted — the line gets its own", async () => {
      const f = on();
      await f.db.ref(`orders/${C(0)}`).set({ id: C(0), channel: "online", onlineOrderId: "7000", onlineLineIndex: 0, status: "collected", hub: "hub1" });
      await first(f);
      expect(lineAt(f, 0).source.orderKeys).toEqual([C(0, 0, 0, 1)]);
      expect(f.read(`orders/${C(0, 0, 0, 1)}`)).toMatchObject({ onlineOrderId: "9001", onlineLineIndex: 0, status: "incoming" });
      expect(f.read(`orders/${C(0)}`).onlineOrderId).toBe("7000"); // untouched
      await tick(f);
      expect(lineAt(f, 0).source.status).toBe("pick"); // the old order's "collected" was never read as ours
    });

    it("a cancelled order whose pair the hub already SENT raises an attention (return it to the hub)", async () => {
      const f = on(); await first(f);
      await f.db.ref(`orders/${C(0)}`).update({ status: "ready" });
      const d = deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z", updatedAt: "2026-10-21T09:50:00Z" })] }));
      await runOrdersPoll(d.deps);
      expect(order(f)).toMatchObject({ status: "cancelled", attentionOpen: true });
      expect(order(f).attention.reason).toMatch(new RegExp(`${C(0)} from hub1.*return it to the hub`));
    });

    it("never touches a shop's own order that happens to share a key", async () => {
      const f = on();
      await f.db.ref(`orders/${C(0)}`).set({ id: C(0), customerName: "Thabo", status: "incoming" });
      await first(f);
      expect(f.read(`orders/${C(0)}`)).toEqual({ id: C(0), customerName: "Thabo", status: "incoming" }); // create-if-absent
      expect(lineAt(f, 0).source.orderKeys).toEqual([C(0, 0, 0, 1)]);
    });
  });

  it("the parcels the POS shows before Pack are on the order (the parcel rule), rewritten only when the lines change", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    const est = order(f).shipping.estimate;
    // 2 pairs (SNK ×2) = ONE parcel, the two shoeboxes stacked (34×23×26); the 2 tees ride inside.
    expect(est).toMatchObject({ parcelCount: 1 });
    expect(est.parcels).toHaveLength(1);
    expect(est.parcels[0]).toMatchObject({ kind: "shoebox", lengthCm: 34, widthCm: 23, heightCm: 26, pairs: 2 });
    const n = f.writes.length;
    await runOrdersPoll(deps(f, shopify()).deps);
    expect(f.writes.slice(n).filter(([, p]) => p.includes("/shipping/estimate"))).toEqual([]);
  });

  it("every line handed → ready", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    for (let i = 0; i < 4; i++) await f.db.ref(`online_orders/9001/lines/${i}/source/status`).set("handed");
    await runOrdersPoll(deps(f, shopify()).deps);
    expect(order(f).status).toBe("ready");
    expect(f.read("online_reservations/SNK/8/9001").qty).toBe(2); // still held until the pack
  });
});

describe("cancellation", () => {
  it("before the pack: cancelled, holds released, entries closed, reconciler told", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    const out = await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z", updatedAt: "2026-10-21T09:50:00Z" })] })).deps);
    expect(out.cancelled).toBe(1);
    expect(order(f).status).toBe("cancelled");
    expect(order(f).lines.every((l) => l.source.status === "cancelled")).toBe(true);
    expect(f.read("online_reservations")).toBeNull();
    expect(f.read(`orders/${C(0)}`)).toBeNull(); // not yet sent → off the hub's queue
    expect(f.read("displayChecks_active/marathon-pe/online__9001__2")).toMatchObject({ status: "completed", result: "cancelled", completedSaDate: "2026-10-21" });
    expect(f.read("shopify_inventory_dirty")).toEqual({ SNK: 2, TEE: 2 });
  });

  it("after the pack: left alone and flagged", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref("online_orders/9001").update({ status: "packed", pack: { saleId: "S1" }, fulfilState: "done" });
    const d = deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z" })] }));
    const out = await runOrdersPoll(d.deps);
    expect(out.flagged).toBe(1);
    expect(order(f)).toMatchObject({ status: "packed", cancelledAfterPack: true, attentionOpen: true, attention: { kind: "cancelled_after_pack" } });
    expect(d.mails).toHaveLength(1);
  });

  it("after the pack, with a courier booked: the waybill is cancelled in the same tick (#2275), and never on a dry run", async () => {
    for (const sendStop of [async () => {}, null]) {
      const f = fakeDb(world());
      await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
      await f.db.ref("config/shipping/live").set(true);
      await f.db.ref("online_orders/9001").update({ status: "packed", pack: { saleId: "S1" }, fulfilState: "done", shipping: { provider: "courier_guy", waybill: "TJQJRL", trackingReference: "TJQJRL" } });
      const cancelled = [];
      const courier = { trackShipment: async () => ({ shipments: [{ status: "collection-assigned" }] }), cancelShipment: async (w) => { cancelled.push(w); return {}; } };
      await runOrdersPoll({ ...deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z" })] })).deps, courier, sendStop });
      expect(cancelled).toEqual(sendStop ? ["TJQJRL"] : []);
    }
  });
});

describe("the old way, while the switch is off", () => {
  it("an order fulfilled in the Shopify admin (rung by hand at a till) is let go: hold released, out of every list", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    const out = await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder({ displayFulfillmentStatus: "FULFILLED", updatedAt: "2026-10-21T09:55:00Z" })] })).deps);
    expect(out.handledElsewhere).toBe(1);
    expect(order(f).status).toBe("fulfilled_elsewhere");
    expect(f.read("online_reservations")).toBeNull();
  });

  it("with the switch ON the same admin fulfilment keeps the hold until the pack — marked released on Shopify's side", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder({ displayFulfillmentStatus: "FULFILLED" })] })).deps);
    expect(order(f).status).toBe("picking");
    expect(order(f).shopifyFulfilledAt).toBeTruthy();
    expect(f.read("online_reservations/SNK/8/9001")).toMatchObject({ qty: 2, released: 2 });
    expect(f.read("shopify_inventory_dirty/SNK")).toBe(2); // the push is told
  });

  it("Rung by hand at a till (Settings): entries closed, holds released, fulfilled_elsewhere", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref("online_orders/9001/status").set("release_requested");
    await runOrdersPoll(deps(f, shopify()).deps);
    expect(order(f).status).toBe("fulfilled_elsewhere");
    expect(f.read("online_reservations")).toBeNull();
    expect(f.read(`orders/${C(0)}`)).toBeNull();
    expect(f.read("displayChecks_active/marathon-pe/online__9001__2")).toMatchObject({ status: "completed", result: "cancelled" });
  });
});

describe("Resolve → re-route", () => {
  it("routes a no_stock line again once stock exists, under a fresh entry key", async () => {
    const f = fakeDb(world({ stock: {}, config: { onlineOrders: { enabled: true, escalationOff: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder({ lineItems: { nodes: [shopifyOrder().lineItems.nodes[1]] } })] })).deps);
    expect(lineAt(f, 0).source.status).toBe("no_stock");
    // Stock arrives; Junid presses Resolve (Settings writes exactly this).
    await f.db.ref("stock/trophy/TEE/M/qty").set(1);
    await f.db.ref("stock/hub2/TEE/M/qty").set(1);
    await f.db.ref("online_orders/9001").update({ "lines/0/source/status": "reroute", attention: null, attentionOpen: null, status: "new" });
    await runOrdersPoll(deps(f, shopify()).deps);
    const o = order(f);
    expect(o.lines.map((l) => [l.qty, l.source.locationId, l.source.status, l.routeGen])).toEqual([[1, "trophy", "display", 1], [1, "hub2", "pick", 1]]);
    expect(o.lines[0].lineId).toBe("l0");
    expect(o.lines[0].source.entryKey).toBe("displayChecks_active/trophy/online__9001__0_r1");
    expect(o.lines[1].source).toMatchObject({ entryKey: `orders/${C(1, 0, 1)}`, orderKeys: [C(1, 0, 1)] });
    expect(o.status).toBe("picking");
    expect(f.read("online_reservations/TEE/M/9001")).toMatchObject({ qty: 2, locs: { trophy: 1, hub2: 1 } });
  });
});

describe("Shopify fulfilment after the pack", () => {
  const packed = (fulfil = {}) => world({
    online_orders: { 9001: { ref: "KQZ", shopifyGid: "gid://shopify/Order/9001", status: "packed", fulfilState: "pending", fulfil: { state: "pending", attempts: 0, ...fulfil }, lines: [{ pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed" } }] } },
  });
  const fos = [{ id: "gid://shopify/FulfillmentOrder/7", status: "OPEN", lineItems: { nodes: [{ remainingQuantity: 1 }] } }];

  it("books the (skipped) shipment, fulfils with notifyCustomer and the typed tracking number", async () => {
    const f = fakeDb(packed({ trackingNumber: "TRK123" }));
    const sh = shopify({ fos });
    const out = await runOrdersPoll(deps(f, sh).deps);
    expect(out.fulfilled).toBe(1);
    const create = sh.calls.find((c) => c.query.includes("fulfillmentCreate"));
    expect(create.vars.fulfillment).toEqual({ lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: fos[0].id }], notifyCustomer: true, trackingInfo: { number: "TRK123" } });
    expect(order(f)).toMatchObject({ fulfilState: "done", fulfil: { state: "done", attempts: 1 }, shipping: { booking: { skipped: true } } });
  });

  it("pack step with /config/shipping/live false: the dry run is recorded, no shipment call, no network", async () => {
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = async () => { fetched++; throw new Error("network is forbidden in this test"); };
    try {
      const w = packed({ trackingNumber: "TRK9" });
      Object.assign(w.online_orders[9001], {
        customer: { name: "Thandi M", phone: "+27820000000", email: "buyer@example.com" },
        shipping: { address: { name: "Thandi M", address1: "5 Esplanade Road", address2: "Century City", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa" } },
      });
      w.config.shipping = { deliveryMode: "door", live: false };
      const f = fakeDb(w);
      const courier = fakeCourier();
      const out = await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
      const booking = order(f).shipping.booking;
      expect(booking.skipped).toBe(true);
      expect(booking.dryRun).toMatchObject({ customer_reference: "KQZ", delivery_address: { city: "Cape Town", zone: "WC", code: "7441" } });
      expect(courier.calls.map(([op]) => op)).toEqual(["getRates"]); // door-to-door: one quote
      // The fake client is the network boundary; this proves nothing behind
      // it (or beside it) reached for fetch either.
      expect(fetched).toBe(0);
      expect(out.fulfilled).toBe(1); // the Shopify fulfilment still went ahead
      expect(f.read("online_orders/9001/shipping/provider") == null).toBe(true); // never booked
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("a real booking's waybill becomes the Shopify tracking number when none was typed", async () => {
    const w = packed();
    Object.assign(w.online_orders[9001], {
      customer: { name: "Thandi M", phone: "+27820000000", email: "buyer@example.com" },
      shipping: { address: { address1: "5 Esplanade Road", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa" } },
    });
    w.config.shipping = { deliveryMode: "door", live: true, collectionContact: { name: "The Marathon", mobile_number: "0310000000" } };
    const f = fakeDb(w);
    const courier = { ...fakeCourier(), createShipment: async () => ({ id: 7, short_tracking_reference: "ABC123", charged_amount: 100 }) };
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sh.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toEqual({ number: "ABC123", company: "The Courier Guy" });
    expect(order(f).shipping).toMatchObject({ provider: "courier_guy", waybill: "ABC123", booking: { waybill: "ABC123" } });
  });

  describe("expensive waybill email (over R250, Junid 30 Oct 2026)", () => {
    const live = () => {
      const w = packed();
      Object.assign(w.online_orders[9001], {
        customer: { name: "Thandi M", phone: "+27820000000", email: "buyer@example.com" },
        shipping: { address: { address1: "5 Esplanade Road", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa" } },
      });
      w.config.shipping = { deliveryMode: "door", live: true, collectionContact: { name: "The Marathon", mobile_number: "0310000000" } };
      return w;
    };
    const booked = (amount) => ({ ...fakeCourier(), createShipment: async () => ({ id: 7, short_tracking_reference: "ABC123", charged_amount: amount }) });

    it("a booking over R250 emails Junid once, with the box and the price make-up; the order still ships", async () => {
      const f = fakeDb(live());
      const d = deps(f, shopify({ fos }), { courier: booked(355.68) });
      await runOrdersPoll(d.deps);
      const mails = d.mails.filter((m) => /^Waybill /.test(m.subject));
      expect(mails).toHaveLength(1);
      expect(mails[0].subject).toMatch(/^Waybill R355\.68 for /);
      expect(mails[0].text).toMatch(/Why it's expensive:/);
      expect(mails[0].text).toMatch(/Waybill: ABC123 .*to Cape Town, Western Cape/);
      expect(mails[0].text).toMatch(/Price: R355\.68 \(incl\. VAT\); Courier Guy.s quote listed base R/);
      expect(order(f).shipping.costAlert).toMatchObject({ state: "mailed", waybill: "ABC123" });
      expect(order(f).shipping.priced).toMatchObject({ quoted: expect.any(Number) });
      expect(order(f).fulfilState).toBe("done");
      // a later tick never mails it again
      await runOrdersPoll(d.deps);
      expect(d.mails.filter((m) => /^Waybill /.test(m.subject))).toHaveLength(1);
    });

    it("at R250 or under: no email", async () => {
      const f = fakeDb(live());
      const d = deps(f, shopify({ fos }), { courier: booked(250) });
      await runOrdersPoll(d.deps);
      expect(d.mails.filter((m) => /^Waybill /.test(m.subject))).toHaveLength(0);
      expect(order(f).shipping.costAlert).toBeUndefined();
    });

    it("a failed send stays queued (never blocks the fulfilment) and goes out on a later tick", async () => {
      const f = fakeDb(live());
      let down = true;
      const sent = [];
      const send = async (m) => { if (down) throw new Error("smtp down"); sent.push(m); };
      const d = deps(f, shopify({ fos }), { courier: booked(400), send });
      await runOrdersPoll(d.deps);
      expect(order(f).fulfilState).toBe("done");
      expect(order(f).shipping.costAlert).toMatchObject({ state: "queued", waybill: "ABC123" });
      expect(f.read("online_orders_meta/costAlertQueue/9001_ABC123")).toMatchObject({ waybill: "ABC123", attempts: 1 });
      down = false;
      await runOrdersPoll(d.deps);
      expect(sent.filter((m) => /^Waybill R400\.00/.test(m.subject))).toHaveLength(1);
      expect(f.read("online_orders_meta/costAlertQueue/9001_ABC123")).toBeFalsy();
      expect(order(f).shipping.costAlert).toMatchObject({ state: "mailed" });
    });

    it("a crash after the booking but before the queue: the next tick queues it from the recorded booking", async () => {
      const w = live();
      w.online_orders[9001].shipping = { ...w.online_orders[9001].shipping, shipmentId: 7, waybill: "OLD777", cost: 410, service: "ECO",
        parcel: { parcels: [{ boxCode: "LARGE", kind: "box", lengthCm: 55, widthCm: 40, heightCm: 35 }] } };
      const f = fakeDb(w);
      const d = deps(f, shopify({ fos }), { courier: booked(999) });
      await runOrdersPoll(d.deps);
      expect(d.mails.filter((m) => /^Waybill R410\.00/.test(m.subject))).toHaveLength(1);
      await runOrdersPoll(d.deps);
      expect(d.mails.filter((m) => /^Waybill /.test(m.subject))).toHaveLength(1);
    });

    it("no mail sender on the machine: kept in the queue, nothing lost", async () => {
      const f = fakeDb(live());
      const d = deps(f, shopify({ fos }), { courier: booked(400), send: null });
      await runOrdersPoll(d.deps);
      expect(f.read("online_orders_meta/costAlertQueue/9001_ABC123")).toMatchObject({ waybill: "ABC123" });
      expect(order(f).fulfilState).toBe("done");
    });
  });

  describe("LIVE: no waybill, no fulfilment (go-live from order 1768)", () => {
    const liveOrder = (cfg = {}) => {
      const w = packed();
      Object.assign(w.online_orders[9001], {
        customer: { name: "Thandi M", phone: "+27820000000", email: "buyer@example.com" },
        shipping: { address: { address1: "5 Esplanade Road", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa" } },
      });
      w.config.shipping = { deliveryMode: "door", live: true, collectionContact: { name: "The Marathon", mobile_number: "0310000000" }, ...cfg };
      return w;
    };
    const failing = (err) => ({ ...fakeCourier(), createShipment: async () => { throw err; } });

    it("a failed live booking holds the fulfilment: courier_failed, attention, Junid emailed, no Shopify write", async () => {
      const f = fakeDb(liveOrder());
      const sh = shopify({ fos });
      const d = deps(f, sh, { courier: failing(Object.assign(new Error("HTTP 400 bad address"), { status: 400 })) });
      const out = await runOrdersPoll(d.deps);
      expect(out.fulfilled).toBe(0);
      expect(sh.calls.some((c) => c.query.includes("fulfillmentCreate"))).toBe(false);
      expect(order(f)).toMatchObject({ status: "packed", fulfilState: "courier_failed", attentionOpen: true, attention: { kind: "courier_failed" } });
      expect(order(f).courierError).toMatch(/400/);
      expect(d.mails).toHaveLength(1);
      expect(f.writes.some(([, p]) => p.startsWith("pos/"))).toBe(false); // never a second sale
    });

    it("a live booking refused before the call (over the ceiling) also holds", async () => {
      const f = fakeDb(liveOrder({ maxChargeRand: 10 }));
      const sh = shopify({ fos });
      await runOrdersPoll(deps(f, sh).deps);
      expect(order(f).fulfilState).toBe("courier_failed");
      expect(order(f).courierError).toMatch(/ceiling/);
      expect(sh.calls.some((c) => c.query.includes("fulfillmentCreate"))).toBe(false);
    });

    // DOOR-TO-LOCKER (Junid, 20 Nov 2026): the code's default when /config/shipping/deliveryMode is not "door".
    const lockerPoint = (lat, lng) => ({ pickup_point_id: "RVM01240", pickup_point_provider: "tcg-locker", name: "Astron Energy", type: "locker", lat, lng, address: { street_address: "1 Van Riebeeck St", city: "Cape Town" }, trading_hours: "All day", description: "Opposite KFC", available_compartment_sizes: ["V4-M"], is_hidden: false, status: "online" });
    const lockerCourier = (point, creates = []) => ({
      ...fakeCourier(),
      getRates: async (body) => (body.delivery_pickup_point_id ? { rates: [{ rate: 130.31, service_level: { code: "D2LM - ECO" } }] } : doorRates),
      getPickupPoints: async () => ({ pickup_points: [point] }),
      createShipment: async (body) => { creates.push(body); return { id: 70 + creates.length, short_tracking_reference: `D2L${creates.length}`, rate: 130.31 }; },
    });
    const geocoder = async () => ({ lat: -33.89, lng: 18.51, from: "5 Esplanade Road, Cape Town, 7441" });

    it("door-to-locker: booked to the nearest locker, the locker on the order for Jamie, Shopify fulfilled with the waybill", async () => {
      const f = fakeDb(liveOrder({ deliveryMode: "locker" }));
      const sh = shopify({ fos });
      const creates = [];
      await runOrdersPoll(deps(f, sh, { courier: lockerCourier(lockerPoint(-33.9, 18.52), creates), geocoder }).deps);
      expect(creates).toHaveLength(1);
      expect(creates[0]).toMatchObject({ delivery_pickup_point_id: "RVM01240", service_level_code: "D2LM - ECO", parcels: [{ submitted_length_cm: 34, submitted_width_cm: 23, submitted_height_cm: 13, submitted_weight_kg: 1.5 }] });
      expect(sh.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toEqual({ number: "D2L1", company: "The Courier Guy" });
      expect(order(f)).toMatchObject({ fulfilState: "done", shipping: { waybill: "D2L1", waybills: ["D2L1"], deliveryLocker: { id: "RVM01240", name: "Astron Energy", hasCollectionCode: false }, doorQuote: { code: expect.any(String) } } });
      expect(order(f).shipping.deliveryLocker.collectionCodeNote).toMatch(/SMSes the PIN/);
    });

    // NO LOCKER → DOOR-TO-DOOR (Junid, 24 Nov 2026, standing rule; this test used to pin "never door-to-door").
    const farCourier = (creates = []) => lockerCourier(lockerPoint(-33.0, 18.52), creates); // the only locker ~99 km away
    it("door-to-locker with no locker near: booked DOOR-TO-DOOR, Shopify fulfilled with that waybill, the order says why, one line for Junid", async () => {
      const f = fakeDb(liveOrder({ deliveryMode: "locker" }));
      const sh = shopify({ fos });
      const creates = [];
      const d = deps(f, sh, { courier: farCourier(creates), geocoder });
      await runOrdersPoll(d.deps);
      expect(creates).toHaveLength(1);
      expect(creates[0]).not.toHaveProperty("delivery_pickup_point_id");
      expect(creates[0]).toMatchObject({ service_level_code: "ECO", delivery_address: { street_address: "5 Esplanade Road", city: "Cape Town" } });
      expect(sh.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toEqual({ number: "D2L1", company: "The Courier Guy" });
      expect(order(f)).toMatchObject({ fulfilState: "done", shipping: { waybill: "D2L1", deliveryMode: "door", doorFallback: { kind: "none_near" } } });
      expect(order(f).shipping.doorFallback.reason).toMatch(/^no Courier Guy locker within 30 km of Cape Town/);
      expect(order(f).shipping).not.toHaveProperty("deliveryLocker");
      expect(order(f).attention).toBeUndefined();
      // The line has its own slot (<id>-door), so an order whose "Not booked" line already went still gets this one.
      expect(f.root.shipping_recon.junidLines["9001-door"].text).toMatch(/booked door-to-door: no Courier Guy locker within 30 km of Cape Town.*waybill D2L1/);
      expect(f.root.shipping_recon.junidLines["9001"]).toBeUndefined();
      expect(d.mails).toHaveLength(0);
    });

    it("no locker near and the door rate over the ceiling: held as courier not booked with the ceiling's reason, Junid told both", async () => {
      const f = fakeDb(liveOrder({ deliveryMode: "locker", maxChargeRand: 10 }));
      const sh = shopify({ fos });
      const creates = [];
      await runOrdersPoll(deps(f, sh, { courier: farCourier(creates), geocoder }).deps);
      expect(creates).toEqual([]);
      expect(sh.calls.some((c) => c.query.includes("fulfillmentCreate"))).toBe(false);
      expect(order(f)).toMatchObject({ fulfilState: "courier_failed", attention: { kind: "courier_failed" }, shipping: { booking: { noLocker: true, doorTried: true } } });
      expect(order(f).courierError).toMatch(/^quote R[\d.]+ is over the R10 ceiling$/);
      expect(f.root.shipping_recon.junidLines["9001-door-refused"].text).toMatch(/no Courier Guy locker within 30 km of Cape Town.*so door-to-door was priced.*over the R10 ceiling, not booked/);
    });

    describe("orders ALREADY \"courier not booked\" because there was no locker are handed back ONCE (Junid, 24 Nov 2026)", () => {
      const NO_LOCKER = "no Courier Guy locker within 30 km of Cape Town (the nearest, Astron Energy, is 99 km away)";
      // As the 20 Nov rule left it: courier_failed, shipping/booking { noLocker: true }, the "Not booked" line already queued.
      const refused = ({ shipping: shippingOver = {}, ...over } = {}, cfg = {}) => {
        const w = liveOrder({ deliveryMode: "locker", ...cfg });
        Object.assign(w.online_orders[9001], {
          fulfilState: "courier_failed", fulfil: { ...w.online_orders[9001].fulfil, state: "courier_failed" }, courierError: NO_LOCKER,
          attention: { kind: "courier_failed", reason: `Packed, but Courier Guy was not booked: ${NO_LOCKER}`, at: NOW - 1000, mailedAt: NOW - 900 }, attentionOpen: true,
          ...over,
        });
        w.online_orders[9001].shipping = { ...w.online_orders[9001].shipping, booking: { skipped: true, reason: NO_LOCKER, noLocker: true, at: NOW - 1000 }, ...shippingOver };
        w.shipping_recon = { junidLines: { 9001: { orderId: "9001", text: `#1: ${NO_LOCKER}. Not booked (door-to-locker only).`, at: NOW - 1000, sentAt: NOW - 500 } } };
        return w;
      };

      it("picked up by the tick, booked door-to-door, fulfilled, the attention cleared, the booking record replaced, Junid's second line queued", async () => {
        const f = fakeDb(refused());
        const sh = shopify({ fos });
        const creates = [];
        await runOrdersPoll(deps(f, sh, { courier: farCourier(creates), geocoder }).deps);
        expect(creates).toHaveLength(1);
        expect(creates[0]).not.toHaveProperty("delivery_pickup_point_id");
        expect(order(f)).toMatchObject({ fulfilState: "done", shipping: { waybill: "D2L1", deliveryMode: "door", doorFallback: { kind: "none_near" }, doorRetry: { by: "tick", reason: NO_LOCKER }, booking: { waybill: "D2L1" } } });
        expect(order(f).shipping.booking.noLocker).toBeUndefined();
        expect(order(f).attention).toBeUndefined();
        expect(order(f).courierError).toBeUndefined();
        expect(f.root.shipping_recon.junidLines["9001-door"].text).toMatch(/booked door-to-door: no Courier Guy locker within 30 km/);
        expect(sh.calls.filter((c) => c.query.includes("fulfillmentCreate"))).toHaveLength(1);
      });

      it("ONCE: when the door-to-door booking is refused too (over the ceiling) the order is not handed back on the next ticks", async () => {
        const f = fakeDb(refused({}, { maxChargeRand: 10 }));
        const rates = [];
        const courier = { ...farCourier(), getRates: async (body) => { rates.push(body); return body.delivery_pickup_point_id ? { rates: [] } : doorRates; } };
        await runOrdersPoll(deps(f, shopify({ fos }), { courier, geocoder }).deps);
        expect(order(f)).toMatchObject({ fulfilState: "courier_failed", shipping: { doorRetry: { by: "tick" } } });
        expect(order(f).courierError).toMatch(/over the R10 ceiling/);
        const asked = rates.length;
        expect(asked).toBeGreaterThan(0);
        // …and a later tick whose reason is a no-locker one again (a person pressed Retry with the fallback switched off, say) is still not handed back
        await f.db.ref("online_orders/9001").update({ courierError: NO_LOCKER });
        await runOrdersPoll(deps(f, shopify({ fos }), { courier, geocoder }).deps);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier, geocoder }).deps);
        expect(rates.length).toBe(asked);
        expect(order(f).fulfilState).toBe("courier_failed");
      });

      it("the fallback switched off does not spend the one try: nothing is claimed, and once it is back on the order is handed back (CodeRabbit, #984)", async () => {
        const f = fakeDb(refused({}, { locker: { doorFallback: false } }));
        const creates = [];
        await runOrdersPoll(deps(f, shopify({ fos }), { courier: farCourier(creates), geocoder }).deps);
        expect(creates).toEqual([]);
        expect(order(f).fulfilState).toBe("courier_failed");
        expect(order(f).shipping.doorRetry).toBeUndefined();
        await f.db.ref("config/shipping/locker/doorFallback").set(true);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier: farCourier(creates), geocoder }).deps);
        expect(creates).toHaveLength(1);
        expect(order(f)).toMatchObject({ fulfilState: "done", shipping: { deliveryMode: "door", doorRetry: { by: "tick" } } });
      });

      it("booked by retry-no-locker.mjs but never handed back: the tick hands it back and Shopify is fulfilled with that waybill, nothing booked again (CodeRabbit, #984)", async () => {
        const f = fakeDb(refused({ shipping: {
          doorRetry: { at: NOW - 5, by: "cli" }, provider: "courier_guy", shipmentId: 77, waybill: "DOOR77", trackingReference: "DOOR77", service: "ECO", cost: 100,
          deliveryMode: "door", doorFallback: { reason: NO_LOCKER, kind: "none_near", at: NOW - 5 }, courierBooking: { state: "booked", at: NOW - 5 },
        } }));
        const sh = shopify({ fos });
        const creates = [];
        await runOrdersPoll(deps(f, sh, { courier: farCourier(creates), geocoder }).deps);
        expect(creates).toEqual([]);
        expect(order(f)).toMatchObject({ fulfilState: "done", shipping: { waybill: "DOOR77" } });
        expect(sh.calls.filter((c) => c.query.includes("fulfillmentCreate"))).toHaveLength(1);
      });

      it("left alone: another reason, a held claim, a named locker, a half-booked split, an order already booked, the live switch off", async () => {
        const cases = [
          refused({ courierError: "no Courier Guy locker could be chosen for Cape Town: the address could not be placed on the map" }),
          refused({ courierError: "HTTP 400 bad address" }),
          refused({ shipping: { courierBooking: { state: "booking", at: NOW - 60_000 } } }), // a claim another shipper holds
          refused({ shipping: { lockerChoice: { id: "CG1", by: "hand" } } }),
          refused({ shipping: { partial: { count: 2, locker: { id: "RVM01240" }, shipments: [{ waybill: "WB1", shipmentId: 1 }] } } }),
          refused({ shipping: { doorRetry: { at: NOW - 5, by: "cli" } } }),
          refused({}, { live: false }),
          refused({ incoming: { conditionHold: { at: NOW - 5, by: "junid" } } }), // Junid's "not good" hold (CodeRabbit, #984)
        ];
        for (const [n, w] of cases.entries()) {
          const f = fakeDb(w);
          const creates = [];
          await runOrdersPoll(deps(f, shopify({ fos }), { courier: farCourier(creates), geocoder }).deps);
          expect([n, creates]).toEqual([n, []]);
          expect(order(f).fulfilState).toBe("courier_failed");
          expect(order(f).courierError).toBe(w.online_orders[9001].courierError);
        }
      });
    });

    it("Retry (back to pending) re-runs the booking only, then fulfils with the waybill and clears the attention", async () => {
      const f = fakeDb(liveOrder());
      await runOrdersPoll(deps(f, shopify({ fos }), { courier: failing(Object.assign(new Error("HTTP 400"), { status: 400 })) }).deps);
      expect(order(f).fulfilState).toBe("courier_failed");
      await f.db.ref("online_orders/9001").update({ fulfilState: "pending", "fulfil/state": "pending" }); // the POS Retry
      const sh = shopify({ fos });
      const courier = { ...fakeCourier(), createShipment: async () => ({ id: 8, short_tracking_reference: "RTY777", charged_amount: 120 }) };
      await runOrdersPoll(deps(f, sh, { courier }).deps);
      expect(sh.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toEqual({ number: "RTY777", company: "The Courier Guy" });
      expect(order(f)).toMatchObject({ fulfilState: "done", shipping: { waybill: "RTY777" } });
      expect(order(f).attention).toBeUndefined();
      expect(order(f).courierError).toBeUndefined();
    });

    // COURIER GUY ACCOUNT OUT OF FUNDS (17 Dec 2026: 35 packed orders waited for a tap on Retry after the top-up).
    describe("refused for lack of Courier Guy funds: retried by itself", () => {
      const WHY = "Courier Guy POST /shipments → HTTP 400: insufficient funds for the account";
      const noFunds = () => { throw Object.assign(new Error(WHY), { status: 400 }); };
      const IDS = ["9001", "9002", "9003"];
      // Three refused orders, 9002 the longest waiting.
      const waiting = (over = {}, cfg = {}) => {
        const w = liveOrder(cfg);
        const base = w.online_orders[9001];
        const at = { 9001: NOW - 2000, 9002: NOW - 3000, 9003: NOW - 1000 };
        for (const id of IDS) {
          w.online_orders[id] = JSON.parse(JSON.stringify({
            ...base, shopifyGid: `gid://shopify/Order/${id}`, hubOrders: null, fulfilState: "courier_failed", fulfil: { ...base.fulfil, state: "courier_failed" }, courierError: WHY,
            attention: { kind: "courier_failed", reason: `Packed, but Courier Guy was not booked: ${WHY}`, at: at[id], mailedAt: NOW - 500 }, attentionOpen: true,
            shipping: { ...base.shipping, geoAsked: 1, courierBooking: { state: "failed", at: at[id], error: WHY } }, ...over,
          }));
        }
        return w;
      };
      // Courier Guy with money for `n` parcels.
      const account = (n) => {
        const creates = [];
        return { creates, ...fakeCourier(), createShipment: async (b) => { creates.push(b); if (creates.length > n) noFunds(); return { id: creates.length, short_tracking_reference: `WB${creates.length}`, charged_amount: 100 }; } };
      };
      const states = (f) => IDS.map((id) => order(f, id).fulfilState);

      it("the account still empty: ONE request for the whole group, the longest-waiting order, and no second email", async () => {
        const f = fakeDb(waiting());
        const courier = account(0);
        const d = deps(f, shopify({ fos }), { courier });
        await runOrdersPoll(d.deps);
        expect(courier.creates).toHaveLength(1);
        expect(states(f)).toEqual(["courier_failed", "courier_failed", "courier_failed"]);
        expect(order(f, "9002").shipping.fundsRetry).toMatchObject({ n: 1, mailedAt: NOW - 500 });
        expect(order(f, "9001").shipping.fundsRetry).toBeUndefined();
        expect(order(f, "9002").attention).toMatchObject({ kind: "courier_failed", repeat: true });
        expect(d.mails).toEqual([]);
        // The next tick, moments later, asks nothing: the wait counts from the group's newest try.
        await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
        expect(courier.creates).toHaveLength(1);
      });

      it("topped up: every waiting order is booked once and fulfilled in the same tick", async () => {
        const f = fakeDb(waiting());
        const courier = account(99);
        const sh = shopify({ fos });
        await runOrdersPoll(deps(f, sh, { courier }).deps);
        expect(courier.creates).toHaveLength(3);
        expect(states(f)).toEqual(["done", "done", "done"]);
        expect(order(f, "9002").shipping.waybill).toBe("WB1"); // the longest waiting first
        for (const id of IDS) { expect(order(f, id).courierError).toBeUndefined(); expect(order(f, id).attention).toBeUndefined(); }
        await runOrdersPoll(deps(f, sh, { courier }).deps);
        expect(courier.creates).toHaveLength(3); // never twice
      });

      it("money for one parcel only: one booked, the next refusal ends the round", async () => {
        const f = fakeDb(waiting());
        const courier = account(1);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
        expect(courier.creates).toHaveLength(2);
        expect(states(f)).toEqual(["courier_failed", "done", "courier_failed"]);
      });

      it("left alone: live off, a person's hold, a held or unknown claim, already booked, another reason", async () => {
        const ship = (x) => ({ shipping: { ...waiting().online_orders[9001].shipping, ...x } });
        const cases = [
          waiting({}, { live: false }),
          waiting({ incoming: { conditionHold: { at: 1, by: "junid" } } }),
          waiting(ship({ courierBooking: { state: "booking", at: Date.now() } })),
          waiting({ courierError: "quote R506.09 is over the R500 ceiling" }),
        ];
        for (const [n, w] of cases.entries()) {
          const f = fakeDb(w);
          const courier = account(99);
          await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
          expect([n, courier.creates.length]).toEqual([n, 0]);
          expect(states(f)).toEqual(["courier_failed", "courier_failed", "courier_failed"]);
        }
        const one = waiting().online_orders[9001];
        expect(fundsRefused(one)).toBe(WHY);
        for (const s of [{ courierBooking: { state: "unknown" } }, { courierBooking: { state: "failed", released: { at: 1 } } }, { waybill: "X1" }, { shipmentId: 4 }])
          expect(fundsRefused({ ...one, shipping: { ...one.shipping, ...s } })).toBeNull();
        expect(fundsRefused({ ...one, status: "ready" })).toBeNull();
        expect(fundsRefused({ ...one, fulfilState: "courier_hold" })).toBeNull();
      });

      // A write or read made just before the poller's own at `path` (the first time only).
      const before = (f, path, fn) => {
        const real = f.db.ref.bind(f.db);
        let done = false;
        f.db.ref = (p) => { if (!done && p === path) { done = true; fn(real); } return real(p); };
      };
      const LOCK9002 = `${SHIP_LOCKS_PATH}/9002`;
      const otherShipper = (real) => real(LOCK9002).set({ owner: "fast", host: "other-mac", pid: 1, token: "t", at: Date.now() });

      it("fast-ship has the order (the ship lock) and gives no answer in time: the round ends, the tick books nothing", async () => {
        const f = fakeDb(waiting());
        await otherShipper(f.db.ref.bind(f.db));
        const courier = account(99);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier, fundsWaitUntilMs: 0 }).deps);
        expect(courier.creates).toEqual([]);
        expect(states(f)).toEqual(["courier_failed", "pending", "courier_failed"]);
      });

      it("fast-ship's own answer is waited for: refused again ends the round, booked lets the others follow", async () => {
        for (const [answer, creates] of [[{ fulfilState: "courier_failed", courierError: WHY }, 0], [{ fulfilState: "done", "shipping/waybill": "FAST1" }, 2]]) {
          const f = fakeDb(waiting());
          await otherShipper(f.db.ref.bind(f.db));
          const courier = account(99);
          const ticking = runOrdersPoll(deps(f, shopify({ fos }), { courier, fundsPollMs: 5 }).deps);
          const watch = setInterval(() => { if (order(f, "9002").fulfilState === "pending") { clearInterval(watch); f.db.ref("online_orders/9002").update(answer); } }, 5);
          await ticking;
          clearInterval(watch);
          expect([answer.fulfilState, courier.creates.length]).toEqual([answer.fulfilState, creates]);
        }
      });

      it("the ship step throws after the hand-back: the order is not stranded (the tick's own SHIP books it), the round ends", async () => {
        const f = fakeDb(waiting());
        before(f, "online_orders/9002/jimmyStatus", () => { throw new Error("database gone"); });
        const courier = account(99);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
        expect(courier.creates).toHaveLength(1);
        expect(states(f)).toEqual(["courier_failed", "done", "courier_failed"]);
      });

      it("…and when that throw comes after the start limit, the order waits for the next tick", async () => {
        const f = fakeDb(waiting());
        const d = deps(f, shopify({ fos }), { courier: account(99), startedAtMs: Date.now() - FUNDS_START_BY_MS + 60_000 }).deps;
        const realNow = Date.now;
        before(f, "online_orders/9002/jimmyStatus", () => { const late = realNow() + 61_000; vi.spyOn(Date, "now").mockImplementation(() => late); throw new Error("database gone"); });
        try { await runOrdersPoll(d); } finally { Date.now.mockRestore?.(); }
        expect(d.courier.creates).toEqual([]);
        expect(states(f)).toEqual(["courier_failed", "pending", "courier_failed"]);
        const courier = account(99);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
        expect(order(f, "9002").fulfilState).toBe("done");
      });

      it("stopped by a person between the hand-back and the booking: never booked; the others go on", async () => {
        const f = fakeDb(waiting());
        before(f, LOCK9002, (real) => { real("online_orders/9002").update({ fulfilState: "courier_hold" }); });
        const courier = account(99);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
        expect(courier.creates).toHaveLength(2);
        expect(states(f)).toEqual(["done", "courier_hold", "done"]);
      });

      it("the cut-off follows the runner's limit, and is 2 minutes when no limit is said", () => {
        expect(fundsCutoffs(undefined)).toEqual({ startBy: 120_000, waitBy: 140_000 });
        expect(fundsCutoffs("nonsense")).toEqual({ startBy: 120_000, waitBy: 140_000 });
        expect(fundsCutoffs("60000")).toEqual({ startBy: 120_000, waitBy: 140_000 });
        expect(fundsCutoffs("360000")).toEqual({ startBy: 300_000, waitBy: 320_000 });
      });

      it("late in the tick (the runner kills it at 3 minutes) nothing is started", async () => {
        const f = fakeDb(waiting());
        const courier = account(99);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier, startedAtMs: Date.now() - FUNDS_START_BY_MS }).deps);
        expect(courier.creates).toEqual([]);
        expect(states(f)).toEqual(["courier_failed", "courier_failed", "courier_failed"]);
      });

      it("late in the tick an ordinary packed order is not booked either: it stays pending and the next tick books it", async () => {
        const w = waiting();
        w.online_orders[9002] = { ...w.online_orders[9002], fulfilState: "pending" };
        delete w.online_orders[9001]; delete w.online_orders[9003];
        const f = fakeDb(w);
        const courier = account(99);
        await runOrdersPoll(deps(f, shopify({ fos }), { courier, startedAtMs: Date.now() - FUNDS_START_BY_MS }).deps);
        expect(courier.creates).toEqual([]);
        expect(order(f, "9002").fulfilState).toBe("pending");
        await runOrdersPoll(deps(f, shopify({ fos }), { courier }).deps);
        expect(courier.creates).toHaveLength(1);
        expect(order(f, "9002").fulfilState).toBe("done");
      });

      it("the runner tells its poll child the limit it really kills at", async () => {
        const { readFileSync } = await import("node:fs");
        const src = readFileSync(new URL("../reconcile-runner.mjs", import.meta.url), "utf8");
        expect(src).toMatch(/ORDERS_POLL_LIMIT_MS: String\(ORDERS_TIMEOUT_MS\)/);
        expect(src).toMatch(/\}, ORDERS_TIMEOUT_MS\);/);
      });

      it("the wait counts from the newest refusal of the whole group, so one fresh refusal holds them all", () => {
        const o = waiting().online_orders;
        const due = NOW - 1000 + FUNDS_RETRY_AFTER_MS;
        expect(fundsRetryRound(o, due - 1)).toEqual([]);
        expect(fundsRetryRound(o, due).map(([id]) => id)).toEqual(["9002", "9001", "9003"]);
      });

      it("the email: said again only after a day, and an unsent one is still owed", async () => {
        const o = waiting().online_orders[9001];
        const said = (mailedAt) => ({ ...o, shipping: { ...o.shipping, fundsRetry: { n: 1, at: 1, ...(mailedAt ? { mailedAt } : {}) } } });
        expect(fundsMailRepeats(said(NOW), NOW + FUNDS_MAIL_EVERY_MS - 1)).toBe(true);
        expect(fundsMailRepeats(said(NOW), NOW + FUNDS_MAIL_EVERY_MS)).toBe(false);
        expect(fundsMailRepeats(said(null), NOW)).toBe(false);
        expect(fundsMailRepeats({ ...said(NOW), courierError: "address check: no town" }, NOW + 1)).toBe(false); // another reason is news
        // a repeat's own stamp never moves the day on
        const w = waiting({ attention: { kind: "courier_failed", reason: WHY, at: NOW, mailedAt: NOW + 9, repeat: true } });
        w.online_orders[9001].shipping.fundsRetry = { n: 1, at: 1, mailedAt: NOW - 77 };
        // refused again a moment ago (a person's Retry): not claimed until its wait is over
        expect(await claimFundsRetry(fakeDb(w).db, "9001", { at: NOW + FUNDS_RETRY_AFTER_MS - 1 })).toBeNull();
        const v = await claimFundsRetry(fakeDb(w).db, "9001", { at: NOW + FUNDS_RETRY_AFTER_MS });
        expect(v.shipping.fundsRetry).toMatchObject({ n: 2, mailedAt: NOW - 77 });
      });
    });

    it("an already-booked order fulfils with the waybill it has", async () => {
      const w = liveOrder();
      w.online_orders[9001].shipping = { ...w.online_orders[9001].shipping, provider: "courier_guy", shipmentId: 5, waybill: "LD-1" };
      const f = fakeDb(w);
      const sh = shopify({ fos });
      await runOrdersPoll(deps(f, sh).deps);
      expect(sh.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toEqual({ number: "LD-1", company: "The Courier Guy" });
    });

    it("live OFF: a courier error never holds the fulfilment", async () => {
      const w = liveOrder(); w.config.shipping.live = false;
      const f = fakeDb(w);
      const out = await runOrdersPoll(deps(f, shopify({ fos }), { courier: { getRates: async () => { throw new Error("down"); } } }).deps);
      expect(out.fulfilled).toBe(1);
    });
  });

  it("a courier failure is recorded and never blocks the fulfilment", async () => {
    const f = fakeDb(packed());
    const courier = { getRates: async () => { throw new Error("x"); } };
    const boom = { ...deps(f, shopify({ fos }), { courier }).deps, db: f.db };
    const out = await runOrdersPoll(boom);
    expect(out.fulfilled).toBe(1);
    expect(order(f).shipping.booking.skipped).toBe(true);
  });

  it("a booking record that cannot be written never blocks the fulfilment", async () => {
    const f = fakeDb(packed());
    const realRef = f.db.ref.bind(f.db);
    const db = { ...f.db, ref: (path) => {
      const r = realRef(path);
      return path === "online_orders/9001/shipping/booking" ? { ...r, set: async () => { throw new Error("Cannot set NaN"); } } : r;
    } };
    const out = await runOrdersPoll({ ...deps(f, shopify({ fos })).deps, db });
    expect(out.fulfilled).toBe(1);
    expect(order(f).fulfilState).toBe("done");
  });

  it("a real booking replaces a recorded dry run; the whole shipping node is never nested", async () => {
    const f = fakeDb(packed());
    await f.db.ref("online_orders/9001/shipping").update({ booking: { skipped: true, dryRun: { x: 1 } }, shipmentId: 5, provider: "courier_guy", waybill: "LD-1" });
    await runOrdersPoll(deps(f, shopify({ fos })).deps);
    // shipmentId present → bookShipment says "already booked" (skipped) — the dry run stays, nothing nested
    expect(order(f).shipping.booking).toMatchObject({ skipped: true, dryRun: { x: 1 } });
    expect(order(f).shipping.booking.shipping).toBeUndefined();
  });

  it("a fulfilment that failed before and now lands clears its attention", async () => {
    const f = fakeDb(packed());
    await f.db.ref("online_orders/9001").update({ attention: { kind: "fulfil_failed", reason: "x", at: 1, mailedAt: 2 }, attentionOpen: true });
    await runOrdersPoll(deps(f, shopify({ fos })).deps);
    expect(order(f).fulfilState).toBe("done");
    expect(order(f).attention).toBeUndefined();
    expect(order(f).attentionOpen).toBeUndefined();
  });

  it("sends no tracking when none was typed", async () => {
    const f = fakeDb(packed());
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh).deps);
    expect(sh.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toBeUndefined();
  });

  it("a failure leaves the sale alone: failed, attention, email — and no POS write of any kind", async () => {
    const f = fakeDb(packed());
    const d = deps(f, shopify({ fos, fulfilErrors: ["Fulfillment order is closed"] }));
    const out = await runOrdersPoll(d.deps);
    expect(out.fulfilFailed).toBe(1);
    expect(order(f)).toMatchObject({ status: "packed", fulfilState: "failed", fulfil: { state: "failed", attempts: 1 }, attentionOpen: true, attention: { kind: "fulfil_failed" } });
    expect(d.mails).toHaveLength(1);
    expect(f.writes.some(([, p]) => p.startsWith("pos/"))).toBe(false);
  });

  it("an order already fulfilled in the Shopify admin is simply done", async () => {
    const f = fakeDb(packed());
    const sh = shopify({ fos: [] });
    await runOrdersPoll(deps(f, sh).deps);
    expect(sh.calls.some((c) => c.query.includes("fulfillmentCreate"))).toBe(false);
    expect(order(f)).toMatchObject({ fulfilState: "done", fulfil: { alreadyDone: true } });
  });
});

// An online EXCHANGE's replacement (Jimmy, marathon-dm-agent src/jimmy/reserve.js):
// /online_orders/exchange-<orderNumber>-<paidAtMs>, NO shopifyGid. Packed by the
// POS like any website order; shipped through this same flow; finished with
// no Shopify call at all (owner decision 2026-10-30).
describe("an online exchange ships through the normal pack/courier flow", () => {
  const EX = "exchange-1789-1761800000000";
  const exchangeWorld = (cfg = {}, over = {}) => world({
    config: { onlineOrders: { enabled: false }, shipping: { deliveryMode: "door", collectionContact: { name: "The Marathon", mobile_number: "0310000000" }, ...cfg } },
    online_orders: {
      [EX]: {
        orderNumber: "1789-EX", shopifyName: "#1789-EX",
        customer: { name: "Thandi M" },
        shipping: { address: { name: "Thandi M", address1: "5 Esplanade Road", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa", phone: "0829999999" } },
        totals: { subtotalCents: 0, totalCents: 0 },
        status: "packed", fulfilState: "pending", fulfil: { state: "pending", attempts: 0 },
        lines: [{ pid: "TEE", size: "M", sizeKey: "M", qty: 1, title: "Club Tee", isFootwear: false, unitPriceCents: 0, exchangeFor: "SNK", source: { locationId: "marathon-pe", status: "handed" } }],
        exchange: { kind: "size", paidCents: 21800, paidVia: "payfast", paidAt: 1761800000000, ref: "EX1789", contactPhone: "+27821234567", relatedOrders: ["9001"] },
        ...over,
      },
    },
  });
  const fos = [{ id: "gid://shopify/FulfillmentOrder/7", status: "OPEN", lineItems: { nodes: [{ remainingQuantity: 1 }] } }];
  const shopifyWrites = (sh) => sh.calls.filter((c) => /fulfillmentCreate|fulfillmentOrders\(|order\(id:/.test(c.query));

  it("live: books Courier Guy with the record's address, contactPhone and #1789-EX, then finishes WITHOUT Shopify", async () => {
    const f = fakeDb(exchangeWorld({ live: true }));
    const sent = [];
    const courier = { ...fakeCourier(), createShipment: async (body) => { sent.push(body); return { id: 42, short_tracking_reference: "EXW123", charged_amount: 99 }; } };
    const sh = shopify({ fos });
    const out = await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      customer_reference: "#1789-EX",
      delivery_contact: { name: "Thandi M", mobile_number: "+27821234567" },
      delivery_address: { street_address: "5 Esplanade Road", city: "Cape Town", zone: "WC", code: "7441" },
    });
    expect(shopifyWrites(sh)).toEqual([]); // never a Shopify fulfilment call (no shopifyGid)
    expect(out.fulfilled).toBe(1);
    const o = order(f, EX);
    expect(o).toMatchObject({
      status: "packed", fulfilState: "done",
      fulfil: { state: "done", attempts: 1, at: NOW, note: expect.stringMatching(/No Shopify order/) },
      shipping: { provider: "courier_guy", shipmentId: 42, waybill: "EXW123", courierBooking: { state: "booked" }, booking: { waybill: "EXW123" } },
    });
    expect(o.shopifyGid).toBeUndefined();
    expect(o.courierError).toBeUndefined();
    expect(f.writes.some(([, p]) => p.startsWith("pos/"))).toBe(false);
  });

  it("live off: the dry run is recorded with the same payload; finished without Shopify, nothing booked", async () => {
    const f = fakeDb(exchangeWorld({ live: false }));
    const courier = fakeCourier();
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier }).deps);
    const booking = order(f, EX).shipping.booking;
    expect(booking).toMatchObject({ skipped: true, dryRun: { customer_reference: "#1789-EX", delivery_contact: { mobile_number: "+27821234567" } } });
    expect(courier.calls.map(([op]) => op)).toEqual(["getRates"]);
    expect(shopifyWrites(sh)).toEqual([]);
    expect(order(f, EX)).toMatchObject({ fulfilState: "done", fulfil: { state: "done", note: expect.stringMatching(/No Shopify order/) } });
    expect(order(f, EX).shipping.provider).toBeUndefined();
  });

  it("live off, the plan itself fails (no address): courier_failed, never finished (CodeRabbit #815)", async () => {
    const f = fakeDb(exchangeWorld({ live: false }, { shipping: {} }));
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier: fakeCourier() }).deps);
    expect(shopifyWrites(sh)).toEqual([]);
    expect(order(f, EX)).toMatchObject({ fulfilState: "courier_failed", attentionOpen: true });
  });

  it("Junid's condition hold (the returned item not in good condition): nothing booked, held with the reason; cleared → booked", async () => {
    const f = fakeDb(exchangeWorld({ live: true }, { incoming: { conditionHold: { at: 1, by: { uid: "system:jimmy-exchange-return" }, words: "torn sole" } } }));
    const sent = [];
    const courier = { ...fakeCourier(), createShipment: async (body) => { sent.push(body); return { id: 43, short_tracking_reference: "EXW124", charged_amount: 99 }; } };
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sent).toHaveLength(0);
    expect(courier.calls).toEqual([]);
    expect(order(f, EX)).toMatchObject({ fulfilState: "courier_failed", attentionOpen: true, attention: { kind: "courier_failed", reason: expect.stringMatching(/not in good condition/) } });
    // He says good (the hold goes) and the POS Retry puts it back to pending: booked.
    await f.db.ref(`online_orders/${EX}/incoming/conditionHold`).set(null);
    await f.db.ref(`online_orders/${EX}`).update({ fulfilState: "pending", "fulfil/state": "pending" });
    await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sent).toHaveLength(1);
    expect(order(f, EX).fulfilState).toBe("done");
  });

  it("an in-store exchange (Junid, 19 Nov 2026): the Pack is the hand-over — nothing booked, no Shopify, done", async () => {
    const f = fakeDb(exchangeWorld({ live: true }, { exchange: { kind: "exchange", paidCents: 0, paidAt: 1761800000000, inStore: { holdUntil: 1762059200000, acceptedAt: 1761800000000, by: "jamie" } } }));
    const sent = [];
    const courier = { ...fakeCourier(), createShipment: async (body) => { sent.push(body); return { id: 44, short_tracking_reference: "EXW125", charged_amount: 99 }; } };
    const sh = shopify({ fos });
    const out = await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sent).toHaveLength(0);
    expect(courier.calls).toEqual([]);
    expect(shopifyWrites(sh)).toEqual([]);
    expect(out.fulfilled).toBe(1);
    expect(order(f, EX)).toMatchObject({ status: "packed", fulfilState: "done", fulfil: { state: "done", note: expect.stringMatching(/In-store exchange/) } });
    expect(order(f, EX).shipping?.waybill).toBeUndefined();
  });

  it("live, booking fails: held as courier_failed exactly like a website order (no Shopify either way)", async () => {
    const f = fakeDb(exchangeWorld({ live: true }));
    const courier = { ...fakeCourier(), createShipment: async () => { throw Object.assign(new Error("HTTP 400 bad address"), { status: 400 }); } };
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(shopifyWrites(sh)).toEqual([]);
    expect(order(f, EX)).toMatchObject({ status: "packed", fulfilState: "courier_failed", attentionOpen: true, attention: { kind: "courier_failed" } });
  });

  it("a non-exchange record with no shopifyGid is never sent to Shopify with a missing id", async () => {
    const w = world({ online_orders: { 9001: { ref: "KQZ", status: "packed", fulfilState: "pending", fulfil: { state: "pending", attempts: 0 }, lines: [{ pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed" } }] } } });
    const f = fakeDb(w);
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh).deps);
    expect(sh.calls.some((c) => c.query.includes("fulfillmentCreate"))).toBe(false);
    expect(order(f)).toMatchObject({ fulfilState: "failed", fulfil: { error: expect.stringMatching(/no shopifyGid/) } });
  });

  it("numeric orders unchanged: a website order still fulfils on Shopify, with no exchange note", async () => {
    const f = fakeDb(world({ online_orders: { 9001: { ref: "KQZ", shopifyGid: "gid://shopify/Order/9001", status: "packed", fulfilState: "pending", fulfil: { state: "pending", attempts: 0 }, lines: [{ pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed" } }] } } }));
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh).deps);
    expect(sh.calls.filter((c) => c.query.includes("fulfillmentCreate"))).toHaveLength(1);
    expect(order(f)).toMatchObject({ fulfilState: "done", fulfil: { state: "done", attempts: 1 } });
    expect(order(f).fulfil.note).toBeUndefined();
  });
});

describe("a second parcel (items the first parcel was short) — Junid, 12 Nov 2026, #1859", () => {
  const RID = "9001r1";
  const SOLD = { saleId: "-SALE1", receiptNumber: "S-50548", fromOrder: "9001" };
  const reshipWorld = (cfg = {}, over = {}) => world({
    config: { onlineOrders: { enabled: true }, shipping: { deliveryMode: "door", collectionContact: { name: "The Marathon", mobile_number: "0310000000" }, ...cfg } },
    online_orders: {
      9001: { orderNumber: 1801, shopifyGid: "gid://shopify/Order/9001", status: "packed", fulfilState: "done", fulfil: { state: "done" }, shipping: { waybill: "39PPFL" }, lines: [{ pid: "TEE", sizeKey: "M", qty: 3, source: { status: "handed", locationId: "marathon-pe" } }] },
      [RID]: {
        orderNumber: 1801, shopifyGid: "gid://shopify/Order/9001", shopifyName: "#1801", followUpOf: "9001",
        reship: { of: "9001", why: "2 tees missing from the first parcel" },
        customer: { name: "Thandi M", phone: "+27821234567" },
        shipping: { address: { name: "Thandi M", address1: "5 Esplanade Road", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa", phone: "0829999999" } },
        totals: { subtotalCents: 0, currency: "ZAR" },
        status: "ready", basket: { 0: true },
        lines: [{ lineId: "l0r", pid: "TEE", size: "M", sizeKey: "M", qty: 2, title: "Club Tee", isFootwear: false, unitPriceCents: 25000, category: "Clothing", source: { locationId: "marathon-pe", status: "handed" }, reship: { ...SOLD, fromLine: 0 } }],
        ...over,
      },
    },
  });
  const FULFILMENT = { id: "gid://shopify/Fulfillment/77", status: "SUCCESS", createdAt: "2026-10-30T06:00:00Z", trackingInfo: [{ company: "The Courier Guy", number: "39PPFL", url: "https://portal.thecourierguy.co.za/track?ref=39PPFL" }] };
  const reshipShopify = ({ fulfillments = [FULFILMENT], errors = [] } = {}) => {
    const calls = [];
    const graphql = async (query, vars) => {
      calls.push({ query, vars });
      if (query.includes("orders(")) return { orders: { nodes: [], pageInfo: { hasNextPage: false } } };
      if (query.includes("fulfillmentTrackingInfoUpdate")) return { fulfillmentTrackingInfoUpdate: errors.length ? { fulfillment: null, userErrors: errors.map((message) => ({ message })) } : { fulfillment: { id: vars.id }, userErrors: [] } };
      if (query.includes("fulfillments(first")) return { order: { id: vars.id, cancelledAt: null, fulfillments } };
      throw new Error(`unexpected query ${query.slice(0, 60)}`);
    };
    return { graphql, calls };
  };

  it("while it waits for the Pack: it holds NOTHING (the units were sold and deducted by the first parcel) and stays Ready", async () => {
    const f = fakeDb(reshipWorld({ live: true }));
    await runOrdersPoll(deps(f, reshipShopify()).deps);
    expect(f.read("online_reservations")).toBeFalsy();
    expect(order(f, RID).status).toBe("ready");
    expect(order(f, RID).lines[0].source).toEqual({ locationId: "marathon-pe", status: "handed" }); // no strip entry, no hub order
    expect(f.writes.some(([, p]) => p.startsWith("orders/") || p.startsWith("displayChecks_active/") || p.startsWith("refill_requests/") || p.startsWith("stock/"))).toBe(false);
  });

  it("after the Pack: books its OWN Courier Guy waybill and adds it to the Shopify order's tracking, 39PPFL kept, no email", async () => {
    const f = fakeDb(reshipWorld({ live: true }, { status: "packed", pack: { noSale: true, by: "u1", at: NOW }, packedLines: { 0: true }, fulfilState: "pending", fulfil: { state: "pending", attempts: 0 } }));
    const sent = [];
    const courier = { ...fakeCourier(), createShipment: async (body) => { sent.push(body); return { id: 55, short_tracking_reference: "NEW123", charged_amount: 99 }; } };
    const sh = reshipShopify();
    const out = await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ customer_reference: "#1801", delivery_address: { street_address: "5 Esplanade Road", city: "Cape Town" } });
    const upd = sh.calls.find((c) => c.query.includes("fulfillmentTrackingInfoUpdate"));
    expect(upd.vars).toEqual({
      id: "gid://shopify/Fulfillment/77",
      t: { company: "The Courier Guy", numbers: ["39PPFL", "NEW123"], urls: ["https://portal.thecourierguy.co.za/track?ref=39PPFL", "https://portal.thecourierguy.co.za/track?ref=NEW123"] },
    });
    expect(upd.query).toMatch(/notifyCustomer: false/);
    expect(sh.calls.some((c) => c.query.includes("fulfillmentCreate"))).toBe(false); // nothing fulfilled twice
    expect(out.fulfilled).toBe(1);
    expect(order(f, RID)).toMatchObject({ fulfilState: "done", fulfil: { state: "done", note: expect.stringMatching(/NEW123 added/) }, shipping: { waybill: "NEW123", booking: { waybill: "NEW123" } } });
    // The first parcel's record is untouched.
    expect(order(f, "9001").shipping).toEqual({ waybill: "39PPFL" });
    expect(f.writes.some(([, p]) => p.startsWith("online_orders/9001/") || p === "online_orders/9001")).toBe(false);
  });

  it("a retry that finds the waybill already on Shopify is done without a second update", async () => {
    const f = fakeDb(reshipWorld({ live: true }, { status: "packed", pack: { noSale: true }, fulfilState: "pending", fulfil: { state: "pending", attempts: 1 }, shipping: { address: { name: "Thandi M", address1: "5 Esplanade Road", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa" }, waybill: "NEW123", courierBooking: { state: "booked", waybill: "NEW123" }, booking: { waybill: "NEW123" } } }));
    const courier = { ...fakeCourier(), createShipment: async () => { throw new Error("must not book twice"); } };
    const sh = reshipShopify({ fulfillments: [{ ...FULFILMENT, trackingInfo: [...FULFILMENT.trackingInfo, { company: "The Courier Guy", number: "NEW123", url: "u" }] }] });
    await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sh.calls.some((c) => c.query.includes("fulfillmentTrackingInfoUpdate"))).toBe(false);
    expect(order(f, RID)).toMatchObject({ fulfilState: "done", fulfil: { note: expect.stringMatching(/already on/) } });
  });

  it("a Shopify cancel of the order stops a second parcel not packed yet (exact reads, never a query)", async () => {
    const f = fakeDb(reshipWorld({ live: true }));
    const cancelled = { ...shopifyOrder({ updatedAt: "2026-10-21T09:59:00Z" }), cancelledAt: "2026-10-21T09:58:00Z" };
    const sh = { ...reshipShopify(), graphql: async (q, v) => (q.includes("orders(") ? { orders: { nodes: [cancelled], pageInfo: { hasNextPage: false } } } : reshipShopify().graphql(q, v)) };
    await runOrdersPoll(deps(f, sh).deps);
    expect(order(f, RID).status).toBe("cancelled");
    expect(order(f, "9001").cancelledAfterPack).toBe(true);
  });

  it("CodeRabbit #901: an existing number with no link gets the courier's link; a full list is refused, never truncated", async () => {
    const { addedTrackingInput } = await import("./shopifyOrders.mjs");
    const t = addedTrackingInput({ trackingInfo: [{ company: "The Courier Guy", number: "39PPFL", url: null }] }, { number: "NEW1", url: "u/NEW1", company: "The Courier Guy", fill: (n) => `u/${n}` });
    expect(t).toEqual({ company: "The Courier Guy", numbers: ["39PPFL", "NEW1"], urls: ["u/39PPFL", "u/NEW1"] });
    const f = fakeDb(reshipWorld({ live: true }, { status: "packed", pack: { noSale: true }, fulfilState: "pending", fulfil: { state: "pending", attempts: 0 } }));
    const courier = { ...fakeCourier(), createShipment: async () => ({ id: 57, short_tracking_reference: "NEW125", charged_amount: 99 }) };
    const many = Array.from({ length: 50 }, (_, i) => ({ company: "The Courier Guy", number: `N${i}`, url: "x" }));
    const sh = reshipShopify({ fulfillments: [{ ...FULFILMENT, trackingInfo: many }] });
    await runOrdersPoll(deps(f, sh, { courier }).deps);
    expect(sh.calls.some((c) => c.query.includes("fulfillmentTrackingInfoUpdate"))).toBe(false);
    expect(order(f, RID)).toMatchObject({ fulfilState: "failed", fulfil: { error: expect.stringMatching(/by hand/) } });
  });

  it("CodeRabbit #901: a cancel already flagged on the parent still finishes the second parcel's clean-up", async () => {
    const f = fakeDb(reshipWorld({ live: true }));
    await f.db.ref("online_orders/9001").update({ cancelledAfterPack: true });
    const cancelled = { ...shopifyOrder({ updatedAt: "2026-10-21T09:59:00Z" }), cancelledAt: "2026-10-21T09:58:00Z" };
    const sh = { ...reshipShopify(), graphql: async (q, v) => (q.includes("orders(") ? { orders: { nodes: [cancelled], pageInfo: { hasNextPage: false } } } : reshipShopify().graphql(q, v)) };
    await runOrdersPoll(deps(f, sh).deps);
    expect(order(f, RID).status).toBe("cancelled");
  });

  it("a POS Replace on a re-sent line is refused by the one swap implementation", async () => {
    const { swapOnlineOrderLine } = await import("../../lib/swap-line.mjs");
    const f = fakeDb(reshipWorld({ live: true }));
    const out = await swapOnlineOrderLine({ db: f.db, orderKey: RID, lineIndex: 0, newPid: "SNK", size: "8", now: NOW, increment, log: () => {} });
    expect(out).toMatchObject({ ok: false, refused: expect.stringMatching(/already sold on S-50548/) });
  });

  it("Shopify refuses the tracking: Packed, Shopify not updated (Retry), the waybill stands", async () => {
    const f = fakeDb(reshipWorld({ live: true }, { status: "packed", pack: { noSale: true }, fulfilState: "pending", fulfil: { state: "pending", attempts: 0 } }));
    const courier = { ...fakeCourier(), createShipment: async () => ({ id: 56, short_tracking_reference: "NEW124", charged_amount: 99 }) };
    await runOrdersPoll(deps(f, reshipShopify({ errors: ["nope"] }), { courier }).deps);
    expect(order(f, RID)).toMatchObject({ fulfilState: "failed", attentionOpen: true, shipping: { waybill: "NEW124" } });
  });
});

describe("one bad order never stops the rest", () => {
  it("is parked and retried by id; the cursor moves on", async () => {
    const f = fakeDb(world(), { failWritesUnder: "online_orders/9001" });
    const later = shopifyOrder({ id: "gid://shopify/Order/9002", legacyResourceId: "9002", number: 1802, name: "#1802", updatedAt: "2026-10-21T09:40:00Z" });
    const out = await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder(), later] })).deps);
    expect(out.errors).toHaveLength(1);
    expect(order(f, "9002")).toMatchObject({ orderNumber: 1802 }); // named by its Shopify number; no per-order code
    expect(f.read("online_orders_meta/cursorMs")).toBe(Date.parse("2026-10-21T09:40:00Z"));
    expect(f.read("online_orders_meta/retry/9001")).toMatchObject({ name: "#1801", attempts: 1 });
    // The fault clears; the next tick's list no longer carries 9001 — it is fetched by id.
    const g = fakeDb(f.root);
    const out2 = await runOrdersPoll(deps(g, shopify({ orders: [], byId: { 9001: shopifyOrder() } })).deps);
    expect(out2.errors).toEqual([]);
    expect(g.read("online_orders/9001")).toMatchObject({ orderNumber: 1801 });
    expect(g.read("online_orders_meta/retry")).toBeNull();
  });
});

describe("invariants", () => {
  it("never writes stock, the movement ledger or a sale", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z" })] })).deps);
    const bad = f.writes.filter(([, p]) => /^(stock|stock_movements|pos)\b/.test(p));
    expect(bad).toEqual([]);
    expect(f.read("stock")).toEqual(world().stock);
  });

  it("reads no whole node: every read is an exact path or an indexed query", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    const reads = [];
    const db = { ref: (path) => {
      const r = f.db.ref(path);
      return { ...r, get: () => { reads.push(["get", path]); return r.get(); }, orderByChild: (c) => ({ equalTo: (v) => ({ get: () => { reads.push(["query", `${path}?${c}=${v}`]); return r.orderByChild(c).equalTo(v).get(); } }) }) };
    } };
    await runOrdersPoll({ ...deps(f, shopify({ orders: [shopifyOrder()] })).deps, db });
    // Collections, a whole location's stock, a product's whole reservation
    // node, a store's whole display feed: none of these may be read.
    const WHOLE = [
      /^(online_orders|online_reservations|online_order_refs|orders|network|stock|shopify_sync|products|displayChecks_active|users)$/,
      /^stock\/[^/]+(\/[^/]+)?$/,
      /^online_reservations\/[^/]+$/,
      /^displayChecks_active\/[^/]+$/,
      /^shopify_sync\/_claims$/,
    ];
    const whole = reads.filter(([op, p]) => op === "get" && WHOLE.some((re) => re.test(p)));
    expect(whole).toEqual([]);
    expect(reads.filter(([op]) => op === "query").map(([, p]) => p)).toEqual(expect.arrayContaining(["online_orders?status=new", "online_orders?fulfilState=pending", "online_orders?attentionOpen=true"]));
  });

  it("a pack landing while the holds are written can never leave the packed order holding", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    // Junid hands everything over, so the next tick rewrites the rows… and
    // the POS pack lands in the middle of that write.
    await f.db.ref("online_reservations").set(null);
    let packedMidway = false;
    const db = { ref: (path) => {
      const r = f.db.ref(path);
      if (!path.startsWith("online_reservations/")) return r;
      return { ...r, set: async (v) => {
        await r.set(v);
        if (!packedMidway) { packedMidway = true; await f.db.ref("online_orders/9001/status").set("packed"); }
      } };
    } };
    await runOrdersPoll({ ...deps(f, shopify()).deps, db });
    expect(packedMidway).toBe(true);
    expect(f.read("online_reservations")).toBeNull();
  });
});

// ── Cost watch, 11 Nov 2026: what a tick downloads ───────────────────────────
// The profiler put this poller at ~150 MB a day for ~20 open orders. These pin
// the two cuts: an open order is not downloaded again after the keep pass's
// own transaction has just handed it back, and the attention mailer runs its
// all-orders query on a cadence instead of every tick — WITHOUT an attention
// on an order the tick handled ever waiting for that cadence.
describe("orders looked at side by side never compete for a unit", () => {
  const one = (n) => shopifyOrder({ id: `gid://shopify/Order/${n}`, legacyResourceId: String(n), name: `#${n}`, number: n, lineItems: { nodes: [{ ...shopifyOrder().lineItems.nodes[1], quantity: 1, currentQuantity: 1 }] } });
  const free = { hub1: {}, hub2: { TEE: { M: { qty: 1 } } } };
  const where = (f, id) => { const l = lineAt(f, 0, id); return [l.source.status, l.source.locationId ?? null]; };

  it("two orders sent back for routing in one tick, one unit left: the first gets it, the second does not", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [one(9001), one(9002)] })).deps);
    await f.db.ref("stock").set(free);
    for (const id of ["9001", "9002"]) await f.db.ref(`online_orders/${id}/lines/0/source`).set({ status: "reroute" });
    await f.db.ref("online_reservations").set(null);
    const out = await runOrdersPoll({ ...deps(f, shopify()).deps, nowMs: async () => NOW + 120_000 });
    expect(out.errors).toEqual([]);
    expect(where(f, "9001")).toEqual(["pick", "hub2"]);
    expect(where(f, "9002")[1]).toBeNull();
    const held = Object.values(f.read("online_reservations/TEE/M") || {}).reduce((n, h) => n + (h.locs?.hub2 || h.byLocation?.hub2 || h.hub2 || 0), 0);
    expect(held).toBe(1);
  });

  it("a unit the first order lets go of goes to the next in line, though a later order already had work to do", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [one(9001), one(9002), one(9003)] })).deps);
    await f.db.ref("stock").set(free);
    await f.db.ref("online_reservations").set({ TEE: { M: { 9001: f.read("online_reservations/TEE/M/9001") } } });
    // 9001 is let go (its hold still stands until this tick); 9002 waits on refill, quiet while that hold stands; 9003 is to be routed.
    await f.db.ref("online_orders/9001/lines/0/source").set({ status: "resolved" });
    await f.db.ref("online_orders/9002/lines/0/source").set({ status: "no_stock", waiting: { on: "refill", centralQty: 0, since: NOW, checkedAt: NOW } });
    await f.db.ref("online_orders/9003/lines/0/source").set({ status: "reroute" });
    await runOrdersPoll({ ...deps(f, shopify()).deps, nowMs: async () => NOW + 120_000 });
    expect(where(f, "9002")).toEqual(["pick", "hub2"]);
    expect(where(f, "9003")[1]).toBeNull();
  });
});

describe("what a tick downloads", () => {
  // Every read the poller makes, as [op, path]; `over` wraps single refs.
  function counting(f) {
    const reads = [];
    const db = { ref: (path) => {
      const r = f.db.ref(path);
      return {
        ...r,
        get: () => { reads.push(["get", path]); return r.get(); },
        transaction: (fn) => { reads.push(["txn", path]); return r.transaction(fn); },
        orderByChild: (c) => ({ equalTo: (v) => ({ get: () => { reads.push(["query", `${path}?${c}=${v}`]); return r.orderByChild(c).equalTo(v).get(); } }) }),
      };
    } };
    return { db, reads, of: (op, path) => reads.filter(([o, p]) => o === op && p === path).length };
  }
  const ON = { config: { onlineOrders: { enabled: true } } };
  const TICK = 2 * 60 * 1000;
  const at = (ms) => ({ nowMs: async () => ms });
  // What the display-check Function writes when a shop answers Not found.
  const notFound = (f, id = "9001", when = NOW + 1) => f.db.ref(`online_orders/${id}`).update({
    status: "needs_attention", attentionOpen: true, attention: { kind: "not_found", reason: "Not found at Marathon PE", at: when },
  });

  it("a quiet open order costs the status query and ONE exact read, and no transaction is ever opened on it", async () => {
    const f = fakeDb(world(ON));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    const before = JSON.stringify(order(f));
    const c = counting(f);
    const out = await runOrdersPoll({ ...deps(f, shopify()).deps, db: c.db, ...at(NOW + TICK) });
    expect(out.kept).toBe(1);
    expect(out.errors).toEqual([]);
    // Escalation is on here (enabled, no kill switch), so both re-reads the
    // old pass made — after the declined transaction, and "fresh" for the
    // escalation check — would have shown up as two exact gets.
    // The one read is the read-only look's (quietProbe.mjs); it replaced the declined transaction, which downloaded the same.
    expect(c.of("get", "online_orders/9001")).toBe(1);
    expect(c.of("txn", "online_orders/9001")).toBe(0);
    expect(JSON.stringify(order(f))).toBe(before); // and the quiet order is untouched
  });

  it("a line the hub marks Out of Stock is still seen in the SAME tick from the transaction's own result", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref("config/onlineOrders").set({ enabled: true, escalationOff: true });
    await runOrdersPoll({ ...deps(f, shopify()).deps, ...at(NOW + TICK) });
    const key = lineAt(f, 0).source.orderKeys[0];
    await f.db.ref("config/onlineOrders/routing/chainOff").set(true); // the chain move has its own cases (chainMove.test.mjs)
    await f.db.ref(`orders/${key}`).update({ status: "out_of_stock" });
    const c = counting(f);
    const d = deps(f, shopify(), at(NOW + 2 * TICK));
    await runOrdersPoll({ ...d.deps, db: c.db });
    expect(lineAt(f, 0).source.status).toBe("no_stock");
    expect(order(f)).toMatchObject({ status: "needs_attention", attentionOpen: true });
    expect(d.mails).toHaveLength(1); // raised by this tick, mailed by this tick — no sweep needed
    expect(c.of("query", "online_orders?attentionOpen=true")).toBe(0);
  });

  it("the escalation check is handed the order as the keep pass LEFT it (the no_stock line), with no second download", async () => {
    const f = fakeDb(world(ON));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref("config/onlineOrders/routing/chainOff").set(true); // the chain move has its own cases (chainMove.test.mjs)
    await f.db.ref(`orders/${lineAt(f, 0).source.orderKeys[0]}`).update({ status: "out_of_stock" });
    escalateCalls.length = 0;
    const c = counting(f);
    await runOrdersPoll({ ...deps(f, shopify()).deps, db: c.db, ...at(NOW + TICK) });
    const handed = escalateCalls.filter(([id]) => id === "9001").map(([, o]) => o.lines[0].source.status);
    // Before the keep pass: still on the hub's list. After it: the line this
    // very tick turned no_stock — the copy the old code re-read to obtain.
    // The order then turns needs_attention, and that status's own query finds
    // it again later in the same tick — as it always has — so the pair of
    // checks runs twice: [before, after] for "picking", then for
    // "needs_attention". A stale copy handed back would drop the second entry.
    // The first entry is the read-only look (quietProbe.mjs), which stops at the first write it would make.
    expect(handed).toEqual(["pick", "pick", "no_stock", "no_stock", "no_stock"]);
    // Three exact reads of the order: the read-only looks at it as "picking" and as "needs_attention", and the mailer's, which comes
    // after everything else: the order it is about to email Junid about.
    const whole = c.reads.map(([op, p], n) => (op === "get" && p === "online_orders/9001" ? n : -1)).filter((n) => n >= 0);
    expect(whole).toHaveLength(3);
    expect(c.reads[whole[2] - 1]).toEqual(["get", "online_orders/9001/attention"]);
  });

  it("the all-orders attention query runs on the first tick, is stamped, and is not run again inside the cadence", async () => {
    const f = fakeDb(world());
    const c1 = counting(f);
    await runOrdersPoll({ ...deps(f, shopify({ orders: [shopifyOrder()] })).deps, db: c1.db });
    expect(c1.of("query", "online_orders?attentionOpen=true")).toBe(1);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBe(NOW);
    const c2 = counting(f);
    await runOrdersPoll({ ...deps(f, shopify()).deps, db: c2.db, ...at(NOW + TICK) });
    expect(c2.of("query", "online_orders?attentionOpen=true")).toBe(0);
    // The open order is still looked at: one exact, tiny read of its attention.
    expect(c2.of("get", "online_orders/9001/attention")).toBe(1);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBe(NOW);
    const c3 = counting(f);
    await runOrdersPoll({ ...deps(f, shopify()).deps, db: c3.db, ...at(NOW + ATTENTION_SWEEP_MS) });
    expect(c3.of("query", "online_orders?attentionOpen=true")).toBe(1);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBe(NOW + ATTENTION_SWEEP_MS);
  });

  it("an attention ANOTHER writer raises on an open order is emailed on the very next tick, sweep or no sweep", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await notFound(f);
    const c = counting(f);
    const d = deps(f, shopify(), at(NOW + TICK));
    await runOrdersPoll({ ...d.deps, db: c.db });
    expect(c.of("query", "online_orders?attentionOpen=true")).toBe(0);
    expect(d.mails).toHaveLength(1);
    expect(d.mails[0].text).toContain("Not found at Marathon PE");
    expect(order(f).attention.mailedAt).toBe(NOW + TICK);
    // …and once only.
    const d2 = deps(f, shopify(), at(NOW + 2 * TICK));
    await runOrdersPoll(d2.deps);
    expect(d2.mails).toHaveLength(0);
  });

  it("an attention on a CLOSED order no tick handles waits for the sweep — at most ATTENTION_SWEEP_MS — and is then emailed", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref("online_orders/9001").update({ status: "packed", pack: { saleId: "S1" }, fulfilState: "done" });
    await f.db.ref("online_reservations").set(null);
    await f.db.ref("online_orders/9001").update({ attentionOpen: true, attention: { kind: "walkin_override", reason: "Sold to a walk-in", at: NOW + 1 } });
    const d = deps(f, shopify(), at(NOW + TICK));
    await runOrdersPoll(d.deps);
    expect(d.mails).toHaveLength(0);
    const last = deps(f, shopify(), at(NOW + ATTENTION_SWEEP_MS - 1));
    await runOrdersPoll(last.deps);
    expect(last.mails).toHaveLength(0);
    const due = deps(f, shopify(), at(NOW + ATTENTION_SWEEP_MS));
    await runOrdersPoll(due.deps);
    expect(due.mails).toHaveLength(1);
    expect(order(f).attention.mailedAt).toBe(NOW + ATTENTION_SWEEP_MS);
  });

  it("an email that could not be sent keeps the sweep due: it is retried on the NEXT tick, not ten minutes later", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref("online_orders/9001").update({ status: "packed", pack: { saleId: "S1" }, fulfilState: "done" });
    await f.db.ref("online_reservations").set(null);
    await f.db.ref("online_orders/9001").update({ attentionOpen: true, attention: { kind: "walkin_override", reason: "Sold to a walk-in", at: NOW + 1 } });
    const down = deps(f, shopify(), { ...at(NOW + ATTENTION_SWEEP_MS), send: async () => { throw new Error("smtp down"); } });
    await runOrdersPoll(down.deps);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBe(NOW); // not stamped: something is still unsent
    const none = deps(f, shopify(), { ...at(NOW + ATTENTION_SWEEP_MS + TICK), send: null });
    await runOrdersPoll(none.deps);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBe(NOW); // no sender on the machine: still due
    const up = deps(f, shopify(), at(NOW + ATTENTION_SWEEP_MS + 2 * TICK));
    await runOrdersPoll(up.deps);
    expect(up.mails).toHaveLength(1);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBe(NOW + ATTENTION_SWEEP_MS + 2 * TICK);
  });

  // The poller's OWN attentions on orders that are already closed (so not in
  // the keep pass): each must be emailed in the tick that raised it, with the
  // sweep not due. `swept` = a sweep ran one tick ago.
  const swept = { goLiveAtMs: GO_LIVE, attentionSweepAt: NOW - TICK };

  it("a Shopify fulfilment that fails after the pack is emailed in the same tick with no sweep", async () => {
    const f = fakeDb(world({
      online_orders_meta: swept,
      online_orders: { 9001: { ref: "KQZ", shopifyGid: "gid://shopify/Order/9001", status: "packed", fulfilState: "pending", fulfil: { state: "pending", attempts: 0 }, lines: [{ pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed" } }] } },
    }));
    const fos = [{ id: "gid://shopify/FulfillmentOrder/7", status: "OPEN", lineItems: { nodes: [{ remainingQuantity: 1 }] } }];
    const c = counting(f);
    const d = deps(f, shopify({ fos, fulfilErrors: ["Fulfillment order is closed"] }));
    const out = await runOrdersPoll({ ...d.deps, db: c.db });
    expect(out.fulfilFailed).toBe(1);
    expect(c.of("query", "online_orders?attentionOpen=true")).toBe(0);
    expect(d.mails).toHaveLength(1);
    expect(order(f).attention).toMatchObject({ kind: "fulfil_failed", mailedAt: NOW });
  });

  it("a cancellation after the pack is emailed in the same tick with no sweep", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref("online_orders/9001").update({ status: "packed", pack: { saleId: "S1" }, fulfilState: "done" });
    const c = counting(f);
    const d = deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z" })] }), at(NOW + TICK));
    const out = await runOrdersPoll({ ...d.deps, db: c.db });
    expect(out.flagged).toBe(1);
    expect(c.of("query", "online_orders?attentionOpen=true")).toBe(0);
    expect(d.mails).toHaveLength(1);
    expect(order(f).attention).toMatchObject({ kind: "cancelled_after_pack", mailedAt: NOW + TICK });
  });

  it("a cancelled order whose pair the hub already sent is emailed in the same tick with no sweep", async () => {
    const f = fakeDb(world(ON));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    await f.db.ref(`orders/${C(0)}`).update({ status: "ready" });
    const c = counting(f);
    const d = deps(f, shopify({ orders: [shopifyOrder({ cancelledAt: "2026-10-21T09:50:00Z", updatedAt: "2026-10-21T09:50:00Z" })] }), at(NOW + TICK));
    await runOrdersPoll({ ...d.deps, db: c.db });
    expect(order(f)).toMatchObject({ status: "cancelled", attentionOpen: true });
    expect(c.of("query", "online_orders?attentionOpen=true")).toBe(0);
    expect(d.mails).toHaveLength(1);
    expect(order(f).attention.mailedAt).toBe(NOW + TICK);
  });

  it("a sweep stamp from the future is not believed: the query runs", async () => {
    const f = fakeDb(world({ online_orders_meta: { goLiveAtMs: GO_LIVE, attentionSweepAt: NOW + 86_400_000 } }));
    const c = counting(f);
    await runOrdersPoll({ ...deps(f, shopify({ orders: [shopifyOrder()] })).deps, db: c.db });
    expect(c.of("query", "online_orders?attentionOpen=true")).toBe(1);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBe(NOW);
  });

  it("with no attentionOpen index the handled orders are still emailed (the query alone used to be the only way in)", async () => {
    const f = fakeDb(world(), { missingIndexes: ["attentionOpen"] });
    const stray = { id: "gid://shopify/LineItem/9", title: "Mystery", variantTitle: "XL", quantity: 1, currentQuantity: 1, variant: { id: V(999), product: { id: P(999) } } };
    const d = deps(f, shopify({ orders: [shopifyOrder({ lineItems: { nodes: [shopifyOrder().lineItems.nodes[1], stray] } })] }));
    const out = await runOrdersPoll(d.deps);
    expect([...out.missingIndex]).toEqual(["attentionOpen"]);
    expect(d.mails).toHaveLength(1);
    expect(f.read("online_orders_meta/attentionSweepAt")).toBeNull(); // a refused query is not a sweep
  });
});

describe("before the rules are pasted", () => {
  it("still pulls new orders in and holds them when the server refuses the indexed queries", async () => {
    const f = fakeDb(world(), { missingIndexes: ["status", "fulfilState", "attentionOpen"] });
    const out = await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    expect(out.ingested).toBe(1);
    expect(f.read("online_reservations/SNK/8/9001")).toMatchObject({ qty: 2 });
    expect([...out.missingIndex].sort()).toEqual(["attentionOpen", "fulfilState", "status"]);
    expect(out.errors).toEqual([]);
  });
});

describe("attentionMail", () => {
  it("names the order, the reason and where to resolve it", () => {
    const m = attentionMail({ ref: "WEB-1", shopifyName: "#1", customer: { name: "A" }, attention: { reason: "R" } });
    expect(m.subject).toBe("Website order #1 needs attention"); // the Shopify name, never the old code
    expect(m.text).toContain("R");
    expect(m.text).toContain("Settings → Online orders");
  });
});

describe("one three-letter code per hub order UNIT (owner decision 2026-10-21)", () => {
  const twoPairs = () => shopifyOrder({ lineItems: { nodes: [shopifyOrder().lineItems.nodes[0]] } }); // Air Runner 8 ×2 → hub1 + hub2

  it("two pairs on one order → two hub orders, two DIFFERENT letter-only codes (no I, no O), both claimed", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [twoPairs()] })).deps);
    const codes = Object.keys(f.read("orders"));
    expect(codes).toHaveLength(2);
    expect(new Set(codes).size).toBe(2);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z]{3}$/);
    for (const c of codes) expect(f.read(`online_order_refs/${c}`)).toMatchObject({ kind: "hub_unit" });
    expect(order(f).ref).toBeUndefined(); // the order itself has no code — it is #1801
    expect(Object.values(f.read("orders")).map((r) => r.onlineOrderNumber)).toEqual([1801, 1801]);
  });

  it("a re-run lands on the SAME codes — never a second hub order for one pair", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [twoPairs()] })).deps);
    const before = Object.keys(f.read("orders")).sort();
    // A crash after the hub orders landed but before the line recorded them:
    for (const i of [0, 1]) await f.db.ref(`online_orders/9001/lines/${i}/source`).set({ locationId: lineAt(f, i).source.locationId, status: "pick" });
    await runOrdersPoll(deps(f, shopify()).deps);
    expect(Object.keys(f.read("orders")).sort()).toEqual(before);
    expect([lineAt(f, 0).source.orderKeys, lineAt(f, 1).source.orderKeys].flat().sort()).toEqual(before);
  });

  it("a code another unit holds (< 180 days) is never reused — the next candidate is taken", async () => {
    const f = fakeDb(world({ config: { onlineOrders: { enabled: true } }, online_order_refs: { [C(0)]: { orderId: "7777:0:0:0", at: Date.parse("2026-10-20T00:00:00Z") } } }));
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder()] })).deps);
    expect(lineAt(f, 0).source.orderKeys).toEqual([C(0, 0, 0, 1)]);
    expect(f.read(`online_order_refs/${C(0)}/orderId`)).toBe("7777:0:0:0");
  });
});

describe("own courier and the address gate in the ship step (Junid, 24 Nov 2026)", () => {
  const fos = [{ id: "gid://shopify/FulfillmentOrder/7", status: "OPEN", lineItems: { nodes: [{ remainingQuantity: 1 }] } }];
  const liveWorld = (shipping = {}, cfg = {}) => world({
    config: { onlineOrders: { enabled: false }, shipping: { deliveryMode: "door", live: true, collectionContact: { name: "The Marathon", mobile_number: "0310000000" }, ...cfg } },
    online_orders: { 9001: {
      ref: "KQZ", orderNumber: 1801, shopifyGid: "gid://shopify/Order/9001", status: "packed", fulfilState: "pending", fulfil: { state: "pending", attempts: 0 },
      lines: [{ pid: "TEE", sizeKey: "M", qty: 1, source: { status: "handed" } }],
      customer: { name: "Nick B", phone: "+27791332206", email: "nick@example.com" },
      shipping: { address: { address1: "5 Esplanade Road", address2: "Century City", city: "Cape Town", province: "Western Cape", zip: "7441", country: "South Africa" }, ...shipping },
    } },
  });
  const noCreate = (creates) => ({ ...fakeCourier(), createShipment: async (b) => { creates.push(b); return { id: 1, short_tracking_reference: "TCG1", charged_amount: 99 }; } });

  it("ingestion marks an order tagged own-courier (shipping/ownCourier), and nothing else", async () => {
    const f = fakeDb(world());
    await runOrdersPoll(deps(f, shopify({ orders: [shopifyOrder({ tags: ["whatsapp-order", "own-courier", "jamie"] })] })).deps);
    expect(order(f).shipping.ownCourier).toMatchObject({ at: NOW, tag: "own-courier" });
    const g = fakeDb(world());
    await runOrdersPoll(deps(g, shopify({ orders: [shopifyOrder({ tags: ["whatsapp-order"] })] })).deps);
    expect(order(g).shipping.ownCourier).toBeUndefined();
  });

  it("own courier, no waybill yet: never booked, waits as 'courier not booked' with no attention, Shopify untouched", async () => {
    const f = fakeDb(liveWorld({ ownCourier: { at: NOW - 10 } }));
    const creates = [];
    const sh = shopify({ fos });
    const d = deps(f, sh, { courier: noCreate(creates) });
    await runOrdersPoll(d.deps);
    expect(creates).toEqual([]);
    expect(d.deps.courier.calls.filter((c) => c[0] === "getRates")).toEqual([]);
    expect(sh.calls.some((c) => c.query.includes("fulfillmentCreate"))).toBe(false);
    expect(order(f)).toMatchObject({ fulfilState: "courier_failed", courierError: expect.stringMatching(/^own courier: waiting/) });
    expect(order(f).attention).toBeUndefined();
    expect(d.mails).toHaveLength(0);
  });

  it("own courier: once Jamie writes the waybill, the tick hands it back and Shopify is fulfilled with it (company from ownCourier, else Other); nothing booked", async () => {
    const f = fakeDb(liveWorld({ ownCourier: { at: NOW - 10 } }));
    const creates = [];
    await runOrdersPoll(deps(f, shopify({ fos }), { courier: noCreate(creates) }).deps);
    expect(order(f).fulfilState).toBe("courier_failed");
    await f.db.ref("online_orders/9001/shipping/ownCourier").update({ waybill: "PAXI123", at: NOW, by: "jamie", courier: "Paxi" });
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier: noCreate(creates) }).deps);
    expect(creates).toEqual([]);
    expect(sh.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toEqual({ number: "PAXI123", company: "Paxi" });
    expect(order(f)).toMatchObject({ fulfilState: "done" });

    const g = fakeDb(liveWorld({ ownCourier: { at: NOW - 10, waybill: "W77", by: "jamie" } }));
    const sh2 = shopify({ fos });
    await runOrdersPoll(deps(g, sh2, { courier: noCreate(creates) }).deps);
    expect(creates).toEqual([]);
    expect(sh2.calls.find((c) => c.query.includes("fulfillmentCreate")).vars.fulfillment.trackingInfo).toEqual({ number: "W77", company: "Other" });
  });

  it("a WhatsApp order (whatsapp-<row>-<ms>, no Shopify order; Junid 6 Dec 2026): waits for its own courier's waybill, then finishes WITHOUT Shopify; nothing booked", async () => {
    const WA = "whatsapp-2-1796535593744";
    const waWorld = (ownCourier) => world({
      config: { onlineOrders: { enabled: false }, shipping: { deliveryMode: "door", live: true, collectionContact: { name: "The Marathon", mobile_number: "0310000000" } } },
      online_orders: { [WA]: {
        orderNumber: "3055", shopifyName: "#3055", customer: { name: "Faheem" },
        status: "packed", fulfilState: "pending", fulfil: { state: "pending", attempts: 0 },
        totals: { subtotalCents: 37500, shippingCents: 0, totalCents: 37500, currency: "ZAR" },
        lines: [{ pid: "SNK", sizeKey: "8", size: "8", qty: 1, unitPriceCents: 37500, source: { locationId: "hub1", status: "handed" } }],
        whatsapp: { by: "jamie", row: 2 },
        ...(ownCourier ? { shipping: { ownCourier } } : {}),
      } },
    });
    const creates = [];
    const f = fakeDb(waWorld({ tag: "own-courier", at: NOW - 10, by: "jamie", reference: "3055", courier: "Courier Guy" }));
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier: noCreate(creates) }).deps);
    expect(order(f, WA)).toMatchObject({ fulfilState: "courier_failed", courierError: expect.stringMatching(/^own courier: waiting/) });
    await f.db.ref(`online_orders/${WA}/shipping/ownCourier`).update({ waybill: "CG123456", at: NOW });
    const sh2 = shopify({ fos });
    const out = await runOrdersPoll(deps(f, sh2, { courier: noCreate(creates) }).deps);
    expect(creates).toEqual([]);
    expect(sh2.calls.filter((c) => /fulfillmentCreate|fulfillmentOrders\(|order\(id:/.test(c.query))).toEqual([]);
    expect(out.fulfilled).toBe(1);
    expect(order(f, WA)).toMatchObject({ fulfilState: "done", fulfil: { state: "done", note: expect.stringMatching(/WhatsApp order, own courier/) } });

    // Without an own courier it is NOT finished without Shopify (only an exchange or an own-courier WhatsApp order is):
    // the courier step stops it first ("Packed, courier not booked"), nothing is booked and Shopify is never called.
    const g = fakeDb(waWorld(null));
    const gCreates = [];
    const sh3 = shopify({ fos });
    await runOrdersPoll(deps(g, sh3, { courier: noCreate(gCreates) }).deps);
    expect(order(g, WA)).toMatchObject({ fulfilState: "courier_failed", courierError: expect.any(String) });
    expect(gCreates).toEqual([]);
    expect(sh3.calls.filter((c) => /fulfillmentCreate/.test(c.query))).toEqual([]);
  });

  it("an address whose postal code is another province's town (#2316: Umlazi with Vosloorus's 1475) is held: no quote, no booking, the hold written once", async () => {
    const f = fakeDb(liveWorld({ address: { address1: "BB 1112 Zibhebhu Avenue", address2: "Umlazi", city: "Umlazi BB, eThekwini", province: "KwaZulu-Natal", zip: "1475", country: "South Africa" } }));
    const creates = [];
    const d = deps(f, shopify({ fos }), { courier: noCreate(creates) });
    await runOrdersPoll(d.deps);
    expect(creates).toEqual([]);
    expect(d.deps.courier.calls.filter((c) => c[0] === "getRates")).toEqual([]);
    expect(order(f)).toMatchObject({ fulfilState: "courier_failed", courierError: expect.stringMatching(/^address check: the address says Umlazi but postal code 1475 \(Vosloorus, Gauteng\)/) });
    expect(order(f).shipping.addressHold).toMatchObject({ state: "asking", kind: "mismatch", code: "1475", addressPlace: "Umlazi", zipPlace: "Vosloorus" });
    expect(f.read("shipping_recon/addressHolds/9001")).toMatchObject({ state: "asking" });
    // The POS Retry re-asks the gate: held again, the hold untouched (asked once).
    const at = order(f).shipping.addressHold.at;
    await f.db.ref("online_orders/9001").update({ fulfilState: "pending", "fulfil/state": "pending" });
    await runOrdersPoll(deps(f, shopify({ fos }), { courier: noCreate(creates) }).deps);
    expect(creates).toEqual([]);
    expect(order(f).shipping.addressHold.at).toBe(at);
  });

  it("a consistent address books as before", async () => {
    const f = fakeDb(liveWorld());
    const creates = [];
    const sh = shopify({ fos });
    await runOrdersPoll(deps(f, sh, { courier: noCreate(creates) }).deps);
    expect(creates).toHaveLength(1);
    expect(order(f)).toMatchObject({ fulfilState: "done", shipping: { waybill: "TCG1" } });
    expect(order(f).shipping.addressHold).toBeUndefined();
  });
});

// 4 Dec 2026: with 160 orders open, one small read after another took the tick
// past the runner's 3-minute stop, and every order after the stop went unkept.
describe("a tick's small reads overlap", () => {
  it("an order's hold rows, and the orders' attention, are read side by side", async () => {
    const f = fakeDb(world());
    const peak = {}, open = {};
    const slow = (path, ref) => {
      const kind = /^online_reservations\//.test(path) ? "holds" : /\/attention$/.test(path) ? "attention" : null;
      if (!kind) return ref;
      return Object.assign(Object.create(ref), {
        get: async () => {
          open[kind] = (open[kind] || 0) + 1;
          peak[kind] = Math.max(peak[kind] || 0, open[kind]);
          await new Promise((r) => setTimeout(r, 3));
          open[kind] -= 1;
          return ref.get();
        },
      });
    };
    const db = { ...f.db, ref: (path) => slow(String(path), f.db.ref(path)) };
    const second = shopifyOrder({ id: "gid://shopify/Order/9002", legacyResourceId: "9002", name: "#1802", number: 1802 });
    const { deps: d } = deps(f, shopify({ orders: [shopifyOrder(), second] }), { db });
    await runOrdersPoll(d);
    // The sweep is not due a second time straight away: the touched orders are read one exact /attention each.
    await runOrdersPoll(d);
    expect(peak.holds).toBeGreaterThan(1);
    expect(peak.attention).toBeGreaterThan(1);
    expect(f.read("online_reservations/SNK/8/9001")).toBeTruthy();
    expect(f.read("online_reservations/TEE/M/9002")).toBeTruthy();
  });

  it("one hold row that can't be read: the order's other rows are still written, and the error is reported", async () => {
    const f = fakeDb(world());
    const db = { ...f.db, ref: (path) => (String(path) === "online_reservations/SNK/8/9001"
      ? Object.assign(Object.create(f.db.ref(path)), { get: async () => { throw new Error("read failed"); } })
      : f.db.ref(path)) };
    const { deps: d } = deps(f, shopify({ orders: [shopifyOrder()] }), { db });
    const s = await runOrdersPoll(d);
    expect(f.read("online_reservations/TEE/M/9001")).toBeTruthy();
    expect(f.read("online_reservations/SNK/8/9001")).toBeNull();
    expect(s.errors.join()).toMatch(/read failed/);
  });
});

// The blocked-customer hook (blockList.mjs): absent it changes nothing; present it keeps only its own order out.
describe("the blocked-customer check in the tick", () => {
  const orderPaths = (f) => Object.keys(f.read("online_orders") || {});
  const tick = async (screenOrder) => {
    const f = fakeDb(world());
    const sh = shopify({ orders: [shopifyOrder()] });
    await runOrdersPoll({ ...deps(f, sh).deps, screenOrder });
    return f;
  };
  it("writes nothing at all for a stopped order: no order, no hold, no feed entry", async () => {
    const f = await tick(() => true);
    expect(orderPaths(f)).toEqual([]);
    expect(f.read("online_reservations")).toBeFalsy();
    expect(f.read("orders")).toBeFalsy();
    expect(f.read("online_orders_meta/retry")).toBeFalsy();
  });
  it("takes a normal order in exactly as with no check at all", async () => {
    const [a, b] = [await tick(undefined), await tick(() => false)];
    expect(orderPaths(b)).toEqual(["9001"]);
    expect(b.read("")).toEqual(a.read(""));
  });
  it("parks, and still keeps out, a stopped order whose record cannot be written", async () => {
    const f = await tick(() => { throw new Error("disk full"); });
    expect(orderPaths(f)).toEqual([]);
    expect(f.read("online_orders_meta/retry/9001/error")).toContain("disk full");
  });
});

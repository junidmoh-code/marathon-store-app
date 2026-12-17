// ── The line swap: POS "Replace" → poller → THE swap (scripts/lib/swap-line.mjs) ──
// Through the real poll tick against the fake RTDB:
//   • swap before the pick (clothing): old strip entry closed, new one raised,
//     holds moved, difference owed → the agent's money slot + Junid emailed
//   • swap after the handover: RETURN TO SHELF (hub order stamped / Trophy strip
//     row / the order's returns record), nothing deducted, nothing moved
//   • footwear: the old three-letter hub order cancelled, a NEW code issued
//   • dearer: refused without the second tap; recorded with it
//   • the customer agent's swap and the manual swap leave the same line record
//   • the reconciler: after pack + fulfil both variants are pushed from app stock
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { runOrdersPoll } from "./poll.mjs";
import { candidateCode } from "./orderRefs.mjs";
import { fakeDb, increment } from "./fakeDb.testutil.mjs";
import { swapOnlineOrderLine, swappedLine, swapFromRecord, lineLedger } from "../../lib/swap-line.mjs";
import { runCustomerAgent } from "../../online/agent/run.mjs";
import { moneyAllowed } from "../../online/agent/core.mjs";
import { planProduct } from "../inventorySync.mjs";
import { holdRowsFor } from "./orderModel.mjs";

let fetchGuard;
beforeEach(() => { fetchGuard = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("NETWORK IS FORBIDDEN IN TESTS"); }); });
afterEach(() => fetchGuard.mockRestore());

const NOW = Date.parse("2026-10-24T08:00:00Z");
const GO_LIVE = Date.parse("2026-10-24T07:00:00Z");
const C = (i, g = 0, id = "9001") => candidateCode(`${id}:${i}:0:${g}`, 0);
const V = (n) => `gid://shopify/ProductVariant/${n}`;
const P = (n) => `gid://shopify/Product/${n}`;
const YASMIN = { uid: "u-yasmin", name: "Yasmin" };

function world(over = {}) {
  return {
    online_orders_meta: { goLiveAtMs: GO_LIVE },
    config: { onlineOrders: { enabled: true } },
    products: {
      SNK: { name: "Air Runner", categoryKey: "sneakers", category: "Footwear", sizes: ["8", "9"], retailPrice: 500, photoUrl: "https://x/snk.jpg" },
      KAP: { name: "Kapri White", categoryKey: "sneakers", category: "Footwear", sizes: ["8"], retailPrice: 500, photoUrl: "https://x/kap.jpg" },
      BLK: { name: "Kapri Black", categoryKey: "sneakers", category: "Footwear", sizes: ["8"], retailPrice: 500 },
      TEE: { name: "Club Tee", categoryKey: "tees", category: "Clothing", sizes: ["M"], barcodes: { M: "6001" }, retailPrice: 250, photoUrl: "https://x/tee.jpg" },
      POLO: { name: "Club Polo", categoryKey: "tees", category: "Clothing", sizes: ["M"], barcodes: { M: "7001" }, retailPrice: 200, photoUrl: "https://x/polo.jpg" },
      JKT: { name: "Club Jacket", categoryKey: "jackets", category: "Clothing", sizes: ["M"], barcodes: { M: "8001" }, retailPrice: 900 },
    },
    shopify_sync: {
      _claims: { 111: "SNK", 222: "TEE" },
      SNK: { shopifyProductId: P(111), variants: { 8: { shopifyVariantId: V(1108), shopifyInventoryItemId: "inv-snk-8" } } },
      TEE: { shopifyProductId: P(222), variants: { M: { shopifyVariantId: V(222001), shopifyInventoryItemId: "inv-tee-m" } } },
    },
    stock: {
      hub1: { SNK: { 8: { qty: 1 } }, KAP: { 8: { qty: 1 } }, BLK: { 8: { qty: 1 } } },
      hub2: {},
      "marathon-pe": { TEE: { M: { qty: 1 } }, JKT: { M: { qty: 1 } } },
      trophy: { POLO: { M: { qty: 2 } } },
    },
    ...over,
  };
}

function shopifyOrder() {
  return {
    id: "gid://shopify/Order/9001", legacyResourceId: "9001", name: "#1801", number: 1801,
    createdAt: "2026-10-24T07:30:00Z", updatedAt: "2026-10-24T07:31:00Z", cancelledAt: null,
    displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED",
    email: "buyer@example.com", phone: null,
    customer: { firstName: "Thandi", lastName: "M" },
    shippingAddress: { name: "Thandi M", address1: "1 Main Rd", city: "Gqeberha", zip: "6001", country: "South Africa" },
    currentSubtotalPriceSet: { shopMoney: { amount: "750.00", currencyCode: "ZAR" } },
    currentTotalPriceSet: { shopMoney: { amount: "850.00", currencyCode: "ZAR" } },
    totalShippingPriceSet: { shopMoney: { amount: "100.00" } },
    currentTotalTaxSet: { shopMoney: { amount: "0.00" } },
    lineItems: { nodes: [
      { id: "gid://shopify/LineItem/1", title: "Air Runner", variantTitle: "8", quantity: 1, currentQuantity: 1, variant: { id: V(1108), product: { id: P(111) } }, discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: "500.00" } } },
      { id: "gid://shopify/LineItem/2", title: "Club Tee", variantTitle: "M", quantity: 1, currentQuantity: 1, variant: { id: V(222001), product: { id: P(222) } }, discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: "250.00" } } },
    ] },
  };
}

function harness(f, { orders = [shopifyOrder()] } = {}) {
  const mails = [];
  const graphql = async (q) => {
    if (q.includes("orders(")) return { orders: { nodes: orders, pageInfo: { hasNextPage: false } } };
    throw new Error(`unexpected ${q.slice(0, 40)}`);
  };
  const deps = {
    db: f.db, graphql, nowMs: async () => NOW, send: async (m) => { mails.push(m); }, increment,
    saDate: () => "2026-10-24", log: (m) => { if (process.env.DBG) console.log(m); }, courier: { getRates: async () => { throw new Error("no rates"); } }, courierLog: () => {},
  };
  return { mails, tick: (over = {}) => runOrdersPoll({ ...deps, ...over }) };
}

const order = (f) => f.read("online_orders/9001");
const line = (f, i) => order(f).lines[i];
const request = (f, rid = "r1") => f.read(`online_orders/9001/swapRequests/${rid}`);
async function ask(f, i, pid, size, extra = {}) {
  const l = line(f, i);
  await f.db.ref(`online_orders/9001/swapRequests/${extra.rid || "r1"}`).set({ lineIndex: i, pid, size, expectPid: l.pid, expectSizeKey: l.sizeKey, by: YASMIN, at: NOW, state: "pending", ...(extra.priceDecision ? { priceDecision: extra.priceDecision } : {}) });
}

async function ingested() {
  const f = fakeDb(world());
  const h = harness(f);
  await h.tick();
  // Line 0: the pair at Hub 1 on hub order C(0); line 1: the tee on PE's strip.
  expect(line(f, 0).source).toMatchObject({ locationId: "hub1", status: "pick", orderKeys: [C(0)] });
  expect(line(f, 1).source).toMatchObject({ locationId: "marathon-pe", status: "display", entryKey: "displayChecks_active/marathon-pe/online__9001__1" });
  return { f, h };
}

describe("swap before the pick (clothing)", () => {
  it("closes the old strip entry, raises the new one where the stock is, moves the hold, recalculates the parcel", async () => {
    const { f, h } = await ingested();
    const sigBefore = order(f).shipping?.estimate?.sig ?? null;
    await ask(f, 1, "POLO", "M");
    await h.tick();
    expect(request(f)).toMatchObject({ state: "applied", creditCents: 5000 });
    const l = line(f, 1);
    expect(l).toMatchObject({ pid: "POLO", size: "M", sizeKey: "M", title: "Club Polo", unitPriceCents: 20000, originalUnitPriceCents: 25000, routeGen: 1, barcode: "7001" });
    expect(l.source).toMatchObject({ locationId: "trophy", status: "display", entryKey: "displayChecks_active/trophy/online__9001__1_r1" });
    expect(l.swappedFrom).toMatchObject({ pid: "TEE", size: "M", title: "Club Tee", locationId: "marathon-pe", status: "display", by: YASMIN, via: "pos", at: NOW });
    // The old entry is a cancelled tombstone (never deleted); the new one is open at Trophy.
    expect(f.read("displayChecks_active/marathon-pe/online__9001__1")).toMatchObject({ status: "completed", result: "cancelled" });
    expect(f.read("displayChecks_active/trophy/online__9001__1_r1")).toMatchObject({ kind: "online_pick", productId: "POLO", status: "open" });
    // Holds: the tee's row is gone, the polo is held at Trophy; the pair untouched.
    expect(f.read("online_reservations/TEE/M/9001")).toBeNull();
    expect(f.read("online_reservations/POLO/M/9001")).toMatchObject({ qty: 1, locs: { trophy: 1 } });
    expect(f.read("online_reservations/SNK/8/9001")).toMatchObject({ qty: 1, locs: { hub1: 1 } });
    // No return: nothing was handed over.
    expect(order(f).returns).toBeUndefined();
    // Nothing deducted anywhere.
    expect(f.read("stock/marathon-pe/TEE/M/qty")).toBe(1);
    expect(f.read("stock/trophy/POLO/M/qty")).toBe(2);
    // The parcel estimate follows the lines.
    const sigAfter = order(f).shipping?.estimate?.sig ?? null;
    if (sigBefore) expect(sigAfter).not.toBe(sigBefore);
    if (sigAfter) expect(sigAfter).toContain("POLO|M|1");
  });

  it("cheaper: R50 owed to the customer — the agent's money slot (manual, no Shopify call) and Junid emailed", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    expect(line(f, 1).resolution.money).toMatchObject({ kind: "credit", amountCents: 5000, state: "manual", via: "junid_email" });
    expect(line(f, 1).resolution.outcome).toMatchObject({ kind: "swap", pid: "POLO", creditCents: 5000, by: "Yasmin", via: "pos" });
    const m = h.mails.find((x) => /store credit R50/.test(x.subject));
    expect(m.subject).toMatch(/PLEASE DO THIS BY HAND/);
    expect(m.text).toMatch(/Swapped at the POS by Yasmin/);
  });

  it("a request is applied once — a second tick does nothing more", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    const n = f.writes.length, mails = h.mails.length;
    await h.tick();
    expect(line(f, 1).routeGen).toBe(1);
    expect(h.mails.length).toBe(mails);
    expect(f.writes.slice(n).filter(([, p]) => p.includes("/lines/1/") && !p.includes("estimate"))).toEqual([]);
  });

  it("a crash after the swap landed (request still 'applying'): the next tick finishes THAT request — applied, owed once, never refused", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    // The first run: claimed, swapped, then died before saying so.
    await f.db.ref("online_orders/9001/swapRequests/r1").update({ state: "applying", claimedAt: NOW - 10 * 60e3 });
    const first = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "POLO", size: "M", by: YASMIN, via: "pos", requestId: "r1", expect: { pid: "TEE", sizeKey: "M" }, now: NOW, increment });
    expect(first.ok).toBe(true);
    await h.tick();
    expect(request(f)).toMatchObject({ state: "applied", creditCents: 5000 });
    expect(line(f, 1).routeGen).toBe(1); // swapped once, not twice
    expect(line(f, 1).resolution.money).toMatchObject({ kind: "credit", amountCents: 5000, state: "manual" });
    expect(h.mails.filter((m) => /store credit R50/.test(m.subject))).toHaveLength(1);
  });

  it("a stale request (the line changed since Yasmin looked) is refused, nothing written", async () => {
    const { f, h } = await ingested();
    await f.db.ref("online_orders/9001/swapRequests/r1").set({ lineIndex: 1, pid: "POLO", size: "M", expectPid: "SOMETHING-ELSE", expectSizeKey: "M", by: YASMIN, at: NOW, state: "pending" });
    await h.tick();
    expect(request(f)).toMatchObject({ state: "refused" });
    expect(request(f).why).toMatch(/changed since/);
    expect(line(f, 1).pid).toBe("TEE");
  });
});

describe("dearer", () => {
  it("is refused without the second tap, nothing changes", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "JKT", "M");
    await h.tick();
    expect(request(f)).toMatchObject({ state: "refused" });
    expect(request(f).why).toMatch(/R650 more/);
    expect(line(f, 1).pid).toBe("TEE");
  });
  it("customer pays: applied, recorded, Junid told to collect; we absorb: applied, recorded, no email", async () => {
    for (const decision of ["customer_pays", "we_absorb"]) {
      const { f, h } = await ingested();
      // The jacket is on PE's floor, where the tee was — same shop, new entry key.
      await ask(f, 1, "JKT", "M", { priceDecision: decision });
      await h.tick();
      expect(request(f)).toMatchObject({ state: "applied", extraCents: 65000 });
      expect(line(f, 1).resolution.outcome).toMatchObject({ extraCents: 65000, priceDecision: decision });
      expect(line(f, 1).resolution.money).toBeUndefined(); // nothing charged, nothing credited
      expect(line(f, 1).source).toMatchObject({ locationId: "marathon-pe", status: "display", entryKey: "displayChecks_active/marathon-pe/online__9001__1_r1" });
      const collect = h.mails.filter((m) => /collect it/.test(m.subject));
      expect(collect).toHaveLength(decision === "customer_pays" ? 1 : 0);
    }
  });
});

describe("footwear", () => {
  it("cancels the old three-letter hub order and issues a NEW code for the new pair", async () => {
    const { f, h } = await ingested();
    const old = C(0);
    expect(f.read(`orders/${old}`)).toMatchObject({ status: "incoming", productId: "SNK" });
    await ask(f, 0, "KAP", "8");
    await h.tick();
    expect(f.read(`orders/${old}`)).toBeNull(); // gone from Hub 1's queue (it was not sent)
    const fresh = C(0, 1);
    expect(fresh).not.toBe(old);
    expect(line(f, 0).source).toMatchObject({ locationId: "hub1", status: "pick", orderKeys: [fresh] });
    expect(f.read(`orders/${fresh}`)).toMatchObject({ status: "incoming", productId: "KAP", channel: "online", onlineOrderId: "9001", onlineLineIndex: 0 });
    expect(line(f, 0).swappedFrom).toMatchObject({ pid: "SNK", hubOrders: [old] });
    expect(f.read("online_reservations/SNK/8/9001")).toBeNull();
    expect(f.read("online_reservations/KAP/8/9001")).toMatchObject({ qty: 1, locs: { hub1: 1 } });
    expect(f.read("online_order_refs")[fresh]).toBeTruthy();
  });
});

describe("swap after the handover — RETURN TO SHELF", () => {
  it("a pair the hub already sent: the old hub order is stamped, the order lists the return, nothing deducted", async () => {
    const { f, h } = await ingested();
    const old = C(0);
    await f.db.ref(`orders/${old}/status`).set("ready");
    await h.tick(); // the poller copies "sent" → handed
    expect(line(f, 0).source.status).toBe("handed");
    // Yasmin had already confirmed the pair (its code) and the basket tick.
    await f.db.ref("online_orders/9001/codesIn").set({ [old]: true });
    await f.db.ref("online_orders/9001/basket").set({ 0: true });
    await ask(f, 0, "KAP", "8");
    await h.tick();
    expect(f.read(`orders/${old}`)).toMatchObject({ status: "ready", returnToShelf: { by: "Yasmin", swappedTo: "Kapri White 8" } });
    expect(Object.values(order(f).returns)).toEqual([expect.objectContaining({ lineIndex: 0, pid: "SNK", locationId: "hub1", hubOrders: [old], state: "open", by: "Yasmin" })]);
    expect(f.read("stock/hub1/SNK/8/qty")).toBe(1);
    expect(line(f, 0).source).toMatchObject({ status: "pick", orderKeys: [C(0, 1)] });
    // The replacement is NOT in the basket: the old pair's confirmations went with it.
    expect(order(f).basket?.[0]).toBeUndefined();
    expect(order(f).codesIn?.[old]).toBeUndefined();
  });

  it("a Trophy item already handed over: a Put back row on Trophy's strip", async () => {
    const f = fakeDb(world({ stock: { hub1: { SNK: { 8: { qty: 1 } } }, "marathon-pe": {}, trophy: { TEE: { M: { qty: 1 } }, POLO: { M: { qty: 2 } } } } }));
    const h = harness(f);
    await h.tick();
    expect(line(f, 1).source).toMatchObject({ locationId: "trophy", status: "display" });
    // Trophy answered "Handed over" (the callable's tombstone + line flip).
    await f.db.ref("displayChecks_active/trophy/online__9001__1").update({ status: "completed", result: "handed", completedAt: NOW });
    await f.db.ref("online_orders/9001/lines/1/source/status").set("handed");
    await ask(f, 1, "POLO", "M");
    await h.tick();
    const ret = order(f).returns["1_1"];
    expect(ret).toMatchObject({ pid: "TEE", locationId: "trophy", state: "open", entryKey: "displayChecks_active/trophy/online__9001__1_r1__return" });
    expect(f.read(ret.entryKey)).toMatchObject({ kind: "online_return", status: "open", productId: "TEE", returnId: "1_1", orderId: "9001", lineIndex: 1 });
    // The handed tombstone is left as it was (the hand-over happened).
    expect(f.read("displayChecks_active/trophy/online__9001__1")).toMatchObject({ result: "handed" });
    expect(f.read("stock/trophy/TEE/M/qty")).toBe(1);
  });
});

describe("one swap, two callers: the customer agent and the POS leave the same line record", () => {
  it("same fields, same swappedFrom shape, same outcome shape (only who/how differ)", async () => {
    const base = { lineId: "l1", shopifyLineItemId: "gid://shopify/LineItem/2", pid: "TEE", size: "M", sizeKey: "M", qty: 1, title: "Club Tee", unitPriceCents: 25000, isFootwear: false, photoUrl: "https://x/tee.jpg" };
    // The agent: an unavailable line, the customer picks the polo.
    const fa = fakeDb({
      ...world(),
      online_orders: { 9001: { orderNumber: 1801, shopifyGid: "gid://shopify/Order/9001", status: "picking", customer: { name: "Thandi M", email: "t@example.com" }, totals: { currency: "ZAR" },
        lines: [{ ...base, source: { status: "unavailable" }, escalation: { phase: "unavailable" }, resolution: { conversation: { state: "offering", email: "t@example.com", tag: "[#1801 item l1]", startedAt: NOW - 1000, outbound: 1, sends: { a: { kind: "offer", sentAt: NOW - 1000 } }, offers: { 0: { pid: "POLO", size: "M", sizeKey: "M", title: "Club Polo", priceCents: 20000, locationId: "trophy", status: "display", photoUrl: "https://x/polo.jpg", category: "Clothing" } } } } }] } },
      online_escalations: { "9001_0": { orderId: "9001", lineIndex: 0, phase: "unavailable", agent: { state: "offering" } } },
    });
    await runCustomerAgent({
      db: fa.db, nowMs: async () => NOW, increment, log: () => {}, mailer: async () => {}, notifyJunid: async () => {}, whatsapp: null,
      model: { words: async () => ({ opening: "Sorry.", closing: "Thanks." }), classify: async () => ({ intent: "pick", n: 1 }) },
      inbox: { replies: async () => [{ id: "<m1@x>", key: "m1", text: "1", date: NOW }] },
      findAlternatives: async () => [], listingTitle: async () => "Cotton tee", scopes: async () => new Set(), graphql: async () => { throw new Error("no"); },
    });
    const agentLine = fa.read("online_orders/9001/lines/0");
    expect(agentLine.pid).toBe("POLO");
    // The POS: the same line on the strip, swapped through THE swap.
    const fm = fakeDb({ ...world(), online_orders: { 9001: { orderNumber: 1801, status: "picking", lines: [{ ...base, source: { locationId: "marathon-pe", status: "display" } }] } } });
    const out = await swapOnlineOrderLine({ db: fm.db, orderKey: "9001", lineIndex: 0, newPid: "POLO", size: "M", by: YASMIN, via: "pos", now: NOW, increment });
    expect(out.ok).toBe(true);
    const posLine = fm.read("online_orders/9001/lines/0");
    const shape = (l) => ({ keys: Object.keys(l).filter((k) => !["barcode", "isFootwear", "category", "resolution"].includes(k)).sort(), from: Object.keys(l.swappedFrom).filter((k) => !["hubOrders", "locationId", "entryKey", "escalation"].includes(k)).sort(), outcome: Object.keys(l.resolution.outcome).filter((k) => !["extraCents", "priceDecision"].includes(k)).sort() });
    // (An unavailable line has no place, so the agent's swappedFrom carries no
    // locationId — RTDB drops a null; the POS line's says where it was.)
    expect(shape(posLine)).toEqual(shape(agentLine));
    expect(posLine.swappedFrom.locationId).toBe("marathon-pe");
    const same = (l) => ({ pid: l.pid, size: l.size, sizeKey: l.sizeKey, title: l.title, unitPriceCents: l.unitPriceCents, originalUnitPriceCents: l.originalUnitPriceCents, routeGen: l.routeGen, source: { locationId: l.source.locationId, status: l.source.status }, from: { pid: l.swappedFrom.pid, title: l.swappedFrom.title, unitPriceCents: l.swappedFrom.unitPriceCents }, credit: l.resolution.outcome.creditCents });
    expect(same(posLine)).toEqual(same(agentLine));
    expect(agentLine.swappedFrom).toMatchObject({ via: "agent", by: "customer agent" });
    expect(posLine.swappedFrom).toMatchObject({ via: "pos", by: YASMIN });
  });

  it("swappedLine is the builder both use: escalation goes, routeGen moves on, what was paid stays", () => {
    const cur = { pid: "A", size: "M", sizeKey: "M", unitPriceCents: 100, routeGen: 2, escalation: { phase: "x" }, source: { locationId: "hub2", status: "pick", orderKeys: ["ABC"] } };
    const from = swapFromRecord(cur, { at: 1, by: "x", via: "pos" });
    const out = swappedLine(cur, { pid: "B", size: "L", title: "B", priceCents: 80, locationId: "trophy", status: "display" }, { swappedFrom: from, outcome: { kind: "swap" } });
    expect(out).toMatchObject({ pid: "B", sizeKey: "L", unitPriceCents: 80, originalUnitPriceCents: 100, routeGen: 3, source: { locationId: "trophy", status: "display" } });
    expect(out.escalation).toBeUndefined();
    expect(out.source.orderKeys).toBeUndefined();
  });
});

describe("the reconciler after a swap (the Shopify order is never edited)", () => {
  // planProduct is THE comparison every push uses. App truth: TEE M = 1 at PE
  // (never deducted — the tee stayed on the shelf); Shopify's unfulfilled order
  // still commits the tee's line item until the pack's fulfilment.
  // → the on_hand the push would SET for size M.
  const plan = (pid, totals, reserved, committed) => planProduct({
    map: { variants: { M: { shopifyInventoryItemId: `inv-${pid}` } } }, variants: [],
    baseline: new Map([[`inv-${pid}`, 0]]), totals, reserved, committed: new Map([[`inv-${pid}`, committed]]),
  }).known.find((x) => x.sizeKey === "M").quantity;

  it("the original tee is pushed back to its full app count once the order is fulfilled; the polo carries its hold until the pack", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    const holds = holdRowsFor(order(f));
    // Before the pack: the tee has NO hold (the swap released it). Shopify still
    // commits 1 for the unfulfilled tee line → on_hand 1, available 0 until fulfilled.
    expect(holds["TEE/M"]).toBeUndefined();
    expect(plan("TEE", { M: 1 }, { M: holds["TEE/M"]?.qty ?? 0 }, 1)).toBe(1);
    // The polo: held (Shopify has no order on it) → pushed as 2 − 1 = 1.
    expect(plan("POLO", { M: 2 }, { M: holds["POLO/M"].qty }, 0)).toBe(1);
    // After the pack (polo deducted at Trophy, holds gone) and the fulfilment
    // (Shopify took the tee off on_hand): the tee is pushed back to 1 — NOT left
    // sold out — and the polo to its new app count.
    expect(plan("TEE", { M: 1 }, { M: 0 }, 0)).toBe(1);
    expect(plan("POLO", { M: 1 }, { M: 0 }, 0)).toBe(1);
  });

  it("the fulfilment marks BOTH products dirty, so the push happens on that same tick", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    // The pack (the POS's atomic write), simplified: the order is packed, fulfil pending.
    await f.db.ref("online_orders/9001").update({ status: "packed", fulfilState: "pending", pack: { saleId: "s1", at: NOW } });
    const before = { TEE: f.read("shopify_inventory_dirty/TEE") || 0, POLO: f.read("shopify_inventory_dirty/POLO") || 0 };
    const fulfilGraphql = async (q, v) => {
      if (q.includes("orders(")) return { orders: { nodes: [], pageInfo: { hasNextPage: false } } };
      if (q.includes("fulfillmentOrders(")) return { order: { id: v.id, cancelledAt: null, fulfillmentOrders: { nodes: [{ id: "gid://shopify/FulfillmentOrder/1", status: "OPEN", lineItems: { nodes: [{ id: "fol1", remainingQuantity: 1, lineItem: { id: "gid://shopify/LineItem/1" } }, { id: "fol2", remainingQuantity: 1, lineItem: { id: "gid://shopify/LineItem/2" } }] } }] } } };
      if (q.includes("fulfillmentCreate")) return { fulfillmentCreate: { fulfillment: { id: "gid://shopify/Fulfillment/1", status: "SUCCESS" }, userErrors: [] } };
      throw new Error(`unexpected ${q.slice(0, 40)}`);
    };
    await h.tick({ graphql: fulfilGraphql, courier: { getRates: async () => { throw new Error("x"); }, createShipment: async () => { throw new Error("x"); } } });
    expect(order(f).fulfilState).toBe("done");
    expect(f.read("shopify_inventory_dirty/TEE")).toBeGreaterThan(before.TEE);
    expect(f.read("shopify_inventory_dirty/POLO")).toBeGreaterThan(before.POLO);
  });
});

describe("review fixes (Sonnet architect, PR #788)", () => {
  it("a pack claimed since the read: the swap is refused in the SAME transaction, nothing written", async () => {
    const { f, h } = await ingested();
    await f.db.ref("online_orders/9001/packClaim").set({ saleId: "S1", by: "u1", at: NOW });
    await ask(f, 1, "POLO", "M");
    await h.tick();
    expect(request(f)).toMatchObject({ state: "refused" });
    expect(request(f).why).toMatch(/being packed/);
    expect(line(f, 1).pid).toBe("TEE");
    expect(f.read("displayChecks_active/marathon-pe/online__9001__1").status).toBe("open");
  });

  it("the clean-up failed after the line landed: never 'refused'; a later tick finishes it (old hub order gone, new code raised)", async () => {
    const { f, h } = await ingested();
    const old = C(0);
    await ask(f, 0, "KAP", "8");
    // A database that refuses every hub-order write: the line commits, the clean-up throws.
    const broken = { ...f.db, ref: (p) => (String(p).startsWith("orders/") ? { ...f.db.ref(p), transaction: async () => { throw new Error("network"); } } : f.db.ref(p)) };
    await expect(swapOnlineOrderLine({ db: broken, orderKey: "9001", lineIndex: 0, newPid: "KAP", size: "8", by: YASMIN, via: "pos", requestId: "r1", expect: { pid: "SNK", sizeKey: "8" }, now: NOW, increment })).rejects.toThrow("network");
    expect(line(f, 0).pid).toBe("KAP");
    expect(f.read(`orders/${old}`)).toMatchObject({ status: "incoming" }); // left behind by the crash
    await f.db.ref("online_orders/9001/swapRequests/r1").update({ state: "applying", claimedAt: NOW - 10 * 60e3 });
    await h.tick();
    expect(request(f)).toMatchObject({ state: "applied" });
    expect(f.read(`orders/${old}`)).toBeNull();
    expect(line(f, 0).source.orderKeys).toEqual([C(0, 1)]);
  });

  it("15 Nov 2026: a pending (by-hand) credit NEVER blocks the next swap: it is voided, the money recomputed, Junid emailed once", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    const first = line(f, 1).ledger;
    expect(first).toMatchObject({ swaps: 1, creditCents: 5000 });
    expect(line(f, 1).resolution.money).toMatchObject({ state: "manual", amountCents: 5000 });
    h.mails.length = 0;
    await ask(f, 1, "JKT", "M", { rid: "r2", priceDecision: "we_absorb" });
    await h.tick();
    expect(request(f, "r2")).toMatchObject({ state: "applied" });
    const l = line(f, 1);
    expect(l.pid).toBe("JKT");
    expect(l.ledger).toMatchObject({ swaps: 2, paidCents: first.paidCents, settledCents: 0, creditCents: 0 });
    // the R50 task is voided (never issued), kept in the history; no money task is left on the line
    expect(l.resolution.money).toBeUndefined();
    expect(l.resolution.supersededMoney).toMatchObject({ state: "manual", amountCents: 5000, doNotIssue: true });
    expect(Object.values(l.resolution.moneyVoided)).toEqual([expect.objectContaining({ state: "manual", amountCents: 5000, doNotIssue: true, mailedAt: NOW })]);
    const cancel = h.mails.filter((m) => /CANCEL the R50/.test(m.subject));
    expect(cancel).toHaveLength(1);
    expect(cancel[0].text).toMatch(/money #1801 went/);
    // a later tick never mails it again
    await h.tick();
    expect(h.mails.filter((m) => /CANCEL the R50/.test(m.subject))).toHaveLength(1);
  });

  it("15 Nov 2026: A → B → A with B's credit pending by hand: the swap back goes through, credit 0, the task voided (the #2108 case)", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    expect(line(f, 1).resolution.money).toMatchObject({ state: "manual", amountCents: 5000 });
    await ask(f, 1, "TEE", "M", { rid: "r2" });
    await h.tick();
    expect(request(f, "r2")).toMatchObject({ state: "applied", creditCents: 0, extraCents: 0 });
    const l = line(f, 1);
    expect(l).toMatchObject({ pid: "TEE", unitPriceCents: 25000, originalUnitPriceCents: 25000 });
    expect(l.ledger).toMatchObject({ swaps: 2, creditCents: 0, extraCents: 0, nowCents: 25000, paidCents: 25000 });
    expect(l.resolution.money).toBeUndefined();
    expect(l.resolution.owedToUs).toBeUndefined();
    // and again: B once more, then A — any number of times
    await ask(f, 1, "POLO", "M", { rid: "r3" });
    await h.tick();
    expect(request(f, "r3")).toMatchObject({ state: "applied", creditCents: 5000 });
    await ask(f, 1, "TEE", "M", { rid: "r4" });
    await h.tick();
    expect(request(f, "r4")).toMatchObject({ state: "applied", creditCents: 0 });
    expect(Object.keys(line(f, 1).resolution.moneyVoided)).toHaveLength(2);
  });

  it("15 Nov 2026: a credit Junid already DID that is now too big: swap applied, never 'costs more', owed back to us, emailed once", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    // Junid did the R50 by hand and said so: the slot is done (given back)
    await f.db.ref("online_orders/9001/lines/1/resolution/money/state").set("done");
    h.mails.length = 0;
    await ask(f, 1, "TEE", "M", { rid: "r2" });
    await h.tick();
    expect(request(f, "r2")).toMatchObject({ state: "applied", creditCents: 0, extraCents: 0 });
    const l = line(f, 1);
    expect(l.pid).toBe("TEE");
    expect(l.ledger).toMatchObject({ settledCents: 5000, creditCents: 0, extraCents: 0, owedToUsCents: 5000 });
    expect(l.resolution.owedToUs).toMatchObject({ amountCents: 5000 });
    expect(l.resolution.owedToUsMailedCents).toBe(5000);
    const owed = h.mails.filter((m) => /R50 owed back to us/.test(m.subject));
    expect(owed).toHaveLength(1);
    // nothing about it in the request the POS shows
    expect(JSON.stringify(request(f, "r2"))).not.toMatch(/Junid|Shopify/);
    await h.tick();
    expect(h.mails.filter((m) => /owed back to us/.test(m.subject))).toHaveLength(1);
  });

  it("Junid's quiet rule (26 Nov 2026): a credit left to do by hand reaches Junid (sendRefundFailed); owed back to us is held (send)", async () => {
    const { f, h } = await ingested();
    const kept = [];
    const sendRefundFailed = async (m) => { kept.push(m); };
    h.mails.length = 0;
    await ask(f, 1, "POLO", "M");
    await h.tick({ sendRefundFailed });
    expect(kept.filter((m) => /PLEASE DO THIS BY HAND/.test(m.subject))).toHaveLength(1);
    expect(h.mails.filter((m) => /PLEASE DO THIS BY HAND/.test(m.subject))).toHaveLength(0);
    await f.db.ref("online_orders/9001/lines/1/resolution/money/state").set("done");
    await ask(f, 1, "TEE", "M", { rid: "r2" });
    await h.tick({ sendRefundFailed });
    expect(h.mails.filter((m) => /owed back to us/.test(m.subject))).toHaveLength(1);
    expect(kept.filter((m) => /owed back to us/.test(m.subject))).toHaveLength(0);
  });

  it("review of #909: owed back to us, cleared by a swap, then owed again is emailed again", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await h.tick();
    await f.db.ref("online_orders/9001/lines/1/resolution/money/state").set("done");
    await ask(f, 1, "TEE", "M", { rid: "r2" });
    await h.tick();
    await ask(f, 1, "POLO", "M", { rid: "r3" });
    await h.tick();
    expect(line(f, 1).resolution.owedToUs).toBeUndefined();
    expect(line(f, 1).resolution.owedToUsMailedCents).toBeUndefined();
    await ask(f, 1, "TEE", "M", { rid: "r4" });
    await h.tick();
    expect(h.mails.filter((m) => /R50 owed back to us/.test(m.subject))).toHaveLength(2);
  });

  it("review of #909: a voided request that never reached Junid (pending) is not emailed", async () => {
    const { f, h } = await ingested();
    await f.db.ref("online_orders/9001/lines/1/resolution/money").set({ kind: "credit", amountCents: 1000, state: "pending", at: NOW - 60e3 });
    await ask(f, 1, "POLO", "M");
    await h.tick();
    expect(request(f)).toMatchObject({ state: "applied" });
    expect(h.mails.filter((m) => /CANCEL/.test(m.subject))).toHaveLength(0);
  });

  it("15 Nov 2026: a payment in flight this minute only delays a POS swap (back to pending), never a refusal", async () => {
    const { f, h } = await ingested();
    await f.db.ref("online_orders/9001/lines/1/resolution/money").set({ kind: "credit", amountCents: 1000, state: "claimed", at: NOW - 60e3 });
    await ask(f, 1, "POLO", "M");
    await h.tick();
    expect(request(f)).toMatchObject({ state: "pending" });
    expect(request(f).why).toBeUndefined();
    expect(line(f, 1).pid).toBe("TEE");
  });

  it("two same-price swaps: the line still names the product Shopify lists (originalPid), pushed after the fulfilment", async () => {
    const { f, h } = await ingested();
    await ask(f, 0, "KAP", "8");
    await h.tick();
    await ask(f, 0, "BLK", "8", { rid: "r2" });
    await h.tick();
    expect(line(f, 0)).toMatchObject({ pid: "BLK", originalPid: "SNK", swappedFrom: { pid: "KAP" } });
  });

  it("review of #847 (spec): a dearer swap on a confirmed payment records that difference as paid on the line (paidInCents)", async () => {
    const { f } = await ingested();
    const out = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 5000, paidInRef: "PF9", by: YASMIN, via: "cli", now: NOW, increment });
    expect(out.ok).toBe(true);
    expect(Object.values(line(f, 1).resolution.moneyIn || {})).toEqual([expect.objectContaining({ state: "done", via: "payment", amountCents: 5000, ref: "PF9" })]);
    // the saved ledger counts it (CodeRabbit on #848)
    expect(line(f, 1).ledger.paidCents).toBe(lineLedger({ ...line(f, 1), resolution: {} }, { priceCents: 0 }).paidCents + 5000);
    // a later swap DOWN through the same flow credits the collected difference back, and moneyIn is kept (CodeRabbit on #848)
    const down = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "TEE", size: "M", by: YASMIN, via: "cli", now: NOW + 1000, increment });
    expect(down.ok).toBe(true);
    expect(Object.values(line(f, 1).resolution.moneyIn || {})).toHaveLength(1);
    expect(down.creditCents).toBe(lineLedger(line(f, 1), { priceCents: line(f, 1).unitPriceCents }).paidCents - line(f, 1).unitPriceCents * (Number(line(f, 1).qty) || 1));
    expect(down.creditCents).toBeGreaterThanOrEqual(5000);
  });

  it("Sonnet review of #848, 1-2: a payment above the difference, with no difference, or a reused ref is refused, nothing written", async () => {
    const { f } = await ingested();
    const big = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 9999999, paidInRef: "PFX", by: YASMIN, via: "cli", now: NOW, increment });
    expect(big.ok).toBe(false);
    expect(big.summary || big.why || "").toMatch(/more than the/);
    expect(line(f, 1).pid).not.toBe("JKT");
    const ok = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 5000, paidInRef: "PF9", by: YASMIN, via: "cli", now: NOW, increment });
    expect(ok.ok).toBe(true);
    const back = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "TEE", size: "M", paidInCents: 5000, paidInRef: "PF10", by: YASMIN, via: "cli", now: NOW + 1, increment });
    expect(back.ok).toBe(false); // a cheaper swap has no difference to pay
    const down = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "TEE", size: "M", by: YASMIN, via: "cli", now: NOW + 2, increment });
    expect(down.ok).toBe(true);
    // the same PF9 again for a second dearer swap: refused, counted once
    const again = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 5000, paidInRef: "PF9", by: YASMIN, via: "cli", now: NOW + 3, increment });
    expect(again.ok).toBe(false);
    expect(again.summary || again.why || "").toMatch(/already counted/);
    expect(Object.values(line(f, 1).resolution?.moneyIn || {})).toHaveLength(1);
  });

  it("CodeRabbit on dm #130: a given-back entry with no kind counts as a refund for the original-payment cap (fails closed)", () => {
    const l = { qty: 1, originalUnitPriceCents: 50000, unitPriceCents: 80000, resolution: { moneyIn: { a: { state: "done", amountCents: 30000 } }, moneySettled: { x: { state: "done", amountCents: 20000 } } } };
    expect(lineLedger(l, { priceCents: 0 }).refundToOriginalCents).toBe(30000);
  });

  it("refund cap (coordinator's case): a R500 line with R100 store credit already given refunds at most R400, never R500", () => {
    const l = { qty: 1, unitPriceCents: 50000, originalUnitPriceCents: 50000, resolution: { moneySettled: { c: { kind: "credit", state: "done", amountCents: 10000 } } } };
    const lg = lineLedger(l, { priceCents: 0 });
    expect(lg.refundableCents).toBe(40000);
    expect(lg.refundToOriginalCents).toBe(40000);
    expect(moneyAllowed(null, { kind: "refund", amountCents: 50000, line: l }).ok).toBe(false);
    expect(moneyAllowed(null, { kind: "refund", amountCents: 40000, line: l }).ok).toBe(true);
  });

  it("Sonnet review of #848, 1: a refund never includes the difference paid on its own PayFast payment", () => {
    const l = { qty: 1, unitPriceCents: 80000, originalUnitPriceCents: 50000, resolution: { moneyIn: { a: { state: "done", amountCents: 30000 } } } };
    const lg = lineLedger(l, { priceCents: 0 });
    expect(lg.refundableCents).toBe(80000);
    expect(lg.refundToOriginalCents).toBe(50000);
    expect(moneyAllowed(null, { kind: "refund", amountCents: 80000, line: l }).ok).toBe(false);
    expect(moneyAllowed(null, { kind: "refund", amountCents: 50000, line: l }).ok).toBe(true);
    expect(moneyAllowed(null, { kind: "credit", amountCents: 80000, line: l }).ok).toBe(true);
    // a credit given back does not lower the refund cap; an earlier refund does (CodeRabbit on #851)
    const credited = { ...l, resolution: { ...l.resolution, moneySettled: { c: { kind: "credit", state: "done", amountCents: 10000 } } } };
    expect(lineLedger(credited, { priceCents: 0 }).refundToOriginalCents).toBe(50000);
    const refunded = { ...l, resolution: { ...l.resolution, moneySettled: { r: { kind: "refund", state: "done", amountCents: 10000 } } } };
    expect(lineLedger(refunded, { priceCents: 0 }).refundToOriginalCents).toBe(40000);
  });

  it("Sonnet review of #851: a paid-in amount needs its ref, and a ref counts once whatever its case or spaces", async () => {
    const { f } = await ingested();
    await expect(swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 5000, by: YASMIN, via: "cli", now: NOW, increment })).rejects.toThrow(/payment reference/);
    await expect(swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 5000, paidInRef: "  ", by: YASMIN, via: "cli", now: NOW, increment })).rejects.toThrow(/payment reference/);
    expect(line(f, 1).pid).not.toBe("JKT");
    const ok = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 5000, paidInRef: "PF-123", by: YASMIN, via: "cli", now: NOW, increment });
    expect(ok.ok).toBe(true);
    const down = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "TEE", size: "M", by: YASMIN, via: "cli", now: NOW + 1, increment });
    expect(down.ok).toBe(true);
    const again = await swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: 5000, paidInRef: " pf-123 ", by: YASMIN, via: "cli", now: NOW + 2, increment });
    expect(again.ok).toBe(false);
    expect(again.summary || again.why || "").toMatch(/already counted/);
    expect(Object.values(line(f, 1).resolution?.moneyIn || {})).toHaveLength(1);
  });

  it("CodeRabbit on #848: a bad paidInCents is refused, nothing swapped", async () => {
    const { f } = await ingested();
    for (const bad of [-5, 12.5, Number.NaN]) {
      await expect(swapOnlineOrderLine({ db: f.db, orderKey: "9001", lineIndex: 1, newPid: "JKT", size: "M", allowHigher: true, paidInCents: bad, by: YASMIN, via: "cli", now: NOW, increment })).rejects.toThrow(/positive whole number/);
    }
    expect(line(f, 1).pid).not.toBe("JKT");
  });

  it("customer pays: Junid is asked to collect ONCE per request", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "JKT", "M", { priceDecision: "customer_pays" });
    await h.tick();
    expect(f.read("online_orders/9001/swapRequests/r1/collectMailedAt")).toBe(NOW);
    // the difference the customer pays counts as paid on the line's ledger (review of #847, spec)
    // owed, not paid, until a payment confirms it (CodeRabbit on #848): never counted on the ledger
    expect(Object.values(line(f, 1).resolution.moneyIn || {})).toEqual([expect.objectContaining({ state: "to_collect", via: "customer_pays" })]);
    expect(lineLedger(line(f, 1), { priceCents: 0 }).paidCents).toBe(lineLedger({ ...line(f, 1), resolution: {} }, { priceCents: 0 }).paidCents);
    expect(h.mails.filter((m) => /collect it/.test(m.subject))).toHaveLength(1);
  });

  it("a cancelled request (the packer took it back) is never applied", async () => {
    const { f, h } = await ingested();
    await ask(f, 1, "POLO", "M");
    await f.db.ref("online_orders/9001/swapRequests/r1/state").set("cancelled");
    await h.tick();
    expect(line(f, 1).pid).toBe("TEE");
    expect(request(f).state).toBe("cancelled");
  });
});

describe("COMMIT 6: the line ledger (pure)", () => {
  const L = (over = {}) => ({ qty: 1, unitPriceCents: 40000, originalUnitPriceCents: 45000, ...over });
  it("two consecutive swaps give one correct credit (#1866: R450 paid, R400 shorts → R50, then R450 shorts → R0)", () => {
    expect(lineLedger(L({ unitPriceCents: 45000 }), { priceCents: 40000 })).toMatchObject({ paidCents: 45000, creditCents: 5000, extraCents: 0 });
    expect(lineLedger(L(), { priceCents: 45000 })).toMatchObject({ creditCents: 0, extraCents: 0 });
    expect(lineLedger(L(), { priceCents: 35000 })).toMatchObject({ creditCents: 10000, extraCents: 0 });
  });
  it("money already given back for the line stays given: the next swap counts it; a manual request is UNCLEAR until marked done", () => {
    expect(lineLedger(L({ resolution: { money: { kind: "credit", amountCents: 5000, state: "manual" } } }), { priceCents: 35000 })).toMatchObject({ settledCents: 0, unclear: true, supersedes: null });
    expect(lineLedger(L({ resolution: { money: { state: "failed", ambiguous: true, amountCents: 5000 } } }), { priceCents: 35000 }).unclear).toBe(true);
    expect(lineLedger(L({ resolution: { moneySettled: { a: { state: "done", amountCents: 5000 } } } }), { priceCents: 35000 })).toMatchObject({ settledCents: 5000, creditCents: 5000 });
    const l = L({ resolution: { money: { kind: "credit", amountCents: 5000, state: "done" } } });
    expect(lineLedger(l, { priceCents: 35000 })).toMatchObject({ settledCents: 5000, creditCents: 5000 });
    expect(lineLedger(l, { priceCents: 45000 })).toMatchObject({ creditCents: 0, extraCents: 5000 });
    // failed with no ambiguous flag: unclear (it may have gone); a definite refusal (ambiguous: false) is superseded
    expect(lineLedger(L({ resolution: { money: { kind: "credit", amountCents: 5000, state: "failed" } } }), { priceCents: 35000 }).unclear).toBe(true);
    expect(lineLedger(L({ resolution: { money: { kind: "credit", amountCents: 5000, state: "failed", ambiguous: false } } }), { priceCents: 35000 })).toMatchObject({ unclear: false, settledCents: 0, creditCents: 10000, supersedes: { state: "failed", amountCents: 5000 } });
  });
  it("review of #846: an unknown money state fails closed; a done action counts what Shopify paid (paidCents)", () => {
    expect(lineLedger(L({ resolution: { money: { kind: "credit", amountCents: 5000, state: "weird" } } }), { priceCents: 35000 })).toMatchObject({ unclear: true });
    expect(lineLedger(L({ resolution: { moneySettled: { a: { state: "done", amountCents: 5000, paidCents: 4000 } } } }), { priceCents: 35000 })).toMatchObject({ settledCents: 4000, creditCents: 6000 });
  });
  it("review of #847 (spec): a collected difference counts as paid, so a later swap down credits it back", () => {
    // Paid R450; a dearer R500 swap with the R50 difference collected (moneyIn); then a swap down to R400: R100 back.
    const l = L({ unitPriceCents: 50000, originalUnitPriceCents: 45000, resolution: { moneyIn: { a: { state: "done", amountCents: 5000 } } } });
    expect(lineLedger(l, { priceCents: 40000 })).toMatchObject({ paidCents: 50000, creditCents: 10000 });
    expect(lineLedger(l, { priceCents: 50000 })).toMatchObject({ creditCents: 0, extraCents: 0 });
  });
  it("review of #909: a claim with no time on it is stale at once (never busy for ever)", () => {
    expect(lineLedger(L({ resolution: { money: { state: "claimed", amountCents: 5000 } } }), { priceCents: 40000 })).toMatchObject({ busy: false, unclear: true });
  });

  it("a claim: busy while fresh; past 15 minutes it is unclear (the payer died), never refused for ever", () => {
    const at = 1_000_000;
    const c = L({ resolution: { money: { kind: "credit", amountCents: 5000, state: "claimed", at } } });
    expect(lineLedger(c, { priceCents: 35000, now: at + 60e3 })).toMatchObject({ busy: true, unclear: false });
    expect(lineLedger(c, { priceCents: 35000, now: at + 16 * 60e3 })).toMatchObject({ busy: false, unclear: true });
    expect(lineLedger(c, { priceCents: 35000, now: at + 16 * 60e3 }).unclearWhy).toMatch(/never finished/);
  });
  it("judgeSwap (the customer agent) uses the same ledger: what is left of what was paid, never the full price", async () => {
    const { judgeSwap } = await import("../../online/agent/core.mjs");
    const given = L({ unitPriceCents: 30000, originalUnitPriceCents: 30000, resolution: { moneySettled: { a: { state: "done", amountCents: 10000 } } } });
    // paid R300, R100 credited after an R200 swap; now an R250 pick: R50 to collect, never R50 more credit
    expect(judgeSwap(given, { priceCents: 25000 })).toMatchObject({ ok: false, why: "costs_more", extraCents: 5000 });
    expect(judgeSwap(given, { priceCents: 15000 })).toEqual({ ok: true, creditCents: 5000 });
    // a by-hand credit not done yet never blocks a swap (15 Nov 2026): the swap voids it
    expect(judgeSwap(L({ resolution: { money: { state: "manual", amountCents: 5000 } } }), { priceCents: 1000 })).toMatchObject({ ok: true });
    // refunded in full to the customer's own payment: nothing is left to swap against
    expect(judgeSwap(L({ resolution: { moneySettled: { a: { state: "done", kind: "refund", amountCents: 45000 } } } }), { priceCents: 1000 })).toMatchObject({ ok: false, why: "refunded_full", note: expect.stringMatching(/refunded already/) });
    // a store credit given in full never makes the customer owe: the swap goes on, the credit too big is owed back to us
    expect(lineLedger(L({ resolution: { moneySettled: { a: { state: "done", kind: "credit", amountCents: 45000 } } } }), { priceCents: 45000 })).toMatchObject({ unpaidCents: 0, owedToUsCents: 45000 });
    expect(judgeSwap(L({ resolution: { moneySettled: { a: { state: "done", kind: "credit", amountCents: 45000 } } } }), { priceCents: 45000 })).toMatchObject({ ok: true, creditCents: 0 });
  });
  it("a dearer second swap needs its difference: refused without a price decision", () => {
    expect(lineLedger(L(), { priceCents: 50000 })).toMatchObject({ extraCents: 5000, creditCents: 0 });
    expect(lineLedger(L({ resolution: { money: { state: "claimed", amountCents: 5000, at: NOW } } }), { priceCents: 40000, now: NOW }).busy).toBe(true);
  });
});

describe("a swap settles the line's customer wait (5 Nov 2026, #1866)", () => {
  it("swappedLine drops the old item's awaitingCustomer mark", () => {
    const cur = { pid: "OLD", size: "M", qty: 1, unitPriceCents: 45000, awaitingCustomer: { since: 1, by: "jamie", what: "choose an alternative" }, source: { status: "unavailable" } };
    const l = swappedLine(cur, { pid: "NEW", size: "M", sizeKey: "M", title: "New", priceCents: 45000, locationId: "marathon-pe", status: "display" }, { swappedFrom: {}, outcome: { kind: "swap" }, resolution: { outcome: { kind: "swap" } } });
    expect(l.awaitingCustomer).toBeUndefined();
    expect(l.ledger).toMatchObject({ paidCents: 45000, creditCents: 0 });
  });
});

// ── 17 Dec 2026 (S90-PACKFIX): a swap is priced at the WEBSITE price of the new item ──────────────────────────
describe("swap priced at the website price (17 Dec 2026)", () => {
  const webLine = (paid) => ({ lineId: "l0", pid: "OLD", size: "XL", sizeKey: "XL", qty: 1, title: "Calvin Klein underwear", unitPriceCents: paid, source: { locationId: "marathon-pe", status: "display" } });
  async function run({ paid = 38000, retail = 350, uplift = 30, rule = null, noUplift = false, readFails = false }) {
    const f = fakeDb({
      products: { OLD: { name: "Calvin Klein", retailPrice: 350, sizes: ["XL"] }, NEW: { name: "Lacoste underwear", retailPrice: retail, stockPrice: 200, sizes: ["XL"] } },
      stock: { "marathon-pe": { NEW: { XL: { qty: 2 } } } },
      shopify_web_uplift: { ...(noUplift ? {} : { NEW: uplift }), ...(rule ? { _rule: rule } : {}) },
      online_orders: { 9100: { status: "picking", orderNumber: 9100, lines: [webLine(paid)] } },
    });
    const db = readFails ? { ref: (p) => (/shopify_web_uplift/.test(p) ? { get: async () => { throw new Error("offline"); } } : f.db.ref(p)) } : f.db;
    return swapOnlineOrderLine({ orderKey: "9100", lineIndex: 0, newPid: "NEW", size: "XL", dry: true, db, now: NOW });
  }
  it("the exact case: paid R380, store R350, website R380 → difference R0 (no credit, no extra)", async () => {
    const r = await run({});
    expect(r.ok).toBe(true);
    expect(r.plan.price.newCents).toBe(38000);
    expect(r.creditCents).toBe(0);
    expect(r.extraCents).toBe(0);
  });
  it("cheaper on the website: the real difference is the credit", async () => {
    const r = await run({ paid: 45000 });
    expect(r.plan.price.newCents).toBe(38000);
    expect(r.creditCents).toBe(7000);
  });
  it("dearer on the website: the real difference is owed (needs a price decision)", async () => {
    const r = await run({ paid: 33000 });
    expect(r.ok).toBe(false);
    expect(r.extraCents).toBe(5000);
  });
  it("a discounted line: compared with what was actually paid after the discount", async () => {
    const r = await run({ paid: 34200 }); // R380 less 10%
    expect(r.ok).toBe(false);
    expect(r.extraCents).toBe(3800);
  });
  it("not listed on the website (no stored uplift): the publishing rule decides", async () => {
    const rule = { base: 40, share: 0.1, feePct: 0.05, roundTo: 10, noStockPct: 0.1 };
    // stock R200: (200*1.1 + 40)/0.95 = 273.68 → 280 < the R350 store price, so the website adds nothing: R350
    const r = await run({ noUplift: true, rule, paid: 38000 });
    expect(r.plan.price.newCents).toBe(35000);
    expect(r.creditCents).toBe(3000);
  });
  it("the website price cannot be read: the swap is refused, never priced at the store price", async () => {
    const r = await run({ readFails: true });
    expect(r.ok).toBe(false);
    expect(r.refused).toMatch(/website price/);
  });
});

describe("swap price: same product and the order's own store (17 Dec 2026)", () => {
  it("another size of the SAME product stays free: priced at what was paid, not today's website price", async () => {
    const f = fakeDb({
      products: { NEW: { name: "Lacoste", retailPrice: 350, sizes: ["L", "XL"] } },
      stock: { "marathon-pe": { NEW: { L: { qty: 2 } } } },
      shopify_web_uplift: { NEW: 60 }, // the website price has risen since: R410
      online_orders: { 9200: { status: "picking", orderNumber: 9200, lines: [{ lineId: "l0", pid: "NEW", size: "XL", sizeKey: "XL", qty: 1, title: "Lacoste", unitPriceCents: 38000, source: { locationId: "marathon-pe", status: "display" } }] } },
    });
    const r = await swapOnlineOrderLine({ orderKey: "9200", lineIndex: 0, newPid: "NEW", size: "L", dry: true, db: f.db, now: NOW });
    expect(r.ok).toBe(true);
    expect(r.plan.price.newCents).toBe(38000);
    expect(r.creditCents).toBe(0);
  });
  it("a Concrete order is priced from Concrete's own uplift node", async () => {
    const f = fakeDb({
      products: { NEW: { name: "Lacoste", retailPrice: 350, sizes: ["XL"] }, OLD: { name: "Old", retailPrice: 350, sizes: ["XL"] } },
      stock: { "marathon-pe": { NEW: { XL: { qty: 2 } } } },
      shopify_web_uplift: { NEW: 30 }, shopify_web_uplift_concrete: {},
      online_orders: { 9201: { status: "picking", sourceStore: "concrete", orderNumber: 9201, lines: [{ lineId: "l0", pid: "OLD", size: "XL", sizeKey: "XL", qty: 1, title: "Old", unitPriceCents: 35000, source: { locationId: "marathon-pe", status: "display" } }] } },
    });
    const r = await swapOnlineOrderLine({ orderKey: "9201", lineIndex: 0, newPid: "NEW", size: "XL", dry: true, db: f.db, now: NOW });
    expect(r.plan.price.newCents).toBe(35000); // Concrete adds nothing: Marathon's R30 is not used
  });
});

// ── 17 Dec 2026 (S90-PACKFIX): "Item found" — the Mac mini cancels the search its mark started, for that line only ──────────
import { createRequire } from "node:module";
const requireCjs = createRequire(import.meta.url);
describe("Item found: the search for the line is cancelled, once, for that line only", () => {
  const found = requireCjs("../../../functions/lib/online-item-found.cjs");
  async function claim(f, i) {
    const o = order(f);
    const l = o.lines[i];
    const rid = found.foundId("9001", i, l);
    const next = found.foundOrder({ ...o, lines: o.lines }, i, { rid, now: NOW, by: { uid: "u-yusuf", name: "yusuf" }, plan: { loc: l.source.locationId, restore: null, why: "none" } });
    await f.db.ref("online_orders/9001").set(next);
  }
  it("the old hub order still incoming goes; the other line's pick is untouched; a second tick does nothing more", async () => {
    const { f, h } = await ingested();
    expect(f.read(`orders/${C(0)}`)).toMatchObject({ status: "incoming", channel: "online" });
    await claim(f, 0);
    expect(line(f, 0).source.status).toBe("handed");
    await h.tick();
    expect(f.read(`orders/${C(0)}`)).toBeNull(); // cancelled from the hub's queue
    expect(line(f, 0).itemFound.cleanup).toMatchObject({ state: "done" });
    expect(line(f, 0).itemFound.cleanup.notes.join(" ")).toMatch(/hub order .* cancelled/);
    expect(line(f, 0).resolution.log[`item_found_${line(f, 0).itemFound.rid}`]).toMatchObject({ action: "item_found" });
    // The other line is still waiting on its strip entry: not touched.
    expect(f.read("displayChecks_active/marathon-pe/online__9001__1")).toMatchObject({ status: "open" });
    expect(line(f, 1).source.status).toBe("display");
    // The handed line stays handed, never routed again.
    expect(line(f, 0).source).toMatchObject({ status: "handed", foundVia: "item_found" });
    const doneAt = line(f, 0).itemFound.cleanup.at;
    await h.tick();
    expect(line(f, 0).itemFound.cleanup.at).toBe(doneAt);
    expect(line(f, 0).source.status).toBe("handed");
  });
  it("a hub order the hub already sent is LEFT (its movement is never undone) and listed", async () => {
    const { f, h } = await ingested();
    await f.db.ref(`orders/${C(0)}/status`).set("ready");
    await claim(f, 0);
    await h.tick();
    expect(f.read(`orders/${C(0)}`)).toMatchObject({ status: "ready" });
    expect(line(f, 0).itemFound.cleanup.notes.join(" ")).toMatch(/left as it is \(ready/);
    expect(order(f).attention).toMatchObject({ kind: "item_found_extra" }); // a person is told to send it back
    expect(order(f).attention.reason).toMatch(/return it to the hub/);
  });
  it("the order is packed before the Mac mini's next pass: the sweep still cancels the search and finishes a pending put-back", async () => {
    const { f, h } = await ingested();
    await claim(f, 0);
    await f.db.ref("online_item_found_queue/9001__0").set({ orderKey: "9001", lineIndex: 0, at: NOW });
    await f.db.ref("online_orders/9001/status").set("packed");
    await h.tick();
    expect(f.read(`orders/${C(0)}`)).toBeNull();
    expect(line(f, 0).itemFound.cleanup).toMatchObject({ state: "done" });
    expect(f.read("online_item_found_queue/9001__0")).toBeNull();
  });
  it("a strip entry still open is closed 'cancelled'; one already handed over is left", async () => {
    const { f, h } = await ingested();
    await claim(f, 1);
    await h.tick();
    expect(f.read("displayChecks_active/marathon-pe/online__9001__1")).toMatchObject({ status: "completed", result: "cancelled" });
    expect(f.read("stock/marathon-pe/TEE/M/qty")).toBe(1); // nothing moved
  });
});

describe("Jamie's swap never touches a line the packer found (--refuse-if-found, 17 Dec 2026)", () => {
  const mk = (found) => fakeDb({
    products: { OLD: { name: "A", retailPrice: 350, sizes: ["XL"] }, NEW: { name: "B", retailPrice: 350, sizes: ["XL"] } },
    stock: { "marathon-pe": { NEW: { XL: { qty: 2 } } } },
    online_orders: { 9100: { status: "picking", orderNumber: 9100, lines: [{ lineId: "l0", pid: "OLD", size: "XL", sizeKey: "XL", qty: 1, title: "A", unitPriceCents: 38000, source: { locationId: "marathon-pe", status: "handed" }, ...(found ? { itemFound: { rid: "if_1", at: NOW, by: { name: "yusuf" } } } : {}) }] } },
  });
  it("a found line is refused for Jamie, in words, and nothing is written", async () => {
    const f = mk(true);
    const r = await swapOnlineOrderLine({ orderKey: "9100", lineIndex: 0, newPid: "NEW", size: "XL", refuseIfFound: true, db: f.db, now: NOW });
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/Item found/);
    expect(f.read("online_orders/9100/lines/0/pid")).toBe("OLD");
  });
  it("found between his read and his write: refused inside the transaction", async () => {
    const f = mk(false);
    const real = f.db.ref.bind(f.db);
    let flipped = false;
    const db = { ...f.db, ref: (p) => { const r = real(p); if (p === "online_orders/9100" && !flipped) { const tx = r.transaction.bind(r); r.transaction = async (fn) => { flipped = true; await real("online_orders/9100/lines/0/itemFound").set({ rid: "if_2", at: NOW }); return tx(fn); }; } return r; } };
    const r = await swapOnlineOrderLine({ orderKey: "9100", lineIndex: 0, newPid: "NEW", size: "XL", refuseIfFound: true, db, now: NOW });
    expect(r.ok).toBe(false);
    expect(f.read("online_orders/9100/lines/0/pid")).toBe("OLD");
  });
  it("a person's Replace (no flag) is unchanged, and a line without itemFound swaps for Jamie as before", async () => {
    const a = await swapOnlineOrderLine({ orderKey: "9100", lineIndex: 0, newPid: "NEW", size: "XL", dry: true, db: mk(true).db, now: NOW });
    expect(a.summary || "").not.toMatch(/Item found/);
    const b = await swapOnlineOrderLine({ orderKey: "9100", lineIndex: 0, newPid: "NEW", size: "XL", dry: true, refuseIfFound: true, db: mk(false).db, now: NOW });
    expect(b.summary || "").not.toMatch(/Item found/);
  });
});

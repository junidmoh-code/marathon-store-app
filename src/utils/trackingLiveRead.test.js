import { appSource } from "../testing/appSource.cjs";
import { describe, it, expect, vi, beforeEach } from "vitest";

// A stand-in for the database that applies the live /orders read rule
// (database.rules.json): a pinned account may only query its own destShop.
const db = vi.hoisted(() => ({ orders: {}, pin: null, reads: [] }));
vi.mock("firebase/database", async (orig) => {
  const snap = (v) => ({ val: () => v ?? null, child: (k) => snap(v?.[k]) });
  return {
    ...(await orig()),
    ref: (_d, path) => ({ path }),
    orderByChild: (field) => ({ t: "order", field }),
    startAt: (value, key) => ({ t: "start", value, key }),
    endAt: (value, key) => ({ t: "end", value, key }),
    query: (r, ...parts) => ({ ...r, parts }),
    get: async (q) => {
      db.reads.push(q);
      const [root, id] = q.path.split("/");
      expect(root).toBe("orders");
      const part = (t) => q.parts?.find((p) => p.t === t);
      const start = part("start"), end = part("end");
      const equalTo = start && end && start.value === end.value ? start.value : null;
      if (db.pin && !(part("order")?.field === "destShop" && equalTo === db.pin)) throw new Error("permission_denied");
      if (id) return snap(db.orders[id]);
      expect(start.key).toBe(end.key);   // one row, never the shop's book or the node
      const o = db.orders[start.key];
      return snap(o && o.destShop === equalTo ? { [start.key]: o } : null);
    },
  };
});

const { readTypedOrder, liveReadForShop } = await import("./trackingLiveRead.js");
const { liveKeysForTyped, overlayLiveOrders, trackableOrders, lookupOrderByNumber } = await import("./orderNumberLookup.js");

const NOW = Date.parse("2026-12-23T19:00:00Z");
const mk = (id, extra = {}) => ({ id, createdAt: new Date(NOW - 5000).toISOString(), status: "incoming", destShop: "marathon-pe", ...extra });

// What the tracker does with a typed number (App.jsx CustomerView doSearch).
async function search(typed, shop, copy = []) {
  const live = new Map();
  for (const k of liveKeysForTyped(typed)) {
    const o = await readTypedOrder({}, k, shop).catch(() => null);
    if (o) live.set(k, o);
  }
  const list = trackableOrders(overlayLiveOrders(copy, liveReadForShop(live, shop)), NOW);
  return lookupOrderByNumber(list, typed, { shop, nowMs: NOW });
}

beforeEach(() => { db.orders = {}; db.pin = "marathon-pe"; db.reads = []; });

describe("tracking live read for a shop-pinned account (S148)", () => {
  it("finds an order placed seconds ago at its own shop", async () => {
    db.orders["357"] = mk("357");
    const r = await search("357", "marathon-pe");
    expect(r.kind).toBe("one");
    expect(r.options[0].order.id).toBe("357");
    expect(db.reads).toHaveLength(1);
  });
  it("small padded numbers and website codes come back too", async () => {
    db.orders["007"] = mk("007");
    db.orders.FBQ = mk("FBQ", { channel: "online" });
    expect((await search("7", "marathon-pe")).kind).toBe("one");
    expect(await readTypedOrder({}, "FBQ", "marathon-pe")).toMatchObject({ id: "FBQ" });
  });
  it("another shop's number is the same not-found", async () => {
    db.orders["357"] = mk("357", { destShop: "trophy" });
    expect((await search("357", "marathon-pe")).kind).toBe("none");
  });
  it("yesterday's same number is not returned", async () => {
    db.orders["357"] = mk("357", { createdAt: "2026-12-22T09:00:00Z" });
    expect((await search("357", "marathon-pe")).kind).toBe("none");
  });
  it("a refused read falls back quietly to the saved copy", async () => {
    db.pin = "pine";                                  // switched away from home
    db.orders["357"] = mk("357");
    expect((await search("357", "marathon-pe")).kind).toBe("none");
    expect((await search("357", "marathon-pe", [mk("357")])).kind).toBe("one");
  });
  it("a record read for one shop is dropped when the screen moves to another", () => {
    const live = new Map([["357", mk("357")]]);
    expect(liveReadForShop(live, "trophy").size).toBe(0);
    expect(liveReadForShop(live, "marathon-pe").size).toBe(1);
    expect(liveReadForShop(live, null)).toBe(live);
  });
  it("staff with no shop keep the direct single-key read", async () => {
    db.pin = null;
    db.orders["357"] = mk("357", { destShop: "trophy" });
    expect((await search("357", null)).kind).toBe("one");
    expect(db.reads).toEqual([{ path: "orders/357" }]);
  });
});

describe("the tracker reads through it (wiring)", () => {
  it("CustomerView passes its shop to the live read, and never reads the key directly", async () => {
    const { readFileSync } = await import("node:fs");
    const app = appSource();
    const view = app.slice(app.indexOf("function CustomerView("), app.indexOf("const pickOrder = (o)"));
    expect(view).toContain("readTypedOrder(database, k, shop)");
    expect(view).not.toContain("`orders/${k}`");
    expect(app).toContain("<CustomerView  orders={sharedOrders} shop={myShop}");
  });
});

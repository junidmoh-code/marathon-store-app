// ── The marker contract: a failed push must never look like a done one ───────
//
// These are the two defects CodeRabbit found on PR #559 and that were logged as
// adoption blockers rather than patched inside a byte-identical rescue commit.
// They are tested here first because the marker-driven design has exactly ONE
// safety property, and both defects broke it:
//
//   1. syncProduct can answer ok:false WITHOUT calling Shopify (every mapped
//      inventory item stale). The marker was cleared anyway, so that product —
//      an oversellable one, by definition — stopped retrying for good.
//   2. A marker written after desiredFor() read /stock but before the clear was
//      deleted with it. The movement it stood for was then never pushed.
//
// A fake db is used rather than the emulator: what is under test is the ORDER
// and the CONDITIONS of the clear, which a fake can drive into races an
// emulator cannot be made to produce on demand.
import { describe, it, expect, vi } from "vitest";
import {
  sweepDirty, sweepBacklog, syncProduct, clearMarker, DIRTY_PATH, locationNames,
} from "./inventorySync.mjs";
import { ONLINE_EXCLUDED_LOCATIONS, setAvailable, InventoryMovedError } from "./inventory.mjs";
import { createRequire } from "node:module";

// ── A fake RTDB just rich enough for this module ─────────────────────────────
// get() reads a path out of a plain object; transaction() runs the updater
// against the CURRENT value and applies the result, which is what makes the
// mid-flight race expressible: a test can mutate the store between the read and
// the clear and see what the transaction decides.
// These fixtures predate the website-sellable step (S76) and pin OTHER rules, so they run with it switched off unless a
// test sets the config itself; the step has its own tests (pickableStock.sellable.test.mjs).
const S76_OFF = { sellable: { off: true } };
function fakeDb(store, { onTransaction } = {}) {
  const at = (path) => {
    if (path === "config/onlineOrders/pickable" && store?.config?.onlineOrders?.pickable === undefined) return S76_OFF;
    const parts = path.split("/");
    let node = store;
    for (const p of parts) { node = node?.[p]; if (node === undefined) return undefined; }
    return node;
  };
  const setAt = (path, value) => {
    const parts = path.split("/");
    let node = store;
    for (const p of parts.slice(0, -1)) { node[p] ??= {}; node = node[p]; }
    if (value === null || value === undefined) delete node[parts.at(-1)];
    else node[parts.at(-1)] = value;
  };
  return {
    ref: (path) => ({
      get: async () => ({ val: () => (at(path) === undefined ? null : at(path)) }),
      // ── THE FAKE MODELS THE OPTIMISTIC NULL PASS, BECAUSE RTDB DOES ──────
      // The first version called the updater ONCE with the true value. Every
      // test passed, and the real thing cleared nothing: runTransaction runs
      // the callback SYNCHRONOUSLY against the local cache first — null in a
      // fresh process — and an `undefined` return aborts there, on the wire
      // having never been touched. A fake kinder than the SDK is a fake that
      // certifies a bug.
      //
      // So: call with null (what a cold cache presents); if that ABORTS, the
      // transaction is over and nothing is written, exactly as the SDK does.
      // Otherwise re-run against the real value and apply that — the server
      // round trip.
      transaction: async (updater) => {
        onTransaction?.(path);
        const optimistic = updater(null);
        if (optimistic === undefined) {
          return { committed: false, snapshot: { val: () => null } };
        }
        const current = at(path) === undefined ? null : at(path);
        const next = updater(current);
        if (next !== undefined) setAt(path, next);
        return { committed: next !== undefined, snapshot: { val: () => (at(path) === undefined ? null : at(path)) } };
      },
    }),
  };
}

const LOCATIONS = { pe: true, pine: true };

// A product mapped to Shopify with one variant, and app stock to match.
function withProduct(pid, { appQty, marker }) {
  return {
    locations: LOCATIONS,
    stock: { pe: { [pid]: { M: { qty: appQty } } } },
    shopify_sync: { [pid]: { variants: { M: { shopifyInventoryItemId: "gid://shopify/InventoryItem/1" } } } },
    [DIRTY_PATH]: { [pid]: marker },
  };
}

// Shopify says 7 available for item 1; the location query is answered too.
const graphqlSaying = (available) => vi.fn(async (query) => {
  if (query.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
  if (query.includes("inventorySetQuantities")) return { inventorySetQuantities: { userErrors: [] } };
  return { nodes: [{ id: "gid://shopify/InventoryItem/1", inventoryLevel: { quantities: [{ name: "available", quantity: available }] } }] };
});

describe("clearMarker", () => {
  it("clears when the revision is unchanged", async () => {
    const store = { [DIRTY_PATH]: { p1: 4 } };
    expect(await clearMarker(fakeDb(store), "p1", 4)).toBe(true);
    expect(store[DIRTY_PATH].p1).toBeUndefined();
  });

  it("KEEPS a marker whose revision moved on — the movement it stands for is unpushed", async () => {
    const store = { [DIRTY_PATH]: { p1: 5 } };
    expect(await clearMarker(fakeDb(store), "p1", 4)).toBe(false);
    expect(store[DIRTY_PATH].p1).toBe(5);
  });

  it("treats an already-absent marker as cleared, and writes nothing", async () => {
    const store = { [DIRTY_PATH]: {} };
    const seen = [];
    expect(await clearMarker(fakeDb(store, { onTransaction: (p) => seen.push(p) }), "p1", 4)).toBe(true);
    expect(seen).toEqual([`${DIRTY_PATH}/p1`]);
  });
});

describe("sweepDirty — blocker 1: ok:false must not clear", () => {
  it("keeps the marker when every mapped inventory item is stale, so it retries", async () => {
    const pid = "p1";
    const store = withProduct(pid, { appQty: 0, marker: 1 });
    // Shopify resolves NONE of the ids — the all-stale case, which returns
    // ok:false without ever attempting a mutation.
    const graphql = vi.fn(async (query) => {
      if (query.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
      return { nodes: [] };
    });
    const r = await sweepDirty(fakeDb(store), graphql, { commit: true, isLive: () => true });
    expect(store[DIRTY_PATH][pid]).toBe(1);       // still marked
    expect(r.cleared).toBe(0);
    expect(r.kept).toBe(1);
    expect(r.remaining).toBe(1);
  });

  it("keeps the marker when the push THROWS", async () => {
    const pid = "p1";
    const store = withProduct(pid, { appQty: 0, marker: 1 });
    // The location lookup succeeds — the failure is the PRODUCT's push, which is
    // the case that has to be survivable per-product. (A location lookup that
    // fails throws out of sweepDirty entirely and touches no marker at all;
    // reconcile.mjs catches that and the next tick retries the whole queue.)
    const graphql = vi.fn(async (query) => {
      if (query.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
      throw new Error("ETIMEDOUT");
    });
    const r = await sweepDirty(fakeDb(store), graphql, { commit: true, isLive: () => true });
    expect(store[DIRTY_PATH][pid]).toBe(1);
    expect(r.cleared).toBe(0);
    expect(r.remaining).toBe(1);
  });

  it("clears the marker when the push succeeded", async () => {
    const pid = "p1";
    const store = withProduct(pid, { appQty: 3, marker: 1 });
    const r = await sweepDirty(fakeDb(store), graphqlSaying(7), { commit: true, isLive: () => true });
    expect(store[DIRTY_PATH][pid]).toBeUndefined();
    expect(r.pushed).toBe(1);
    expect(r.cleared).toBe(1);
    expect(r.remaining).toBe(0);
  });
});

describe("sweepDirty — blocker 2: a marker written mid-flight survives", () => {
  it("does not delete a revision written after the stock read", async () => {
    const pid = "p1";
    const store = withProduct(pid, { appQty: 3, marker: 1 });
    // The stock read inside desiredFor is the moment a concurrent movement can
    // land. Bump the marker there, exactly as the trigger's increment would.
    const db = fakeDb(store);
    const realRef = db.ref;
    db.ref = (path) => {
      const r = realRef(path);
      if (path === `stock/pe/${pid}`) {
        const get = r.get;
        r.get = async () => { const v = await get(); store[DIRTY_PATH][pid] = 2; return v; };
      }
      return r;
    };
    const r = await sweepDirty(db, graphqlSaying(7), { commit: true, isLive: () => true });
    expect(store[DIRTY_PATH][pid]).toBe(2);   // the newer movement still queued
    expect(r.pushed).toBe(1);                 // this run's numbers DID go up
    expect(r.cleared).toBe(0);
    expect(r.remaining).toBe(1);
  });
});

describe("sweepDirty — the honest remaining count", () => {
  it("a dry run reports the whole queue, not zero", async () => {
    const store = withProduct("p1", { appQty: 3, marker: 1 });
    const r = await sweepDirty(fakeDb(store), graphqlSaying(7), { commit: false, isLive: () => true });
    expect(r.cleared).toBe(0);
    expect(r.remaining).toBe(1);
    expect(store[DIRTY_PATH].p1).toBe(1);
  });

  it("counts what is past the per-run cap as remaining", async () => {
    const store = { ...withProduct("p1", { appQty: 3, marker: 1 }) };
    store[DIRTY_PATH].p2 = 1;
    store[DIRTY_PATH].p3 = 1;
    // p2/p3 are not live, so they are cleared without a Shopify call; a cap of
    // 1 means only p1 is looked at this run.
    const r = await sweepDirty(fakeDb(store), graphqlSaying(7), { commit: true, max: 1, isLive: (p) => p === "p1" });
    expect(r.seen).toBe(3);
    expect(r.cleared).toBe(1);
    expect(r.remaining).toBe(2);
  });

  it("an empty node costs nothing and answers zero everywhere", async () => {
    const graphql = vi.fn();
    const r = await sweepDirty(fakeDb({}), graphql, { commit: true, isLive: () => true });
    expect(r).toMatchObject({ seen: 0, pushed: 0, cleared: 0, remaining: 0 });
    expect(graphql).not.toHaveBeenCalled();
  });
});

describe("sweepDirty — a product we do not sell online", () => {
  it("clears its marker without calling Shopify, so the node cannot grow forever", async () => {
    const store = { [DIRTY_PATH]: { p9: 1 }, locations: LOCATIONS };
    const graphql = vi.fn(async (query) => {
      if (query.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
      throw new Error("must not be asked about a product that is not live");
    });
    const r = await sweepDirty(fakeDb(store), graphql, { commit: true, isLive: () => false });
    expect(store[DIRTY_PATH].p9).toBeUndefined();
    expect(r.cleared).toBe(1);
    expect(r.remaining).toBe(0);
  });

  it("accepts an ASYNC isLive — the reconciler answers it with a per-pid read", async () => {
    const store = { [DIRTY_PATH]: { p9: 1 }, locations: LOCATIONS };
    const graphql = vi.fn(async (query) =>
      query.includes("locations(first: 2)") ? { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } } : {});
    const r = await sweepDirty(fakeDb(store), graphql, { commit: true, isLive: async () => false });
    expect(r.cleared).toBe(1);
  });
});

describe("sweepDirty — remaining is READ BACK, not computed", () => {
  it("counts a marker the trigger wrote DURING the run", async () => {
    // The run clears every marker it started with. Arithmetic on its own
    // numbers would answer "queue empty" with a new product sitting in it.
    const pid = "p1";
    const store = withProduct(pid, { appQty: 3, marker: 1 });
    const db = fakeDb(store);
    const realRef = db.ref;
    db.ref = (path) => {
      const r = realRef(path);
      if (path === `stock/pe/${pid}`) {
        const get = r.get;
        r.get = async () => { const v = await get(); store[DIRTY_PATH].p2 = 1; return v; };
      }
      return r;
    };
    const res = await sweepDirty(db, graphqlSaying(7), { commit: true, isLive: (p) => p === pid });
    expect(res.cleared).toBe(1);          // p1 was pushed and cleared
    expect(res.remaining).toBe(1);        // p2 arrived and is still queued
    expect(store[DIRTY_PATH].p2).toBe(1);
  });
});

// ── The backstop ─────────────────────────────────────────────────────────────
// Every way the marker can fail to be written ends in the same silent state: a
// product whose storefront quantity is wrong and which says nothing about it.
// The backstop is the path that does not depend on a marker existing, so the
// cases below are about it covering everything and losing nothing across runs.
describe("sweepBacklog", () => {
  const liveStore = (pids) => {
    const store = { locations: LOCATIONS, stock: { pe: {} }, shopify_sync: {} };
    for (const pid of pids) {
      store.stock.pe[pid] = { M: { qty: 3 } };
      store.shopify_sync[pid] = { variants: { M: { shopifyInventoryItemId: "gid://shopify/InventoryItem/1" } } };
    }
    return store;
  };

  it("takes a slice and hands back the pid to carry on from", async () => {
    const r = await sweepBacklog(fakeDb(liveStore(["a", "b", "c", "d"])), graphqlSaying(7),
      { livePids: ["d", "b", "a", "c"], max: 2, commit: true });
    expect(r.checked).toBe(2);
    expect(r.nextCursor).toBe("b");   // sorted: a,b,c,d — took a,b
    expect(r.wrapped).toBe(false);
  });

  it("resumes AFTER the cursor and covers the whole list across runs", async () => {
    const pids = ["a", "b", "c", "d", "e"];
    const store = liveStore(pids);
    const seen = [];
    let cursor = null;
    for (let i = 0; i < 3; i++) {
      const g = vi.fn(async (query) => {
        if (query.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
        if (query.includes("inventorySetQuantities")) return { inventorySetQuantities: { userErrors: [] } };
        return { nodes: [{ id: "gid://shopify/InventoryItem/1", inventoryLevel: { quantities: [{ name: "available", quantity: 7 }] } }] };
      });
      const r = await sweepBacklog(fakeDb(store), g, { livePids: pids, cursor, max: 2, commit: true });
      seen.push(...r.results.map((x) => x.pid));
      cursor = r.nextCursor;
    }
    expect(seen).toEqual(["a", "b", "c", "d", "e"]);
    expect(cursor).toBeNull();   // the pass wrapped; the next run starts at the top
  });

  it("a cursor naming a product that has since gone OFF still resumes correctly", async () => {
    // "b" is no longer live. Ordering by value means the pass carries on at "c"
    // rather than restarting — which an index-based cursor could not do.
    const r = await sweepBacklog(fakeDb(liveStore(["a", "c", "d"])), graphqlSaying(7),
      { livePids: ["a", "c", "d"], cursor: "b", max: 1, commit: true });
    expect(r.results.map((x) => x.pid)).toEqual(["c"]);
  });

  it("one product's failure costs only that product its turn", async () => {
    const pids = ["a", "b"];
    let n = 0;
    const g = vi.fn(async (query) => {
      if (query.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
      if (++n === 1) throw new Error("ETIMEDOUT");
      if (query.includes("inventorySetQuantities")) return { inventorySetQuantities: { userErrors: [] } };
      return { nodes: [{ id: "gid://shopify/InventoryItem/1", inventoryLevel: { quantities: [{ name: "available", quantity: 7 }] } }] };
    });
    const r = await sweepBacklog(fakeDb(liveStore(pids)), g, { livePids: pids, max: 2, commit: true });
    expect(r.checked).toBe(2);
    expect(r.results[0]).toMatchObject({ pid: "a", ok: false });
    expect(r.results[1]).toMatchObject({ pid: "b", ok: true });
  });

  it("NEVER touches a marker — the two paths share syncProduct and nothing else", async () => {
    const store = liveStore(["a"]);
    store[DIRTY_PATH] = { a: 1, zzz: 1 };
    await sweepBacklog(fakeDb(store), graphqlSaying(7), { livePids: ["a"], commit: true });
    expect(store[DIRTY_PATH]).toEqual({ a: 1, zzz: 1 });
  });

  it("an empty live set is not an error and costs no Shopify call", async () => {
    const g = vi.fn();
    const r = await sweepBacklog(fakeDb({}), g, { livePids: [], commit: true });
    expect(r).toMatchObject({ checked: 0, pushed: 0, nextCursor: null, wrapped: true });
    expect(g).not.toHaveBeenCalled();
  });
});

// ── THE OPPOSITE FAILURE: A PRODUCT THE APP THINKS IS LIVE AND ISN'T ─────────
// All 7 refusals in the 2026-09-05 correction run were products DELETED from
// Shopify while the app still recorded state:"live", liveState:"on". The
// message said "the id map is stale", which is true and useless — it describes
// a symptom shared by two very different situations.
describe("syncProduct — an entirely unknown id map is diagnosed, not guessed at", () => {
  const goneStore = () => ({
    locations: LOCATIONS,
    stock: { pe: { p1: { M: { qty: 3 } } } },
    shopify_sync: { p1: { shopifyProductId: "gid://shopify/Product/1", variants: { M: { shopifyInventoryItemId: "gid://shopify/InventoryItem/1" } } } },
  });

  it("says DELETED when Shopify does not have the product either", async () => {
    const g = vi.fn(async (q) => {
      if (q.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
      if (q.includes("product(id:")) return { product: null };
      return { nodes: [] };
    });
    const r = await syncProduct(fakeDb(goneStore()), g, "p1", { commit: true });
    expect(r).toMatchObject({ ok: false, productGone: true });
    expect(r.why).toMatch(/DELETED FROM SHOPIFY/);
    expect(r.why).toContain("gid://shopify/Product/1");
  });

  it("keeps the STALE MAP diagnosis when the product is still there", async () => {
    const g = vi.fn(async (q) => {
      if (q.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
      if (q.includes("product(id:")) return { product: { id: "gid://shopify/Product/1" } };
      return { nodes: [] };
    });
    const r = await syncProduct(fakeDb(goneStore()), g, "p1", { commit: true });
    expect(r).toMatchObject({ ok: false, productGone: false });
    expect(r.why).toMatch(/the id map is stale/);
  });

  it("a probe that THROWS answers null, not 'present' — and never masks the refusal", async () => {
    const g = vi.fn(async (q) => {
      if (q.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
      if (q.includes("product(id:")) throw new Error("ETIMEDOUT");
      return { nodes: [] };
    });
    const r = await syncProduct(fakeDb(goneStore()), g, "p1", { commit: true });
    expect(r.ok).toBe(false);
    expect(r.productGone).toBeNull();
    expect(r.why).toMatch(/the id map is stale/);
  });

  it("costs NOTHING on the healthy path — the probe is only asked after a failure", async () => {
    const store = withProduct("p1", { appQty: 3, marker: 1 });
    const g = graphqlSaying(7);
    await syncProduct(fakeDb(store), g, "p1", { commit: true });
    expect(g.mock.calls.some(([q]) => q.includes("product(id:"))).toBe(false);
  });
});

// ── THE TWO HOLES AN ADVERSARIAL PASS FOUND, AND THEY INTERACT ───────────────
describe("sweepDirty — a `skipped` result is NOT a success", () => {
  it("keeps the marker when the product has no shopify_sync id map", async () => {
    // syncProduct answers { pid, skipped } with NO `ok` field. The clear used
    // to ask `r.ok !== false`, and undefined !== false, so this cleared the
    // marker after doing nothing at all — and logged nothing either.
    const store = { locations: LOCATIONS, stock: { pe: { p1: { M: { qty: 3 } } } }, [DIRTY_PATH]: { p1: 1 } };
    const lines = [];
    const r = await sweepDirty(fakeDb(store), graphqlSaying(7), { commit: true, isLive: () => true, log: (l) => lines.push(l) });
    expect(store[DIRTY_PATH].p1).toBe(1);
    expect(r.cleared).toBe(0);
    expect(r.kept).toBe(1);
    expect(lines.join(" ")).toMatch(/no shopify_sync id map/);
  });

  it("keeps the marker when the map carries no inventory item ids", async () => {
    const store = {
      locations: LOCATIONS,
      stock: { pe: { p1: { M: { qty: 3 } } } },
      shopify_sync: { p1: { variants: { M: {} } } },
      [DIRTY_PATH]: { p1: 1 },
    };
    const r = await sweepDirty(fakeDb(store), graphqlSaying(7), { commit: true, isLive: () => true });
    expect(store[DIRTY_PATH].p1).toBe(1);
    expect(r.cleared).toBe(0);
  });
});

describe("sweepDirty — stuck markers cannot monopolise the window", () => {
  // A marker whose push can never succeed is never cleared, by design. RTDB
  // returns children in KEY order, so without rotation the same low-sorting
  // zombies would sit at the front of every tick's slice for ever, and once
  // there were `max` of them nothing else would ever be pushed again.
  const zombieStore = (n, live) => {
    const store = { locations: LOCATIONS, stock: { pe: {} }, shopify_sync: {}, [DIRTY_PATH]: {} };
    for (let i = 0; i < n; i++) {
      const pid = `a${String(i).padStart(3, "0")}`;   // sort BEFORE the live one
      store[DIRTY_PATH][pid] = 1;
      store.stock.pe[pid] = { M: { qty: 1 } };
      store.shopify_sync[pid] = { shopifyProductId: "gid://shopify/Product/9", variants: { M: { shopifyInventoryItemId: "gid://shopify/InventoryItem/999" } } };
    }
    store[DIRTY_PATH][live] = 1;
    store.stock.pe[live] = { M: { qty: 3 } };
    store.shopify_sync[live] = { variants: { M: { shopifyInventoryItemId: "gid://shopify/InventoryItem/1" } } };
    return store;
  };
  // Item 999 is unknown to Shopify, item 1 is known — so the a### products are
  // permanently stuck and the live one is pushable.
  const g = () => vi.fn(async (query) => {
    if (query.includes("locations(first: 2)")) return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
    if (query.includes("inventorySetQuantities")) return { inventorySetQuantities: { userErrors: [] } };
    if (query.includes("product(id:")) return { product: null };
    return { nodes: [{ id: "gid://shopify/InventoryItem/1", inventoryLevel: { quantities: [{ name: "available", quantity: 7 }] } }] };
  });

  it("without rotation the live product would never be reached — with it, it is", async () => {
    const store = zombieStore(3, "zzz");
    // A window of 2 against 4 markers: the first run sees only zombies.
    const r1 = await sweepDirty(fakeDb(store), g(), { commit: true, max: 2, isLive: () => true });
    expect(r1.results.map((x) => x.pid)).toEqual(["a000", "a001"]);
    expect(r1.nextCursor).toBe("a001");
    // The next run carries on past them rather than starting at the front again.
    const r2 = await sweepDirty(fakeDb(store), g(), { commit: true, max: 2, cursor: r1.nextCursor, isLive: () => true });
    expect(r2.results.map((x) => x.pid)).toEqual(["a002", "zzz"]);
    expect(r2.pushed).toBe(1);
    expect(store[DIRTY_PATH].zzz).toBeUndefined();   // pushed AND cleared
    expect(store[DIRTY_PATH].a000).toBe(1);          // the zombies stay marked
  });

  it("wraps back to the front once it runs off the end", async () => {
    const store = zombieStore(3, "zzz");
    const r = await sweepDirty(fakeDb(store), g(), { commit: true, max: 2, cursor: "zzz", isLive: () => true });
    expect(r.results.map((x) => x.pid)).toEqual(["a000", "a001"]);
  });

  it("does not rotate at all when the whole queue fits in one run", async () => {
    const store = withProduct("p1", { appQty: 3, marker: 1 });
    const r = await sweepDirty(fakeDb(store), graphqlSaying(7), { commit: true, isLive: () => true });
    expect(r.nextCursor).toBeNull();
  });
});

// ── THE BUG THE OLD FAKE HID ────────────────────────────────────────────────
// Live, on 2026-09-05, the sweep reported "10 marker(s) · 10 cleared · 10 still
// marked" tick after tick while the node grew. clearMarker returned `undefined`
// for an absent marker, which aborts the transaction against the cold local
// cache before the server value is ever fetched — so nothing was deleted, and
// the return read the cached null and called it a clear.
describe("clearMarker — an abort must be unreachable from a null cache", () => {
  it("still clears when the marker is really there (the cold-cache pass must not abort)", async () => {
    const store = { [DIRTY_PATH]: { p1: 4 } };
    const calls = [];
    const db = fakeDb(store);
    const realRef = db.ref;
    db.ref = (path) => {
      const r = realRef(path);
      const t = r.transaction;
      r.transaction = (u) => t((cur) => { calls.push(cur); return u(cur); });
      return r;
    };
    expect(await clearMarker(db, "p1", 4)).toBe(true);
    expect(store[DIRTY_PATH].p1).toBeUndefined();
    // The updater saw null FIRST — the shape that used to abort — and then the
    // real value. Both, in that order, or this test is not about the bug.
    expect(calls[0]).toBeNull();
    expect(calls).toContain(4);
  });

  it("a newer revision still survives the null pass", async () => {
    const store = { [DIRTY_PATH]: { p1: 9 } };
    expect(await clearMarker(db2(store), "p1", 4)).toBe(false);
    expect(store[DIRTY_PATH].p1).toBe(9);
  });
});
const db2 = (store) => fakeDb(store);

// ── A THROWING clearMarker MUST COST ONE PID, NOT THE TICK ──────────────────
// #564 made clearMarker do a real server round trip (returning `null` for an
// absent marker rather than aborting locally), which made it capable of
// REJECTING for the first time — a non-ok PUT, or retries lost to contention.
// The not-live clear sat outside the try/catch, so one blip on one de-listed
// product would have thrown out of the loop and cost every remaining product in
// the batch its correction.
describe("sweepDirty — one pid's failure never costs the batch", () => {
  const throwingClear = (store, failPid) => {
    const db = fakeDb(store);
    const realRef = db.ref;
    db.ref = (path) => {
      const r = realRef(path);
      if (path === `${DIRTY_PATH}/${failPid}`) {
        r.transaction = async () => { throw new Error("PUT failed: transaction contention"); };
      }
      return r;
    };
    return db;
  };

  it("a NOT-LIVE product whose clear rejects does not stop the live one behind it", async () => {
    const store = withProduct("zzz", { appQty: 3, marker: 1 });
    store[DIRTY_PATH].aaa = 1;                       // sorts first, and is not live
    const db = throwingClear(store, "aaa");
    const r = await sweepDirty(db, graphqlSaying(7), {
      commit: true, isLive: (p) => p === "zzz",
    });
    // The live product WAS pushed and cleared, even though the marker before it
    // blew up. Before the guard moved, this threw and returned nothing at all.
    expect(r.pushed).toBe(1);
    expect(store[DIRTY_PATH].zzz).toBeUndefined();
    expect(store[DIRTY_PATH].aaa).toBe(1);           // its own marker survives, to retry
    expect(r.results.some((x) => x.pid === "aaa" && x.ok === false)).toBe(true);
  });

  it("an isLive() that rejects costs only its own pid", async () => {
    const store = withProduct("zzz", { appQty: 3, marker: 1 });
    store[DIRTY_PATH].aaa = 1;
    const r = await sweepDirty(fakeDb(store), graphqlSaying(7), {
      commit: true,
      // The reconciler answers isLive with a per-pid RTDB read, which can fail
      // for exactly the same reasons a clear can.
      isLive: async (p) => { if (p === "aaa") throw new Error("RTDB read failed"); return true; },
    });
    expect(r.pushed).toBe(1);
    expect(store[DIRTY_PATH].zzz).toBeUndefined();
  });
});

// ── The one constant that lives in two languages ─────────────────────────────
// The Cloud Function trigger (functions/lib/shopify-inventory-dirty.cjs, CJS)
// decides whether a movement is worth MARKING; this module's push
// (inventory.mjs, ESM) decides what is SOLD. They must agree on which locations
// do not count toward online availability, or a movement at a location one of
// them counts and the other does not is either never marked (a silent drift on
// the storefront) or marked forever (a marker with nothing to do). Nothing but
// this test connects them.
//
// IT IMPORTS, IT DOES NOT SCRAPE. The previous version regex-matched the text
// `const UNSELLABLE_LOCATIONS = new Set([...])` out of inventory.mjs. That
// passed for the wrong reason the moment the meaningful set stopped being the
// one it matched: on 2026-09-08 the effective list became the UNION of an
// unsellable set and an untrusted set, the scraped declaration still existed
// and still said `in_transit`, and a green test would have certified a pinning
// that was no longer pinning anything. A test that reads source text tests the
// spelling; importing the value tests the value.
describe("the excluded-location list is shared with the trigger", () => {
  it("matches functions/lib/shopify-inventory-dirty.cjs exactly", async () => {
    const { createRequire } = await import("module");
    const require = createRequire(import.meta.url);
    const { ONLINE_EXCLUDED_LOCATIONS: fromTrigger } =
      require("../../functions/lib/shopify-inventory-dirty.cjs");
    expect([...fromTrigger].sort()).toEqual([...ONLINE_EXCLUDED_LOCATIONS].sort());
  });

  it("both sides leave out In Transit and the dead stockroom id, and count every shop and hub", () => {
    const { ONLINE_EXCLUDED_LOCATIONS: fromTrigger } =
      createRequire(import.meta.url)("../../functions/lib/shopify-inventory-dirty.cjs");
    for (const id of ["in_transit", "concrete-stockroom"]) {
      expect(ONLINE_EXCLUDED_LOCATIONS.has(id), `push must not count ${id}`).toBe(true);
      expect(fromTrigger.has(id), `trigger must not mark on ${id}`).toBe(true);
    }
    for (const id of ["hub3", "marathon-pine", "concrete", "central"]) {
      expect(ONLINE_EXCLUDED_LOCATIONS.has(id), `push must count ${id}`).toBe(false);
      expect(fromTrigger.has(id), `trigger must mark on ${id}`).toBe(false);
    }
  });
});

// ── AND THE READS THE SWEEP DOES NOT MAKE ────────────────────────────────────
// locationNames() is what decides which /stock cells the backstop fetches for
// every live product on every pass. A location that cannot change the answer
// must not be fetched — and, more importantly, a location that CAN must never
// be dropped here, because that would be a silent narrowing of what the shop
// offers with no test anywhere else to catch it.
describe("locationNames — only the shelves that feed the storefront", () => {
  const registry = {
    central: true, hub1: true, hub2: true, hub3: true,
    "marathon-pe": true, "marathon-pine": true, trophy: true,
    studio: true, base: true, in_transit: true,
  };
  const dbWith = (locations) => ({
    ref: () => ({ get: async () => ({ val: () => locations }) }),
  });

  it("drops only In Transit and keeps every shop and hub, Concrete division included", async () => {
    const names = await locationNames(dbWith(registry));
    expect(names.sort()).toEqual(
      ["base", "central", "hub1", "hub2", "hub3", "marathon-pe", "marathon-pine", "studio", "trophy"].sort()
    );
  });

  it("an unseeded /locations node returns nothing rather than guessing", async () => {
    expect(await locationNames(dbWith(null))).toEqual([]);
  });

  it("a NEW location nobody has classified still counts — silence must not hide stock", async () => {
    // The safe default for an unknown location is to COUNT it: an uncounted
    // shelf understates availability invisibly, and the loud failure (an
    // oversell) is the one the tracking/DENY policy already catches.
    expect(await locationNames(dbWith({ hub4: true }))).toEqual(["hub4"]);
  });
});

// ── THE RACE THAT OVERWROTE A SALE ──────────────────────────────────────────
// setAvailable used to read Shopify's current quantity ITSELF, immediately
// before mutating, and use that as the compare-and-set value. So the window it
// guarded was its own read → its own write, and the window that mattered — the
// caller's /stock snapshot → the write — was unguarded. A sale landing in that
// gap moved Shopify's number, the fresh read adopted the moved number as the
// baseline, the compare-and-set passed, and the sale was overwritten by a total
// computed before it happened.
//
// The fix is an ORDERING, so these tests are about ordering, not about values:
// Shopify must be read BEFORE /stock, and the value from that read must be what
// the mutation compares against.
//
// This fake models a REAL compare-and-set — it holds a live quantity and
// refuses a write whose changeFromQuantity does not match it. A fake that
// accepted every write could not tell the two orderings apart, which is exactly
// how the original bug survived its tests.
function shopifyWithCas(initial, seq = []) {
  const state = { available: initial, writes: [], reads: 0, sequence: seq };
  const graphql = vi.fn(async (query, vars) => {
    if (query.includes("locations(first: 2)")) {
      return { locations: { nodes: [{ id: "gid://shopify/Location/1", name: "Main" }] } };
    }
    if (query.includes("inventorySetQuantities")) {
      const q = vars.input.quantities[0];
      state.writes.push(q);
      state.sequence.push("shopify:write");
      if (q.changeFromQuantity !== state.available) {
        // Shaped like the real InventorySetQuantitiesUserError, `code` and
        // all — the production path classifies on the code now, so a fake
        // without one would exercise only the fallback.
        return { inventorySetQuantities: { userErrors: [
          { field: ["quantities"], code: "CHANGE_FROM_QUANTITY_STALE",
            message: "changeFromQuantity does not match the current quantity" },
        ] } };
      }
      state.available = q.quantity;
      return { inventorySetQuantities: { userErrors: [] } };
    }
    state.reads++;
    state.sequence.push("shopify:read");
    return { nodes: [{
      id: "gid://shopify/InventoryItem/1",
      inventoryLevel: { quantities: [{ name: "available", quantity: state.available }] },
    }] };
  });
  return { graphql, state };
}

// A db that records when /stock is read, and can fire a side effect there —
// which is how "a sale lands mid-push" is expressed.
function dbWatchingStock(store, seq, onStockRead = () => {}) {
  const inner = fakeDb(store);
  return {
    ref: (path) => {
      const r = inner.ref(path);
      if (!path.startsWith("stock/")) return r;
      return {
        ...r,
        get: async () => { seq.push("stock:read"); onStockRead(); return r.get(); },
      };
    },
  };
}

describe("setAvailable — the compare-and-set baseline", () => {
  it("REFUSES to run without a baseline, rather than reading one itself", async () => {
    await expect(
      setAvailable(vi.fn(), "loc", [{ inventoryItemId: "i1", quantity: 3 }])
    ).rejects.toThrow(/requires a baseline Map read BEFORE the \/stock snapshot/);
  });

  it("refuses an item the baseline does not carry, instead of defaulting it to zero", async () => {
    await expect(
      setAvailable(vi.fn(), "loc", [{ inventoryItemId: "i1", quantity: 3 }], new Map())
    ).rejects.toThrow(/absent from the baseline/);
  });

  it("sends the BASELINE as changeFromQuantity, not a fresh read", async () => {
    const { graphql, state } = shopifyWithCas(7);
    await setAvailable(graphql, "gid://shopify/Location/1",
      [{ inventoryItemId: "gid://shopify/InventoryItem/1", quantity: 4 }],
      new Map([["gid://shopify/InventoryItem/1", 7]]));
    expect(state.writes[0].changeFromQuantity).toBe(7);
    expect(state.reads).toBe(0);   // it read nothing of its own
  });

  it("names a compare-and-set rejection as stock having MOVED, not as an error", async () => {
    const { graphql } = shopifyWithCas(6);   // Shopify holds 6…
    await expect(
      setAvailable(graphql, "gid://shopify/Location/1",
        [{ inventoryItemId: "gid://shopify/InventoryItem/1", quantity: 9 }],
        new Map([["gid://shopify/InventoryItem/1", 7]]))   // …the caller thinks 7
    ).rejects.toThrow(InventoryMovedError);
  });
});

describe("syncProduct — Shopify is read BEFORE /stock", () => {
  const store = () => withProduct("p1", { appQty: 9, marker: 1 });

  it("reads Shopify first — the ordering IS the guarantee", async () => {
    // ONE sequence, shared by both fakes. The first version of this test gave
    // each fake its own array and then compared nothing across them, so the
    // assertion it advertised — that Shopify is read before /stock — was not
    // actually made: it passed for either ordering. A test whose whole subject
    // is ordering has to observe both systems on one timeline. (CodeRabbit, #589.)
    const seq = [];
    const { graphql, state } = shopifyWithCas(7, seq);
    const db = dbWatchingStock(store(), seq);
    await syncProduct(db, graphql, "p1", { commit: true });

    expect(seq).toContain("shopify:read");
    expect(seq).toContain("stock:read");
    expect(seq.indexOf("shopify:read")).toBeLessThan(seq.indexOf("stock:read"));
    // …and the write comes last, carrying the pre-snapshot baseline.
    expect(seq.at(-1)).toBe("shopify:write");
    expect(state.writes[0].changeFromQuantity).toBe(7);
    expect(state.writes[0].quantity).toBe(9);
  });

  it("a sale landing while /stock is read FAILS the write instead of overwriting it", async () => {
    // Shopify says 7. The baseline is taken. Then, at the moment /stock is
    // read, a customer buys one online: Shopify drops to 6. The app's /stock
    // knows nothing about it (there is no order webhook) and still says 9.
    //
    // OLD ORDERING: /stock read first, Shopify read after the sale → baseline 6
    // → compare-and-set passes → 9 written → the sold unit is back on sale.
    // THIS ORDERING: baseline 7, taken before the sale → the write is refused.
    const seq = [];
    const { graphql, state } = shopifyWithCas(7, seq);
    const db = dbWatchingStock(store(), seq, () => { state.available = 6; });
    await expect(syncProduct(db, graphql, "p1", { commit: true })).rejects.toThrow(InventoryMovedError);
    expect(seq.indexOf("shopify:read")).toBeLessThan(seq.indexOf("stock:read"));
    expect(state.available).toBe(6);            // the sale stands
    expect(state.writes[0].changeFromQuantity).toBe(7);
  });

  it("a refused write leaves the marker for the next tick — it is not a success", async () => {
    const s = store();
    const { graphql, state } = shopifyWithCas(7);
    const db = dbWatchingStock(s, [], () => { state.available = 6; });
    const r = await sweepDirty(db, graphql, { commit: true, isLive: () => true });
    expect(r.pushed).toBe(0);
    expect(s[DIRTY_PATH].p1).toBe(1);           // still marked
  });
});

// ── UNVERIFIED UNITS NEVER REACH THE WEBSITE (Junid, 5 Dec 2026) ─────────────
// Reversed reject write-offs count in our own system but are subtracted from what
// the website is told, on the shared desiredFor path (sweep, backstop, fan-out,
// nightly check) — and the push is refused when the marks cannot be read.
describe("unverified units are subtracted from the website quantity", () => {
  const UNV = "online_unverified";
  const pushOf = (state) => state.writes.at(-1)?.quantity;
  const run = async (store, initial = 0) => {
    const { graphql, state } = shopifyWithCas(initial);
    const r = await syncProduct(fakeDb(store), graphql, "p1", { commit: true });
    return { r, state };
  };

  it("all units unverified → the website is told 0, our cell keeps its number", async () => {
    const store = withProduct("p1", { appQty: 2, marker: 1 });
    store[UNV] = { p1: { M: { pe: { qty: 2, at: 1, reason: "test" } } } };
    const { state } = await run(store, 5);
    expect(pushOf(state)).toBe(0);
    expect(store.stock.pe.p1.M.qty).toBe(2);
  });

  it("mixed: 2 on hand, 1 unverified → website 1", async () => {
    const store = withProduct("p1", { appQty: 2, marker: 1 });
    store[UNV] = { p1: { M: { pe: { qty: 1, at: 1 } } } };
    const { state } = await run(store, 5);
    expect(pushOf(state)).toBe(1);
  });

  it("never below 0: 1 on hand, 3 unverified → 0", async () => {
    const store = withProduct("p1", { appQty: 1, marker: 1 });
    store[UNV] = { p1: { M: { pe: { qty: 3, at: 1 } } } };
    const { state } = await run(store, 5);
    expect(pushOf(state)).toBe(0);
  });

  it("a mark at ANOTHER location or another size takes nothing off", async () => {
    const store = withProduct("p1", { appQty: 2, marker: 1 });
    store[UNV] = { p1: { M: { pine: { qty: 2, at: 1 } }, L: { pe: { qty: 2, at: 1 } } } };
    const { state } = await run(store, 5);
    expect(pushOf(state)).toBe(2);
  });

  it("a shelf check after the mark (checkedAt) confirms the size: counted again", async () => {
    const store = withProduct("p1", { appQty: 2, marker: 1 });
    store.stock.pe.p1.M.checkedAt = new Date(2000).toISOString();
    store[UNV] = { p1: { M: { pe: { qty: 2, at: 1000 } } } };
    const { state } = await run(store, 0);
    expect(pushOf(state)).toBe(2);
  });

  it("a product with no mark syncs exactly as before", async () => {
    const a = withProduct("p1", { appQty: 3, marker: 1 });
    const b = withProduct("p1", { appQty: 3, marker: 1 });
    b[UNV] = { p9: { M: { pe: { qty: 3, at: 1 } } } };   // someone else's mark
    const ra = await run(a, 0), rb = await run(b, 0);
    expect(pushOf(rb.state)).toBe(pushOf(ra.state));
    expect(pushOf(ra.state)).toBe(3);
  });

  it("FAIL CLOSED: an unreadable mark node pushes NOTHING for that product", async () => {
    const store = withProduct("p1", { appQty: 2, marker: 1 });
    const inner = fakeDb(store);
    const db = { ref: (p) => (p.startsWith(UNV) ? { get: async () => { throw new Error("permission denied"); } } : inner.ref(p)) };
    const { graphql, state } = shopifyWithCas(5);
    await expect(syncProduct(db, graphql, "p1", { commit: true })).rejects.toThrow(/permission denied/);
    expect(state.writes.length).toBe(0);
  });
});

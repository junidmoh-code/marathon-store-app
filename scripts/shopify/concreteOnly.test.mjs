import { describe, it, expect } from "vitest";
import { fakeDb } from "./fakeRtdb.testutil.mjs";
import { needsMarathonOff, concreteOnlyOffFields, enforceConcreteOnlyOnMarathon, PRODUCT_FLAGS, NODE_FLAGS } from "./concreteOnly.mjs";
import { isConcreteProduct } from "../../src/utils/concreteListing.js";

const AT = 1795200000000;

describe("needsMarathonOff", () => {
  it("live and on, or wanted on → off needed; already off or awaiting → not", () => {
    expect(needsMarathonOff({ state: "live", liveState: "on" })).toBe(true);
    expect(needsMarathonOff({ state: "awaiting", desiredState: "on" })).toBe(true);
    expect(needsMarathonOff({ state: "live", liveState: "on", desiredState: "off" })).toBe(false);
    expect(needsMarathonOff({ state: "live", liveState: "off" })).toBe(false);
    expect(needsMarathonOff({ state: "awaiting" })).toBe(false);
    expect(needsMarathonOff(null)).toBe(false);
  });
});

describe("concreteOnlyOffFields", () => {
  it("writes the off intent with the concrete_only record and keeps the old log", () => {
    const f = concreteOnlyOffFields({ offLog: { 1: { at: 1, actor: "x", reasonCode: "script" } } }, { at: AT, actor: "script:t" });
    expect(f.desiredState).toBe("off");
    expect(f.updatedAt).toBe(AT);
    expect(f.lastOff).toEqual({ at: AT, actor: "script:t", reasonCode: "concrete_only" });
    expect(Object.keys(f.offLog)).toEqual(["1", String(AT)]);
  });
  it("refuses a missing clock", () => {
    expect(() => concreteOnlyOffFields({}, { at: 0, actor: "a" })).toThrow();
  });
});

describe("enforceConcreteOnlyOnMarathon", () => {
  const store = () => ({
    settings: { concreteOnlyIndex: { p1: true, p2: true, p3: true } },
    products: {
      p1: { name: "live concrete", concreteProduct: true },
      p2: { name: "stale index", concreteProduct: false, listOnConcrete: true },
      p3: { name: "legacy only", listOnConcrete: true },
      p9: { name: "marathon, unindexed", concreteProduct: true },
    },
    shopify_publish: {
      p1: { state: "live", liveState: "on" },
      p2: { state: "live", liveState: "on" },
      p3: { state: "awaiting" },
      p9: { state: "live", liveState: "on" },
    },
  });
  it("turns off only indexed products whose record really is Concrete-only and that are live", async () => {
    const { db, store: s } = fakeDb(store());
    const r = await enforceConcreteOnlyOnMarathon(db, { nowMs: async () => AT, actor: "script:t", commit: true });
    expect(r.turnedOff).toEqual(["p1"]);
    expect(r.skipped.map((x) => x.pid)).toEqual(["p2"]);
    expect(s.shopify_publish.p1.desiredState).toBe("off");
    expect(s.shopify_publish.p2.desiredState).toBeUndefined();
    expect(s.shopify_publish.p9.desiredState).toBeUndefined(); // only the index is read
  });
  it("report-only writes nothing", async () => {
    const { db, writes } = fakeDb(store());
    const r = await enforceConcreteOnlyOnMarathon(db, { nowMs: async () => AT, actor: "script:t", commit: false });
    expect(r.turnedOff).toEqual(["p1"]);
    expect(writes).toEqual([]);
  });
  it("an empty index (RTDB drops empty nodes) is a no-op", async () => {
    const { db } = fakeDb({});
    const r = await enforceConcreteOnlyOnMarathon(db, { nowMs: async () => AT, actor: "script:t", commit: true });
    expect(r).toEqual({ checked: 0, turnedOff: [], skipped: [] });
  });
});

// ── Only the decision fields are downloaded (cost, 3 Dec 2026) ───────────────
describe("enforceConcreteOnlyOnMarathon reads fields, not records", () => {
  const big = "x".repeat(2000);
  const store = () => ({
    settings: { concreteOnlyIndex: { p1: true, p2: true, p3: true, p4: true, p5: true } },
    products: {
      p1: { name: big, concreteProduct: true, sizes: { M: 1 } },
      p2: { name: big, concreteProduct: false, listOnConcrete: true },
      p3: { name: big, listOnConcrete: true },
      p4: { name: big, concreteProduct: true },
      // p5: indexed, but no product record at all
    },
    shopify_publish: {
      p1: { state: "live", liveState: "on", description: big },
      p2: { state: "live", liveState: "on", description: big },
      p3: { state: "awaiting", desiredState: "on", description: big },
      p4: { state: "live", liveState: "on", desiredState: "off", description: big },
      p5: { state: "live", liveState: "on", description: big },
    },
  });
  // A database that records every path read and refuses a whole product or publish node in the batch pass.
  const watched = (s) => {
    const { db, store: st, writes } = fakeDb(s);
    const reads = [];
    return { reads, writes, store: st, db: { ref: (path) => { const r = db.ref(path); return { ...r, get: async () => { reads.push(path); return r.get(); } }; } } };
  };

  it("report-only: no whole product and no whole publish node is read, and the answer is unchanged", async () => {
    const w = watched(store());
    const r = await enforceConcreteOnlyOnMarathon(w.db, { nowMs: async () => AT, actor: "script:t", commit: false });
    expect(r.checked).toBe(5);
    expect(r.turnedOff).toEqual(["p1", "p3"]);
    expect(r.skipped.map((x) => x.pid).sort()).toEqual(["p2", "p5"]);
    expect(w.reads.filter((p) => /^(products|shopify_publish)\/[^/]+$/.test(p))).toEqual([]);
    expect(w.reads).toContain("products/p1/concreteProduct");
    expect(w.reads).toContain("shopify_publish/p1/liveState");
  });

  it("commit: the off is written exactly as before, and only a product about to be switched off is re-read whole", async () => {
    const w = watched(store());
    const r = await enforceConcreteOnlyOnMarathon(w.db, { nowMs: async () => AT, actor: "script:t", commit: true });
    expect(r.turnedOff).toEqual(["p1", "p3"]);
    expect(w.store.shopify_publish.p1).toMatchObject({ desiredState: "off", lastOff: { reasonCode: "concrete_only" }, description: big });
    expect(w.store.shopify_publish.p4.lastOff).toBeUndefined();
    expect(w.reads.filter((p) => /^products\/[^/]+$/.test(p)).sort()).toEqual(["products/p1", "products/p3"]);
  });

  it("the decision from the five fields is the decision from the whole records, for missing fields and missing records", async () => {
    const products = [undefined, {}, { name: "n" }, { concreteProduct: true }, { concreteProduct: false }, { concreteProduct: false, listOnConcrete: true },
      { listOnConcrete: true }, { listOnConcrete: false }, { concreteProduct: "true" }, { concreteProduct: "true", listOnConcrete: true }, { concreteProduct: 1 }, { listOnConcrete: "true" }];
    const nodes = [undefined, {}, { description: "d" }, { state: "live" }, { state: "live", liveState: "on" }, { state: "live", liveState: "off" },
      { desiredState: "on" }, { desiredState: "off", state: "live", liveState: "on" }, { state: "awaiting" }, { state: "awaiting", desiredState: "on" }, { liveState: "on" }];
    const index = {}; const prods = {}; const pub = {}; const expected = [];
    let n = 0;
    for (const product of products) for (const node of nodes) {
      const pid = `q${n++}`;
      index[pid] = true;
      if (product) prods[pid] = product;
      if (node) pub[pid] = node;
      if (isConcreteProduct(product) && needsMarathonOff(node)) expected.push(pid); // the whole-record decision
    }
    const { db } = fakeDb({ settings: { concreteOnlyIndex: index }, products: prods, shopify_publish: pub });
    const r = await enforceConcreteOnlyOnMarathon(db, { nowMs: async () => AT, actor: "script:t", commit: false });
    expect(r.checked).toBe(n);
    expect(r.turnedOff).toEqual(expected);
    expect(expected.length).toBeGreaterThan(0);
  });

  it("the field lists cover everything the two decisions read (a new field must be added to them)", () => {
    // Each function is walked with several stand-in values so no early return hides a field it reads later.
    const seen = (fn) => {
      const got = new Set();
      for (const answer of [undefined, true, "live", "on", "off"]) fn(new Proxy({}, { get: (_t, k) => { if (typeof k === "string") got.add(k); return answer; } }));
      return [...got].sort();
    };
    expect(seen(isConcreteProduct)).toEqual([...PRODUCT_FLAGS].sort());
    expect(seen(needsMarathonOff)).toEqual([...NODE_FLAGS].sort());
  });
});

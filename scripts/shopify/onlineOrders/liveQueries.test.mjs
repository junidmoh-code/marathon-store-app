// The tick's live order lists (liveQueries.mjs): same answers as the plain indexed query, and the orders on a list
// are not asked for again. Every id, name and value here is made up.
import { describe, it, expect } from "vitest";
import { fakeDb } from "./fakeDb.testutil.mjs";
import { openLiveQueries } from "./liveQueries.mjs";

const PATH = "online_orders";
const world = () => ({
  online_orders: {
    1001: { status: "picking", lines: [{ pid: "TEE", qty: 1 }], packedLines: [] },
    1002: { status: "ready", lines: [{ pid: "POLO", qty: 2 }] },
    1003: { status: "packed", fulfilState: "pending", lines: [{ pid: "TEE", qty: 1 }] },
  },
});
const plainQuery = async (db, child, value) => (await db.ref(PATH).orderByChild(child).equalTo(value).get()).val() || {};

describe("openLiveQueries", () => {
  it("answers exactly what the plain query answers, for every list", async () => {
    const f = fakeDb(world());
    const live = openLiveQueries(f.db, PATH, { enabled: true });
    for (const [child, value] of [["status", "picking"], ["status", "ready"], ["status", "new"], ["fulfilState", "pending"]]) {
      expect(await live.read(child, value)).toEqual(await plainQuery(f.db, child, value));
    }
    live.close();
  });

  it("the fake drops an empty array like the real database, and the live list shows the same", async () => {
    const f = fakeDb(world());
    const live = openLiveQueries(f.db, PATH, { enabled: true });
    const got = await live.read("status", "picking");
    expect(got["1001"].packedLines).toBeUndefined();
    expect(f.read("online_orders/1001/packedLines")).toBeNull();
    live.close();
  });

  it("an order on a held list is not asked for again: its reads and its transaction come from the copy", async () => {
    const f = fakeDb(world());
    const live = openLiveQueries(f.db, PATH, { enabled: true });
    await live.read("status", "picking");
    const before = f.reads.exact;
    expect((await f.db.ref("online_orders/1001").get()).val().status).toBe("picking");
    expect((await f.db.ref("online_orders/1001/lines").get()).val()).toHaveLength(1);
    expect((await f.db.ref("online_orders/1001/attention").get()).val()).toBeNull();
    expect(f.reads.exact).toBe(before);
    // A transaction that would ABORT on a cold null pass runs against the real order.
    const res = await f.db.ref("online_orders/1001").transaction((cur) => (cur == null ? undefined : { ...cur, seen: true }));
    expect(res.committed).toBe(true);
    // An order on no held list is still an exact read.
    await f.db.ref("online_orders/1002").get();
    expect(f.reads.exact).toBe(before + 1);
    live.close();
  });

  it("the copy follows writes: a later read of the same list sees an order that joined and not one that left", async () => {
    const f = fakeDb(world());
    const live = openLiveQueries(f.db, PATH, { enabled: true });
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    await f.db.ref("online_orders/1001").update({ status: "packed" });
    await f.db.ref("online_orders/1002").update({ status: "picking" });
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1002"]);
    expect(live.stats().attached).toBe(1); // one listener, read twice
    // 1001 left the list, so it is an exact read again.
    const before = f.reads.exact;
    await f.db.ref("online_orders/1001").get();
    expect(f.reads.exact).toBe(before + 1);
    live.close();
  });

  it("NO INDEX, NO LISTENER: a missing index throws the server's error and never listens to the whole node", async () => {
    const f = fakeDb(world(), { missingIndexes: ["fulfilState"] });
    const live = openLiveQueries(f.db, PATH, { enabled: true });
    await expect(live.read("fulfilState", "pending")).rejects.toThrow(/index not defined/i);
    await expect(live.read("fulfilState", "courier_failed")).rejects.toThrow(/index not defined/i);
    expect(f.reads.listens).toBe(0);
    expect(f.reads.wholeNodeListens).toBeUndefined();
    // …and an indexed child still works beside it.
    expect(Object.keys(await live.read("status", "ready"))).toEqual(["1002"]);
    live.close();
  });

  it("prime never throws on a missing index (the phase that needs the list reports it)", async () => {
    const f = fakeDb(world(), { missingIndexes: ["status"] });
    const live = openLiveQueries(f.db, PATH, { enabled: true });
    await expect(live.prime("status", ["new", "picking"])).resolves.toBeUndefined();
    expect(f.reads.listens).toBe(0);
    live.close();
  });

  it("close lets every listener go, and reads after it are plain queries", async () => {
    const f = fakeDb(world());
    const live = openLiveQueries(f.db, PATH, { enabled: true });
    await live.read("status", "picking");
    await live.read("status", "ready");
    live.close();
    const before = f.reads.exact;
    await f.db.ref("online_orders/1001").get();
    expect(f.reads.exact).toBe(before + 1); // nothing covers it any more
    const q = f.reads.queries;
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(f.reads.queries).toBe(q + 1);
  });

  it("a dropped connection lets the copies go for the rest of the tick", async () => {
    const f = fakeDb(world());
    const logs = [];
    const live = openLiveQueries(f.db, PATH, { enabled: true, log: (l) => logs.push(l) });
    await live.read("status", "picking");
    await f.db.ref(".info/connected").set(true);
    await f.db.ref(".info/connected").set(false);
    expect(live.stats().suspended).toMatch(/connection/);
    expect(logs.join("\n")).toMatch(/exact read again/);
    const before = f.reads.exact;
    await f.db.ref("online_orders/1001").get();
    expect(f.reads.exact).toBe(before + 1);
    const q = f.reads.queries;
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(f.reads.queries).toBe(q + 1);
    live.close();
  });

  it("a listener that never answers falls back to the plain query", async () => {
    const f = fakeDb(world());
    const mute = {
      ref: (p) => {
        const r = f.db.ref(p);
        return { ...r, orderByChild: (c) => ({ equalTo: (v) => ({ ...r.orderByChild(c).equalTo(v), on: (_e, cb) => cb, off: () => {} }) }) };
      },
    };
    const logs = [];
    const live = openLiveQueries(mute, PATH, { enabled: true, readyMs: 20, log: (l) => logs.push(l) });
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(logs.join("\n")).toMatch(/read by query instead/);
    live.close();
  });

  it("switched off, or on a database handle with no listeners, it is the plain query", async () => {
    const f = fakeDb(world());
    const off = openLiveQueries(f.db, PATH, { enabled: false });
    expect(Object.keys(await off.read("status", "picking"))).toEqual(["1001"]);
    expect(f.reads.listens).toBe(0);
    const bare = { ref: (p) => ({ orderByChild: (c) => ({ equalTo: (v) => ({ get: () => f.db.ref(p).orderByChild(c).equalTo(v).get() }) }) }) };
    const live = openLiveQueries(bare, PATH, { enabled: true });
    expect(Object.keys(await live.read("status", "ready"))).toEqual(["1002"]);
    expect(f.reads.listens).toBe(0);
  });
});

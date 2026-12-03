// The keep pass's held order lists (liveQueries.mjs). Every id, name and value here is made up.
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
const open = (f, h, opts = {}) => openLiveQueries(h.db, PATH, { plainDb: f.db, enabled: true, ...opts });

describe("openLiveQueries", () => {
  it("the first read of a list is what the plain query answers", async () => {
    const f = fakeDb(world()); const h = f.listenHandle();
    const live = open(f, h);
    for (const [child, value] of [["status", "picking"], ["status", "ready"], ["status", "new"], ["fulfilState", "pending"]]) {
      expect(await live.read(child, value)).toEqual(await plainQuery(f.db, child, value));
    }
    expect(live.stats().lists).toBe(4);
    expect(live.stats().listBytes).toBeGreaterThan(0);
    live.close();
  });

  it("the fake drops an empty array like the real database, and the held list shows the same", async () => {
    const f = fakeDb(world()); const h = f.listenHandle();
    const live = open(f, h);
    expect((await live.read("status", "picking"))["1001"].packedLines).toBeUndefined();
    expect(f.read("online_orders/1001/packedLines")).toBeNull();
    live.close();
  });

  it("a SECOND read of the same list in a tick is a plain server query, never the held copy", async () => {
    const f = fakeDb(world()); const h = f.listenHandle({ lag: true });
    const live = open(f, h);
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    await f.db.ref("online_orders/1002").update({ status: "picking" }); // the held copy does not hear of this
    const q = f.reads.queries;
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001", "1002"]);
    expect(f.reads.queries).toBe(q + 1);
    expect(h.stats.listens).toBe(1);
    live.close();
  });

  it("no get() is ever answered from the held copy: the ordinary handle has no listener", async () => {
    const f = fakeDb(world()); const h = f.listenHandle({ lag: true });
    const live = open(f, h);
    await live.read("status", "picking");
    await f.db.ref("online_orders/1001").update({ note: "changed on the server" });
    const before = f.reads.exact;
    expect((await f.db.ref("online_orders/1001").get()).val().note).toBe("changed on the server");
    expect(f.reads.exact).toBe(before + 1);
    live.close();
  });

  describe("transaction — maintainOrder's commit from the held copy", () => {
    it("an order on no held list: null, the caller runs its ordinary transaction", async () => {
      const f = fakeDb(world()); const h = f.listenHandle();
      const live = open(f, h);
      await live.read("status", "picking");
      expect(await live.transaction("1002", (cur) => cur)).toBeNull();
      expect(live.holds("1001")).toBe(true);
      expect(live.holds("1002")).toBe(false);
      live.close();
    });

    it("a decline on the copy is LOCAL (no server check, nothing downloaded) and says so", async () => {
      const f = fakeDb(world()); const h = f.listenHandle();
      const live = open(f, h);
      await live.read("status", "picking");
      const cold = f.reads.coldTxn;
      const res = await live.transaction("1001", () => undefined);
      expect(res).toMatchObject({ committed: false, local: true });
      expect(res.snapshot.val().status).toBe("picking");
      expect(f.reads.coldTxn).toBe(cold);
      expect(live.stats()).toMatchObject({ liveTxn: 1, localDeclines: 1 });
      live.close();
    });

    it("a local decline on a copy that is BEHIND hands back the old value — which is why it is flagged", async () => {
      const f = fakeDb(world()); const h = f.listenHandle({ lag: true });
      const live = open(f, h);
      await live.read("status", "picking");
      await f.db.ref("online_orders/1001").update({ status: "needs_attention" });
      const res = await live.transaction("1001", (cur) => (cur.status === "picking" ? undefined : { ...cur, seen: true }));
      expect(res.local).toBe(true);
      expect(res.snapshot.val().status).toBe("picking"); // not the server's value
      expect(f.read("online_orders/1001/status")).toBe("needs_attention");
      live.close();
    });

    it("a write built on a copy that is behind is refused by the server and run again on the server's value", async () => {
      const f = fakeDb(world()); const h = f.listenHandle({ lag: true });
      const live = open(f, h);
      await live.read("status", "picking");
      await f.db.ref("online_orders/1001").update({ lines: [{ pid: "TEE", qty: 3 }] }); // another writer
      const seen = [];
      const res = await live.transaction("1001", (cur) => { seen.push(cur.lines[0].qty); return { ...cur, stamped: true }; });
      expect(seen).toEqual([1, 3]); // the copy first, then the server's value
      expect(res).toMatchObject({ committed: true, local: false });
      expect(f.read("online_orders/1001")).toMatchObject({ stamped: true, lines: [{ pid: "TEE", qty: 3 }] });
      expect(h.stats.reruns).toBe(1);
      live.close();
    });

    it("a write that the server's value turns into a decline is NOT local: the server answered", async () => {
      const f = fakeDb(world()); const h = f.listenHandle({ lag: true });
      const live = open(f, h);
      await live.read("status", "picking");
      await f.db.ref("online_orders/1001").update({ status: "packed" });
      const res = await live.transaction("1001", (cur) => (cur.status === "packed" ? undefined : { ...cur, stamped: true }));
      expect(res).toMatchObject({ committed: false, local: false });
      expect(res.snapshot.val().status).toBe("packed");
      expect(f.read("online_orders/1001/stamped")).toBeNull();
      live.close();
    });
  });

  it("NO INDEX, NO LISTENER: a missing index throws the server's error and never listens to the whole node", async () => {
    const f = fakeDb(world(), { missingIndexes: ["fulfilState"] }); const h = f.listenHandle();
    const live = open(f, h);
    await expect(live.read("fulfilState", "pending")).rejects.toThrow(/index not defined/i);
    await expect(live.read("fulfilState", "courier_failed")).rejects.toThrow(/index not defined/i);
    expect(h.stats.listens).toBe(0);
    expect(h.stats.wholeNodeListens).toBe(0);
    expect(Object.keys(await live.read("status", "ready"))).toEqual(["1002"]); // an indexed child beside it works
    live.close();
  });

  it("close lets every listener go; reads after it are plain queries and nothing is held", async () => {
    const f = fakeDb(world()); const h = f.listenHandle();
    const live = open(f, h);
    await live.read("status", "picking");
    await live.read("status", "ready");
    expect(h.listening).toBe(2);
    live.close();
    expect(h.listening).toBe(0);
    expect(live.holds("1001")).toBe(false);
    expect(await live.transaction("1001", (cur) => cur)).toBeNull();
    const q = f.reads.queries;
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(f.reads.queries).toBe(q + 1);
  });

  it("a dropped connection lets the copies go for the rest of the tick", async () => {
    const f = fakeDb(world()); const h = f.listenHandle();
    const logs = [];
    const live = open(f, h, { log: (l) => logs.push(l) });
    await live.read("status", "picking");
    h.setConnected(true);
    h.setConnected(false);
    expect(live.stats().suspended).toMatch(/connection/);
    expect(logs.join("\n")).toMatch(/let go/);
    expect(h.listening).toBe(0);
    expect(await live.transaction("1001", (cur) => cur)).toBeNull();
    const q = f.reads.queries;
    expect(Object.keys(await live.read("status", "ready"))).toEqual(["1002"]);
    expect(f.reads.queries).toBe(q + 1);
    live.close();
  });

  it("a listener that never answers: the plain query, and that list is NOT waited for again this tick", async () => {
    const f = fakeDb(world()); const h = f.listenHandle({ mute: true });
    const logs = [];
    const live = open(f, h, { readyMs: 30, log: (l) => logs.push(l) });
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(logs.join("\n")).toMatch(/rest of this tick/);
    expect(h.stats.listens).toBe(1);
    const t = Date.now();
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(Date.now() - t).toBeLessThan(25);  // no second wait
    expect(h.stats.listens).toBe(1);          // no second listener
    expect(live.stats().failed).toBe(1);
    live.close();
  });

  it("a listener the server CANCELS after it answered: its copy is let go and the list is plain from then on", async () => {
    const f = fakeDb(world()); const h = f.listenHandle();
    const live = open(f, h);
    await live.read("status", "picking");
    expect(live.holds("1001")).toBe(true);
    h.cancel();
    expect(live.holds("1001")).toBe(false);
    expect(await live.transaction("1001", (cur) => cur)).toBeNull();
    expect(Object.keys(await live.read("status", "picking"))).toEqual(["1001"]);
    expect(h.stats.listens).toBe(1);
    live.close();
  });

  it("switched off, or with no handle of its own, it is the plain query and holds nothing", async () => {
    const f = fakeDb(world()); const h = f.listenHandle();
    const off = open(f, h, { enabled: false });
    expect(Object.keys(await off.read("status", "picking"))).toEqual(["1001"]);
    expect(h.stats.listens).toBe(0);
    // The lists must never share the ordinary handle: a listener there would answer get() from its copy.
    const same = openLiveQueries(f.db, PATH, { plainDb: f.db, enabled: true });
    expect(Object.keys(await same.read("status", "ready"))).toEqual(["1002"]);
    expect(same.holds("1002")).toBe(false);
  });
});

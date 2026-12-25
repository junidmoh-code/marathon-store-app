import { describe, it, expect } from "vitest";
import { fakeDb } from "./fakeDb.testutil.mjs";
import { probeOrder, probeOrders, readOnlyDb, PROBE_WIDTH } from "./quietProbe.mjs";

const ctxOf = (f, over = {}) => ({ db: f.db, now: 1, touched: new Set(), summary: { kept: 0, errors: [], missingIndex: new Set() }, log: () => { throw new Error("the live log was used"); }, ...over });
const keepWith = (step) => async (ctx, order) => { try { await step(ctx, order); ctx.summary.kept++; } catch (e) { ctx.summary.errors.push(String(e.message)); } };

describe("the read-only look at an open order", () => {
  it("a step that only reads is quiet, and its log lines and touched orders are handed back, not used", async () => {
    const f = fakeDb({ a: { b: 1 } });
    const r = await probeOrder(ctxOf(f), { id: 1 }, keepWith(async (ctx) => { expect(await ctx.get("a/b")).toBe(1); ctx.touched.add("9"); ctx.log("seen"); }));
    expect([...r.touched]).toEqual(["9"]);
    expect(r.logs).toEqual(["seen"]);
    expect(f.writes).toEqual([]);
  });

  it("every kind of write makes it not quiet and reaches nothing, even when the step swallows the refusal", async () => {
    const kinds = {
      set: (r) => r.set(1), update: (r) => r.update({ x: 1 }), remove: (r) => r.remove(), push: (r) => r.push({ x: 1 }).key,
      transaction: (r) => r.transaction(() => 2), somethingNew: (r) => r.somethingNew(),
    };
    for (const [kind, act] of Object.entries(kinds)) {
      const f = fakeDb({ a: 1 });
      const swallow = async (ctx) => { try { await act(ctx.db.ref("a")); } catch { /* best effort */ } };
      expect([kind, await probeOrder(ctxOf(f), {}, keepWith(swallow))]).toEqual([kind, null]);
      expect(f.writes).toEqual([]);
    }
  });

  it("a declined transaction is no write; the value it hands back is the server's", async () => {
    const f = fakeDb({ a: { n: 1 } });
    let got = null;
    const r = await probeOrder(ctxOf(f), {}, keepWith(async (ctx) => { got = await ctx.db.ref("a").transaction((cur) => (cur == null ? null : undefined)); }));
    expect(r).not.toBeNull();
    expect(got.committed).toBe(false);
    expect(got.snapshot.val()).toEqual({ n: 1 });
  });

  it("an email, a WhatsApp, Shopify or the courier is never reached; an absent sender stays absent", async () => {
    for (const k of ["send", "sendRefundFailed", "sendStop", "whatsappJunid", "graphql"]) {
      let used = 0;
      const ctx = ctxOf(fakeDb(), { [k]: async () => { used++; } });
      expect([k, await probeOrder(ctx, {}, keepWith(async (c) => { try { await c[k]({}); } catch { /* swallowed */ } }))]).toEqual([k, null]);
      expect(used).toBe(0);
    }
    expect(await probeOrder(ctxOf(fakeDb(), { send: null }), {}, keepWith(async (c) => { expect(c.send).toBeNull(); }))).not.toBeNull();
    expect(await probeOrder(ctxOf(fakeDb()), {}, keepWith(async (c) => { try { await c.courier.createShipment({}); } catch { /* swallowed */ } }))).toBeNull();
  });

  it("a failed read, a noted error and a step that did not finish are all not quiet", async () => {
    const f = fakeDb();
    const broken = { ref: () => ({ get: async () => { throw new Error("socket gone"); } }) };
    expect(await probeOrder(ctxOf(f, { db: broken }), {}, keepWith((c) => c.get("a")))).toBeNull();
    expect(await probeOrder(ctxOf(f, { db: broken }), {}, keepWith(async (c) => { try { await c.get("a"); } catch { /* goes on without it */ } }))).toBeNull();
    expect(await probeOrder(ctxOf(f), {}, async (c) => { c.summary.kept++; c.summary.errors.push("line 1"); })).toBeNull();
    expect(await probeOrder(ctxOf(f), {}, async () => {})).toBeNull();
  });

  it("the order given is a copy, settings are read once, and no more than PROBE_WIDTH run side by side", async () => {
    const f = fakeDb({ config: { x: 5 } });
    let settings = 0, running = 0, most = 0;
    const db = { ref: (p) => { const r = f.db.ref(p); return { ...r, get: () => { if (p === "config/x") settings++; return r.get(); } }; } };
    const entries = Array.from({ length: 80 }, (_, i) => [`o${i}`, { n: i }]);
    const out = await probeOrders(ctxOf(f, { db }), entries, async (c, id, o) => {
      most = Math.max(most, ++running);
      expect(await c.get("config/x")).toBe(5);
      o.n = "changed";
      await new Promise((r) => setTimeout(r, 1));
      running--; c.summary.kept++;
    }, { shared: { config: new Map(), feed: new Map() } });
    expect(out.size).toBe(80);
    expect(entries.every(([, o], i) => o.n === i)).toBe(true);
    expect(settings).toBe(1);
    expect(most).toBe(PROBE_WIDTH);
  });

  it("a setting that failed to read is asked for again", async () => {
    let n = 0;
    const db = readOnlyDb({ ref: () => ({ get: async () => { if (!n++) throw new Error("once"); return { val: () => 7 }; } }) }, () => { throw new Error("write"); });
    await expect(db.ref("config/a").get()).rejects.toThrow("once");
    expect((await db.ref("config/a").get()).val()).toBe(7);
  });
});

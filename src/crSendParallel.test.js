// S25-FASTSAVE (Junid 5 Dec 2026): Hub 2's Shop Refill Send runs its sizes side
// by side. fulfillCRBatch lives inside WarehouseView (src/App.jsx), so this test
// lifts the REAL function source out of App.jsx and runs it against stub
// writers: what each line writes is unchanged, different sizes overlap, two
// lines of the same size still run one after the other, a deactivated product
// goes one line at a time, and one line's throw no longer stops the others.
import { appSource } from "./testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { runPerCell } from "./utils/perCellParallel.js";
import { stockSizeKey } from "./utils/sizeKey.js";

const APP = appSource();
const start = APP.indexOf("  const fulfillCRBatch = async (batch, plan) => {");
const end = APP.indexOf("  // Undo a resolved batch", start);
if (start < 0 || end < 0) throw new Error("fulfillCRBatch markers not found in App.jsx");
// The production leg wrapper, lifted the same way (it turns a throw into a failed leg).
const LEG_SRC = APP.slice(APP.indexOf("async function runCRLeg(fn) {"), APP.indexOf("\n}\n", APP.indexOf("async function runCRLeg(fn) {")) + 2);
// eslint-disable-next-line no-new-func
const runCRLeg = new Function(`${LEG_SRC}; return runCRLeg;`)();
const SETTLE_SRC = APP.slice(APP.indexOf("const ORDER_SETTLE_MS"), APP.indexOf("async function runCRLeg(fn) {"));
// eslint-disable-next-line no-new-func
const settleOrderWrite = new Function(`${SETTLE_SRC}; return settleOrderWrite;`)();
const SRC = APP.slice(start, end).replace(/^\s*const fulfillCRBatch = /, "").trim().replace(/;$/, "");

function build({ products = [{ id: "tee" }], hub = { M: { qty: 5 }, L: { qty: 5 } }, legDelay = 50, throwOn = null, liveQty = {}, orderThrows = null, paused = false } = {}) {
  const log = [];
  let live = 0, peak = 0;
  const leg = (kind) => async (a) => {
    live++; peak = Math.max(peak, live); log.push(`start ${kind} ${a.size} ${a.orderId}`);
    await new Promise((r) => setTimeout(r, legDelay));
    live--; log.push(`end ${kind} ${a.size} ${a.orderId}`);
    if (throwOn === a.orderId) throw new Error("boom");
    return { ok: true, args: a };
  };
  const calls = { refill: [], uncounted: [], orders: [] };
  const deps = {
    thisDevicePaused: async () => paused, PAUSED_MESSAGE: "paused",
    serverNowIso: () => "2026-12-06T08:00:00.000Z",
    get: async (p) => ({ val: () => { const m = /^orders\/(.+)\/qty$/.exec(p); return m && liveQty[m[1]] != null ? liveQty[m[1]] : null; } }), ref: (_d, p) => p, database: {},
    whNet: {}, fallbackHub: () => "hub2", crHubCells: { tee: hub },
    runCRLeg, settleOrderWrite,
    fireCRRefill: async (a) => { calls.refill.push(a); return leg("cr")(a); },
    fireCRUncounted: async (a) => { calls.uncounted.push(a); return leg("unc")(a); },
    crActorRole: "warehouse", crLineCreatedAt: (it) => it.createdAt,
    updateOrder: async (id, patch) => { if (orderThrows === id) throw new Error("order write failed"); calls.orders.push([id, patch]); },
    logInsight: () => {}, formatSize: (s) => s, HUB_LABELS: { hub2: "Hub 2" },
    countReject: () => ({ deviceId: "d1", atMs: 1, uid: "u1" }), auth: { currentUser: { uid: "u1" } },
    selectedHub: "hub2", products, runPerCell, stockSizeKey,
  };
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  const fn = new Function(...names, `return (${SRC});`)(...names.map((n) => deps[n]));
  return { fn, log, calls, peak: () => peak };
}
const batch = (items) => ({ productId: "tee", productName: "Tee", destShop: "pe", items });
const line = (orderId, size, qty = 1) => ({ orderId, size, qty, gen: 0, createdAt: "2026-12-05" });

describe("Shop Refill Send — sizes side by side, writes unchanged", () => {
  it("sizes overlap; each line writes exactly what it did before", async () => {
    const t = build();
    const res = await t.fn(batch([line("o1", "M", 2), line("o2", "L", 1)]), { qtys: { o1: 2, o2: 1 }, rejects: {} });
    expect(res).toEqual({ ok: 2, fail: 0, errors: [] });
    expect(t.peak(), "M and L on the wire together").toBe(2);
    expect(t.calls.refill.map((a) => [a.size, a.qty, a.from, a.store, a.orderId, a.gen])).toEqual([["M", 2, "hub2", "pe", "o1", 0], ["L", 1, "hub2", "pe", "o2", 0]]);
    expect(t.calls.orders.map(([id, p]) => [id, p.clothingRefillStatus, p.clothingRefilledQty])).toEqual([["o1", "available", 2], ["o2", "available", 1]]);
  });

  it("two lines of the SAME size never overlap (they plan from one hub count)", async () => {
    const t = build();
    await t.fn(batch([line("o1", "M"), line("o2", "M"), line("o3", "L")]), { qtys: { o1: 1, o2: 1, o3: 1 }, rejects: {} });
    const i = (s) => t.log.indexOf(s);
    for (const e of ["start cr M o1", "end cr M o1", "start cr M o2", "start cr L o3"]) expect(i(e), e).toBeGreaterThan(-1);
    expect(i("end cr M o1")).toBeLessThan(i("start cr M o2"));
    expect(i("start cr L o3")).toBeLessThan(i("end cr M o1"));   // L did not wait for M
  });

  it("a deactivated product goes one line at a time (reactivated once, as before)", async () => {
    const t = build({ products: [{ id: "tee", deactivated: true }] });
    await t.fn(batch([line("o1", "M"), line("o2", "L")]), { qtys: { o1: 1, o2: 1 }, rejects: {} });
    expect(t.peak()).toBe(1);
  });

  it("over the hub count: counted leg + uncounted overage, as before", async () => {
    const t = build({ hub: { M: { qty: 1 } } });
    const res = await t.fn(batch([line("o1", "M", 3)]), { qtys: { o1: 3 }, rejects: {} });
    expect(res.ok).toBe(1);
    expect(t.calls.refill[0].qty).toBe(1);
    expect(t.calls.uncounted[0].qty).toBe(2);
    expect(t.calls.orders[0][1]).toMatchObject({ clothingRefilledCountedQty: 1, clothingRefilledUncountedQty: 2 });
  });

  it("a failed leg (production wrapper): that line keeps its retry plan, the other line completes", async () => {
    const t = build({ throwOn: "o1" });
    const res = await t.fn(batch([line("o1", "M"), line("o2", "L")]), { qtys: { o1: 1, o2: 1 }, rejects: {} });
    expect(res).toMatchObject({ ok: 1, fail: 1 });
    expect(res.errors).toEqual(["M: network error"]);
    const byId = Object.fromEntries(t.calls.orders.map(([id, p]) => [id, p]));
    expect(byId.o1).toMatchObject({ clothingPlanGen: 0, clothingPlanCountedQty: 1, clothingPlanUncountedQty: 0 });
    expect(byId.o2.clothingRefillStatus).toBe("available");
  });

  it("the re-send reuses the locked plan and the same movement key (line + date + gen), so stock cannot move twice", async () => {
    const t = build({ throwOn: "o1", hub: { M: { qty: 1 } } });
    await t.fn(batch([line("o1", "M", 3)]), { qtys: { o1: 3 }, rejects: {} });
    const plan = t.calls.orders.at(-1)[1];
    // the hub count changed meanwhile — the retry must NOT re-split from it
    const t2 = build({ hub: { M: { qty: 0 } } });
    const locked = { ...line("o1", "M", 3), planGen: plan.clothingPlanGen, planCountedQty: plan.clothingPlanCountedQty, planUncountedQty: plan.clothingPlanUncountedQty };
    await t2.fn(batch([locked]), { qtys: { o1: 99 }, rejects: {} });
    const key = (a) => [a.orderId, a.createdAt, a.gen, a.qty];
    expect(t2.calls.refill.map(key)).toEqual(t.calls.refill.map(key));
    expect(t2.calls.uncounted.map(key)).toEqual(t.calls.uncounted.map(key));
  });

  it("a worker exception outside the leg wrapper (scheduler catch) is reported for that line only", async () => {
    const t = build({ orderThrows: "o1" });
    const res = await t.fn(batch([line("o1", "M"), line("o2", "L")]), { qtys: { o1: 1, o2: 1 }, rejects: {} });
    expect(res).toMatchObject({ ok: 1, fail: 1 });
    expect(res.errors).toEqual(["M: order write failed — retry"]);
  });

  it("a paused phone sends nothing and rejects nothing", async () => {
    const t = build({ paused: true });
    const res = await t.fn(batch([line("o1", "M"), line("o2", "L")]), { qtys: { o1: 1, o2: 0 }, rejects: { o2: true } });
    expect(res).toEqual({ ok: 0, fail: 2, errors: ["paused"] });
    expect(t.calls.refill).toHaveLength(0);
    expect(t.calls.uncounted).toHaveLength(0);
    expect(t.calls.orders).toHaveLength(0);
  });

  it("an unloaded product (state unknown) goes one line at a time", async () => {
    const t = build({ products: [] });
    await t.fn(batch([line("o1", "M"), line("o2", "L")]), { qtys: { o1: 1, o2: 1 }, rejects: {} });
    expect(t.peak()).toBe(1);
  });

  it("the reject's order write is awaited (the reload hold covers it), but never longer than 8 s", async () => {
    let resolveWrite;
    const pending = new Promise((r) => { resolveWrite = r; });
    const res = await Promise.race([settleOrderWrite(pending).then(() => "settled"), new Promise((r) => setTimeout(() => r("waiting"), 30))]);
    expect(res).toBe("waiting");
    resolveWrite();
    expect(await settleOrderWrite(pending)).toBe(undefined);
    expect(SRC).toMatch(/await settleOrderWrite\(updateOrder\(it\.orderId, \{ clothingRefillStatus: "rejected"/);
    expect(SRC).toMatch(/await settleOrderWrite\(updateOrder\(it\.orderId, \{ clothingPlanGen/);
    expect(APP).toMatch(/const ORDER_SETTLE_MS = 8000;/);
  });

  it("resolved lines are skipped; a reject is still a flag-only write", async () => {
    const t = build();
    const res = await t.fn(batch([{ ...line("o1", "M"), status: "available" }, line("o2", "L")]), { qtys: { o2: 0 }, rejects: { o2: true } });
    expect(res).toEqual({ ok: 1, fail: 0, errors: [] });
    expect(t.calls.refill).toHaveLength(0);
    expect(t.calls.orders[0][1].clothingRefillStatus).toBe("rejected");
  });

  it("stale-qty clamp: a request resized since the card was drawn sends only what it now asks", async () => {
    const t = build({ liveQty: { o1: 1, o2: 0 } });
    const res = await t.fn(batch([line("o1", "M", 3), line("o2", "L", 2)]), { qtys: { o1: 3, o2: 2 }, rejects: {} });
    expect(t.calls.refill.map((a) => [a.orderId, a.qty])).toEqual([["o1", 1]]);
    expect(res.errors).toEqual(["L: request was resized to 0 — refresh"]);
  });

  it("the card holds the automatic reload while it sends", () => {
    const card = APP.slice(APP.indexOf("function CRFulfillCard("), APP.indexOf("function CRFulfillCard(") + 6000);
    expect(card).toMatch(/noteCrSend\(\+1\);[\s\S]*await onFulfill\(batch, plan\)[\s\S]*finally \{\s*noteCrSend\(-1\);/);
  });
});

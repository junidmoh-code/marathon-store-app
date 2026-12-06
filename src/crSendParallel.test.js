// S25-FASTSAVE (Junid 5 Dec 2026): Hub 2's Shop Refill Send runs its sizes side
// by side. fulfillCRBatch lives inside WarehouseView (src/App.jsx), so this test
// lifts the REAL function source out of App.jsx and runs it against stub
// writers: what each line writes is unchanged, different sizes overlap, two
// lines of the same size still run one after the other, a deactivated product
// goes one line at a time, and one line's throw no longer stops the others.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { runPerCell } from "./utils/perCellParallel.js";
import { stockSizeKey } from "./utils/sizeKey.js";

const APP = readFileSync(new URL("./App.jsx", import.meta.url), "utf8");
const start = APP.indexOf("  const fulfillCRBatch = async (batch, plan) => {");
const end = APP.indexOf("  // Undo a resolved batch", start);
if (start < 0 || end < 0) throw new Error("fulfillCRBatch markers not found in App.jsx");
const SRC = APP.slice(start, end).replace(/^\s*const fulfillCRBatch = /, "").trim().replace(/;$/, "");

function build({ products = [{ id: "tee" }], hub = { M: { qty: 5 }, L: { qty: 5 } }, legDelay = 50, throwOn = null, liveQty = {}, orderThrows = null } = {}) {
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
    thisDevicePaused: async () => false, PAUSED_MESSAGE: "paused",
    serverNowIso: () => "2026-12-06T08:00:00.000Z",
    get: async (p) => ({ val: () => { const m = /^orders\/(.+)\/qty$/.exec(p); return m && liveQty[m[1]] != null ? liveQty[m[1]] : null; } }), ref: (_d, p) => p, database: {},
    whNet: {}, fallbackHub: () => "hub2", crHubCells: { tee: hub },
    runCRLeg: (fn) => fn(),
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

  it("one line throwing no longer stops the others; it is reported for a re-send", async () => {
    const t = build({ throwOn: "o1" });
    const res = await t.fn(batch([line("o1", "M"), line("o2", "L")]), { qtys: { o1: 1, o2: 1 }, rejects: {} });
    expect(res.ok).toBe(1);
    expect(res.fail).toBe(1);
    expect(res.errors[0]).toMatch(/^M: boom — retry$/);
    expect(t.calls.orders.map(([id]) => id)).toEqual(["o2"]);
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

  it("stock moved but the order write threw: that line is reported for a re-send (same movement id, stock will not move twice)", async () => {
    const t = build({ orderThrows: "o1" });
    const res = await t.fn(batch([line("o1", "M"), line("o2", "L")]), { qtys: { o1: 1, o2: 1 }, rejects: {} });
    expect(t.calls.refill.map((a) => a.orderId).sort()).toEqual(["o1", "o2"]);
    expect(res).toMatchObject({ ok: 1, fail: 1 });
    expect(res.errors).toEqual(["M: order write failed — retry"]);
  });

  it("the card holds the automatic reload while it sends", () => {
    const card = APP.slice(APP.indexOf("function CRFulfillCard("), APP.indexOf("function CRFulfillCard(") + 6000);
    expect(card).toMatch(/noteCrSend\(\+1\);[\s\S]*await onFulfill\(batch, plan\)[\s\S]*finally \{\s*noteCrSend\(-1\);/);
  });
});

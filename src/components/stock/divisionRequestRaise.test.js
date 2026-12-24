// S78: two phones tapping "Not on the wall" for one shoe in one division raise ONE request.
import { describe, it, expect, vi } from "vitest";

const DB = {};
const parts = (p) => p.split("/").filter(Boolean);
const getv = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), DB) ?? null;
const setv = (p, v) => { const ks = parts(p); let o = DB; for (const k of ks.slice(0, -1)) o = o[k] ??= {}; if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = JSON.parse(JSON.stringify(v)); };
vi.mock("firebase/database", () => ({
  ref: (_d, p) => ({ p }),
  get: async (r) => ({ val: () => getv(r.p) }),
  set: async (r, v) => setv(r.p, v),
  update: async (r, v) => setv(r.p, { ...(getv(r.p) || {}), ...v }),
  runTransaction: async (r, fn) => { const nv = fn(getv(r.p)); if (nv === undefined) return { committed: false }; setv(r.p, nv); return { committed: true }; },
}));
vi.mock("../../firebase", () => ({ database: {}, auth: { currentUser: { uid: "u1", email: "x@y" } } }));
vi.mock("../../utils/orderCounter", () => { let n = 0; return { getNextOrderNumber: async () => String(++n).padStart(3, "0") }; });
vi.mock("../../device/deviceStamp", () => ({ stampRecord: (o) => o }));
vi.mock("./displayRowStore", () => ({ readRowsNow: async () => ({ ok: true, rows: {} }), closeDisplayRow: async () => ({ ok: true }) }));
vi.mock("./displaySlots", () => ({ clearDisplaySlot: async () => ({ ok: true }) }));

const { raiseDivisionDisplayRequest } = await import("./displayRequestStore.js");

const division = { n: 2, key: "division_2", label: "Marathon", shops: ["marathon-pe", "trophy"] };
const product = { id: "p1", name: "Shoe" };
const hubData = { hub1: { ready: true, cells: { p1: { 8: { qty: 2 } } }, promised: {} }, hub2: { ready: true, cells: {}, promised: {} } };

describe("raiseDivisionDisplayRequest", () => {
  it("two phones at once raise ONE request, with no shop named", async () => {
    const [a, b] = await Promise.all([
      raiseDivisionDisplayRequest({ orders: [], division, product, hubData }),
      raiseDivisionDisplayRequest({ orders: [], division, product, hubData }),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const orders = Object.values(DB.orders || {});
    expect(orders).toHaveLength(1);
    expect(orders[0].destShop).toBeNull();
    expect(orders[0].displayDivision).toBe(2);
    expect(orders[0].customerName).toBe("Display refill");
    expect(DB.settings.displayRows_meta.requestLocks.division_2.p1.orderId).toBe(orders[0].id);
  });
  it("an open request from the OTHER shop blocks a second", async () => {
    const open = { id: "500", productId: "p1", requestDisplayPartner: true, status: "display_request", destShop: "trophy", displayRefillScheduledAt: "2026-12-15T08:00:00Z" };
    const r = await raiseDivisionDisplayRequest({ orders: [open], division: { ...division, n: 2 }, product: { id: "p9", name: "Other" }, hubData: { ...hubData, hub1: { ready: true, cells: { p9: { 8: { qty: 1 } } }, promised: {} } } });
    expect(r.ok).toBe(true);                       // a different shoe is fine
    const r2 = await raiseDivisionDisplayRequest({ orders: [open], division, product, hubData });
    expect(r2.already).toBe(true);
    expect(r2.orderId).toBe("500");
  });
});

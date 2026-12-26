// New Arrivals' stock numbers across a screen switch (S161 round three): 140 reads on every return, now none for three
// minutes. Kept for one person only.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
const gets = []; let signIn;
vi.mock("firebase/database", () => ({
  ref: (_d, p) => p, query: (p) => p, orderByKey: () => 0, limitToFirst: () => 0,
  get: async (p) => { gets.push(p); return { val: () => (p === "locations" ? { hub1: 1, in_transit: 1 } : p.startsWith("stock/") ? { 7: { qty: 3 } } : ["7"]) }; },
}));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { signIn = cb; cb({ uid: "u1" }); return () => {}; } }));
vi.mock("../../firebase", () => ({ functions: {}, auth: {}, app: { options: {} }, database: {} }));
vi.mock("../../utils/callable.js", () => ({ httpsCallable: () => async () => ({ data: {} }) }));
vi.mock("./photoStore", () => ({ createPhotoStore: () => ({}) }));
vi.mock("../newArrivals/studioStream", () => ({ streamCallable: () => () => {} }));
vi.mock("../../utils/photoStagesApi", () => ({ photoStagesApi: {} }));
vi.mock("../../utils/concretePlateStatus", () => ({ concretePlateStatus: () => {} }));
const { blackFridayApi: api } = await import("./blackFridayApi.js");
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("the stock numbers", () => {
  it("are kept across a visit, read again when old (the old one stays meanwhile), and dropped for the next person", async () => {
    expect(api.totalsStore().get("p1")).toBe(undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(api.totalsStore().get("p1")).toBe(3);
    expect(gets).toEqual(["locations", "products/p1/sizes", "stock/hub1/p1"]);   // In Transit never counts: not read
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(api.totalsStore().get("p1")).toBe(3);
    await vi.advanceTimersByTimeAsync(100);
    expect(gets).toHaveLength(5);
    signIn({ uid: "u2" });
    expect(api.totalsStore().get("p1")).toBe(undefined);
    await vi.advanceTimersByTimeAsync(100);
  });
});

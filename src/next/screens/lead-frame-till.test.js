// How many orders the note counts, beside today's own hand-off on the same waiting list.
import { describe, expect, it, vi } from "vitest";
import { PAIRING_KEY, createHandoff } from "../../btHandoff/handoff.js";
import { QUEUE_KEY } from "../../btHandoff/queue.js";
import { tillWaiting } from "./lead-frame-till";

const NOW = Date.parse("2026-12-24T08:00:00Z"), SEC = 1000, HOUR = 3600 * SEC;
const entry = (id, age, shop = "trophy") => ({ key: `k${id}`, orderId: String(id), payload: { order: { destShop: shop } }, queuedAt: NOW - age, attempts: 0, lastError: null });
const code = "A".repeat(26);   // made up, of the length today's hand-off takes
/** today's hand-off and the list, on made-up storage */
function tablet(list, now = NOW) {
  const m = new Map([[PAIRING_KEY, JSON.stringify({ code, shop: "trophy", till: "Till 1" })], [QUEUE_KEY, JSON.stringify(list)]]);
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: vi.fn((k, v) => m.set(k, v)) };
  const s = createHandoff({ bluetooth: {}, storage, now: () => now, setTimer: () => 0, log: () => {} }).status();
  return { s, storage, w: tillWaiting(s, list, "trophy", now) };
}

describe("orders still waiting for the till", () => {
  it("none old: the same number and the same moment as today's status", () => {
    for (const [list, n, late] of [[[], 0, false], [[entry(1, 10 * SEC)], 1, false], [[entry(1, 50 * SEC)], 1, true], [[entry(1, 50 * SEC), entry(2, 5 * SEC)], 2, true], [[entry(1, 50 * SEC, "concrete")], 0, false]]) {
      const { s, w } = tablet(list); expect([s.enabled, s.pending, s.failing]).toEqual([true, n, late]); expect(w).toEqual({ n, show: late });
    }
  });
  it("older than 18 hours: today's app would drop it, so it is not counted, and it stays on the tablet", () => {
    const { s, w, storage } = tablet([entry(1, 19 * HOUR), entry(2, 2 * HOUR)]);
    expect(s.pending).toBe(2); expect(w).toEqual({ n: 1, show: true }); expect(storage.setItem).not.toHaveBeenCalled();
  });
  it("only old ones: nothing to say", () => { const { s, w } = tablet([entry(1, 19 * HOUR)]); expect(s.failing).toBe(true); expect(w).toEqual({ n: 0, show: false }); });
  it("an old one does not make a fresh one late", () => {
    const list = [entry(1, 19 * HOUR), entry(2, 10 * SEC)]; expect(tablet(list).w).toEqual({ n: 1, show: false }); expect(tablet(list, NOW + 40 * SEC).w).toEqual({ n: 1, show: true });
  });
  it("a refused pairing code is said whatever waits", () => { expect(tillWaiting({ enabled: true, needsRepair: true, failing: true, pending: 1 }, [entry(1, 19 * HOUR)], "trophy", NOW).show).toBe(true); });
  it("the storage is full: what is only in memory is said at once, as today", () => { expect(tillWaiting({ enabled: true, failing: true, pending: 2 }, [entry(1, 19 * HOUR)], "trophy", NOW)).toEqual({ n: 1, show: true }); });
});

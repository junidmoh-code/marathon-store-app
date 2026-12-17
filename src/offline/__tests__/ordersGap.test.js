// The orders gap reader (offline/ordersGap.js, S46): orders the mirror has not
// caught up with are read live and laid over the copy until its cursor passes them.
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { createOrdersGap, applyOrdersGap, GRACE_MS } from "../ordersGap";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function harness({ cursor = "c100", db = {} } = {}) {
  const state = { cursor, onRecord: null, after: null, reads: [], changes: 0 };
  const gap = createOrdersGap({
    subscribeChanges: (after, onRecord) => { state.after = after; state.onRecord = onRecord; return () => { state.onRecord = null; }; },
    readOrder: async (k) => { state.reads.push(k); return db[k] ?? null; },
    getCursor: async () => state.cursor,
    floorKey: () => "c000",
    onChange: () => { state.changes += 1; },
  });
  return { gap, state, db };
}
const settle = async (ms = GRACE_MS) => { await vi.advanceTimersByTimeAsync(ms); };

describe("orders gap", () => {
  test("starts after the mirror's cursor, not the floor, when the cursor is newer", async () => {
    const { gap, state } = harness();
    await gap.start();
    expect(state.after).toBe("c100");
  });

  test("a device closed for days starts at the floor, not at a cursor older than it", async () => {
    const { gap, state } = harness({ cursor: null });
    await gap.start();
    expect(state.after).toBe("c000");
  });

  test("an order placed while the copy is behind is read live and shown", async () => {
    const { gap, state } = harness({ db: { "050": { id: "050", status: "incoming" } } });
    await gap.start();
    state.onRecord("c101", { n: "orders", k: "050", t: 1 });
    state.onRecord("c102", { n: "stock", k: "hub1/x", t: 1 });   // other nodes are not read
    await settle();
    expect(state.reads).toEqual(["050"]);
    expect(gap.rows().get("050")).toEqual({ id: "050", status: "incoming" });
  });

  test("steady state: the mirror applied it within the grace, so nothing is read", async () => {
    const { gap, state } = harness({ db: { "050": { id: "050" } } });
    await gap.start();
    state.onRecord("c101", { n: "orders", k: "050", t: 1 });
    state.cursor = "c101";                     // the mirror caught up meanwhile
    await settle();
    expect(state.reads).toEqual([]);
    expect(gap.rows().size).toBe(0);
  });

  test("a row is dropped once the mirror's cursor passes its record", async () => {
    const { gap, state } = harness({ db: { "050": { id: "050" } } });
    await gap.start();
    state.onRecord("c101", { n: "orders", k: "050", t: 1 });
    await settle();
    expect(gap.rows().has("050")).toBe(true);
    state.cursor = "c105";
    await gap.cursorMoved();
    expect(gap.rows().has("050")).toBe(true);    // not in the same instant: the copy is re-read first
    await settle(2000);
    expect(gap.rows().has("050")).toBe(false);
  });

  test("a newer change to the same order is read again", async () => {
    const db = { "050": { id: "050", status: "incoming" } };
    const { gap, state } = harness({ db });
    await gap.start();
    state.onRecord("c101", { n: "orders", k: "050", t: 1 });
    await settle();
    db["050"] = { id: "050", status: "ready" };
    state.onRecord("c102", { n: "orders", k: "050", t: 2 });
    await settle();
    expect(gap.rows().get("050").status).toBe("ready");
  });

  test("a deleted order reads null and is removed from the copy", async () => {
    const { gap, state } = harness();
    await gap.start();
    state.onRecord("c101", { n: "orders", k: "050", t: 1 });
    await settle();
    expect(applyOrdersGap({ "050": { id: "050" }, "051": { id: "051" } }, gap.rows())).toEqual({ "051": { id: "051" } });
  });

  test("a failed read is retried, never shown as deleted", async () => {
    let fail = true;
    const state = { onRecord: null };
    const gap = createOrdersGap({
      subscribeChanges: (a, on) => { state.onRecord = on; return () => {}; },
      readOrder: async () => { if (fail) throw new Error("timeout"); return { id: "050" }; },
      getCursor: async () => "c100", floorKey: () => "c000",
    });
    await gap.start();
    state.onRecord("c101", { n: "orders", k: "050", t: 1 });
    await settle();
    expect(gap.rows().size).toBe(0);
    fail = false;
    await settle(10_000);                        // backed off, then retried
    expect(gap.rows().get("050")).toEqual({ id: "050" });
  });

  test("stop ends the stream and forgets everything", async () => {
    const { gap, state } = harness({ db: { "050": { id: "050" } } });
    await gap.start();
    state.onRecord("c101", { n: "orders", k: "050", t: 1 });
    await settle();
    gap.stop();
    expect(state.onRecord).toBeNull();
    expect(gap.rows().size).toBe(0);
  });

  test("nothing to lay over hands back the very same object", () => {
    const v = { a: 1 };
    expect(applyOrdersGap(v, new Map())).toBe(v);
  });
});

import { gapShouldRun } from "../useOrdersGap";
import { ACTIVE_IF_FEED_OLDER_MS } from "../ordersGap";
describe("the gap reader runs only while the mirror is behind", () => {
  const now = 10_000_000;
  test("mirror current: nothing runs", () => {
    expect(gapShouldRun({ at: now - 5_000, nowMs: now, running: false, busy: false })).toBe(false);
  });
  test("no feed read yet this session (morning open): runs", () => {
    expect(gapShouldRun({ at: null, nowMs: now, running: false, busy: false })).toBe(true);
  });
  test("feed older than the limit: runs", () => {
    expect(gapShouldRun({ at: now - ACTIVE_IF_FEED_OLDER_MS - 1, nowMs: now, running: false, busy: false })).toBe(true);
  });
  test("caught up but still holding rows the copy has not taken over: keeps running", () => {
    expect(gapShouldRun({ at: now, nowMs: now, running: true, busy: true })).toBe(true);
  });
  test("caught up and holding nothing: stops", () => {
    expect(gapShouldRun({ at: now, nowMs: now, running: true, busy: false })).toBe(false);
  });
});
test("idle-suspended (nobody using the device): never runs", () => {
  expect(gapShouldRun({ at: null, nowMs: 1, running: true, busy: true, suspended: true })).toBe(false);
});

describe("bounded (architect review of #1156)", () => {
  test("a read that keeps failing backs off instead of retrying every 2.5 s", async () => {
    let reads = 0;
    const st = {};
    const gap = createOrdersGap({
      subscribeChanges: (a, on) => { st.on = on; return () => {}; },
      readOrder: async () => { reads += 1; throw new Error("refused"); },
      getCursor: async () => "c100", floorKey: () => "c000",
    });
    await gap.start();
    st.on("c101", { n: "orders", k: "050", t: 1 });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(reads).toBeLessThanOrEqual(10);       // ~5 tries + one a minute, not 120
    gap.stop();
  });
  test("never more than maxOrders held or waiting; the oldest is let go", async () => {
    const st = {};
    const gap = createOrdersGap({
      subscribeChanges: (a, on) => { st.on = on; return () => {}; },
      readOrder: async (k) => ({ id: k }),
      getCursor: async () => "c100", floorKey: () => "c000", maxOrders: 3,
    });
    await gap.start();
    for (let i = 1; i <= 5; i += 1) st.on(`c10${i}`, { n: "orders", k: `00${i}`, t: i });
    await settle();
    expect([...gap.rows().keys()].sort()).toEqual(["003", "004", "005"]);
  });
  test("at most `concurrency` reads in flight", async () => {
    let inFlight = 0; let peak = 0;
    const st = {};
    const gap = createOrdersGap({
      subscribeChanges: (a, on) => { st.on = on; return () => {}; },
      readOrder: async (k) => { inFlight += 1; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 10)); inFlight -= 1; return { id: k }; },
      getCursor: async () => "c100", floorKey: () => "c000", concurrency: 2,
    });
    await gap.start();
    for (let i = 1; i <= 6; i += 1) st.on(`c10${i}`, { n: "orders", k: `00${i}`, t: i });
    await settle(3000);
    expect(peak).toBe(2);
    expect(gap.rows().size).toBe(6);
  });
});

test("a flush that finds a covered row lets it go after the delay, and publishes", async () => {
  const st = { cursor: "c100" };
  let changes = 0;
  const gap = createOrdersGap({
    subscribeChanges: (a, on) => { st.on = on; return () => {}; },
    readOrder: async (k) => ({ id: k }),
    getCursor: async () => st.cursor, floorKey: () => "c000",
    onChange: () => { changes += 1; },
  });
  await gap.start();
  st.on("c101", { n: "orders", k: "050", t: 1 });
  await settle();
  expect(gap.rows().has("050")).toBe(true);
  st.cursor = "c101";                                  // the copy now has it
  st.on("c102", { n: "orders", k: "051", t: 2 });      // another flush runs
  await settle();
  expect(gap.rows().has("050")).toBe(true);           // not dropped in the same instant
  const before = changes;
  await settle(2000);
  expect(gap.rows().has("050")).toBe(false);          // let go after the delay…
  expect(changes).toBeGreaterThan(before);            // …and published
  gap.stop();
});

// S89 (17 Dec 2026): a phone far behind shows the top of the list right first.
describe("newest first", () => {
  test("the newest orders in the gap are read before the older ones", async () => {
    let onRec; const asked = []; const timers = [];
    const gap = createOrdersGap({
      subscribeChanges: (_a, cb) => { onRec = cb; return () => {}; },
      readOrder: async (k) => { asked.push(k); return { id: k }; },
      getCursor: async () => null, floorKey: () => "",
      setTimeoutFn: (fn) => { timers.push(fn); return timers.length; }, clearTimeoutFn: () => {},
      concurrency: 1,
    });
    await gap.start();
    for (const n of [101, 102, 320]) onRec(`-k${n}`, { n: "orders", k: String(n) });
    timers[0](); for (let i = 0; i < 30; i += 1) await Promise.resolve();
    expect(asked).toEqual(["320", "102", "101"]);
    gap.stop();
  });
});

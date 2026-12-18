import { describe, test, expect, vi } from "vitest";
vi.mock("../../firebase", () => ({ database: {} }));
vi.mock("firebase/database", () => ({ ref: vi.fn(), onValue: vi.fn(), query: vi.fn(), orderByKey: vi.fn(), startAt: vi.fn(), endAt: vi.fn(), goOffline: vi.fn(), goOnline: vi.fn() }));
import { windowForCounter, rowsFromSnapshot, watchdogShouldBounce, isRefused, WATCHDOG_MS } from "../newestOrdersWindow";
import { shouldBounceOnResume, bounceSocket, _resetBounceForTests, wireResumeReconnect, AWAY_MIN_MS, BOUNCE_EVERY_MS } from "../resumeReconnect";

describe("windowForCounter", () => {
  test.each([[1, ["001", "055"]], [25, ["001", "055"]], [26, ["001", "055"]], [50, ["001", "055"]], [51, ["026", "080"]], [594, ["551", "605"]], [999, ["951", "999"]]])("counter %i", (c, w) => {
    expect(windowForCounter(c)).toEqual(w);
  });
  test("stable within a block and always covers 25 back", () => {
    for (let c = 1; c <= 999; c++) {
      const [a, b] = windowForCounter(c).map(Number);
      expect(c).toBeLessThanOrEqual(b);
      expect(c - 25 < a ? a === 1 : true).toBe(true);
    }
  });
});

test("rowsFromSnapshot keeps only present rows", () => {
  expect([...rowsFromSnapshot({ "001": { id: 1 }, "002": null }).keys()]).toEqual(["001"]);
  expect(rowsFromSnapshot(null).size).toBe(0);
});

describe("watchdog", () => {
  const base = { openedAt: 1000, lastSnapAt: null, connected: true, visible: true };
  test("bounces after 20 s of silence", () => {
    expect(watchdogShouldBounce({ ...base, nowMs: 1000 + WATCHDOG_MS })).toBe(true);
    expect(watchdogShouldBounce({ ...base, nowMs: 1000 + WATCHDOG_MS - 1 })).toBe(false);
  });
  test("not when answered, hidden or disconnected", () => {
    const nowMs = 1000 + WATCHDOG_MS;
    expect(watchdogShouldBounce({ ...base, lastSnapAt: 1500, nowMs })).toBe(false);
    expect(watchdogShouldBounce({ ...base, visible: false, nowMs })).toBe(false);
    expect(watchdogShouldBounce({ ...base, connected: false, nowMs })).toBe(false);
  });
});

describe("resume reconnect", () => {
  test("decision", () => {
    const d = { awaySince: 0, nowMs: AWAY_MIN_MS, lastBounceAt: 0, suspended: false };
    expect(shouldBounceOnResume(d)).toBe(true);
    expect(shouldBounceOnResume({ ...d, nowMs: AWAY_MIN_MS - 1 })).toBe(false);
    expect(shouldBounceOnResume({ ...d, awaySince: null })).toBe(false);
    expect(shouldBounceOnResume({ ...d, suspended: true })).toBe(false);
    expect(shouldBounceOnResume({ ...d, lastBounceAt: AWAY_MIN_MS - 1 })).toBe(false);
  });
  test("bounce is debounced", () => {
    _resetBounceForTests();
    const io = { goOffline: vi.fn(), goOnline: vi.fn() };
    expect(bounceSocket(100000, io)).toBe(true);
    expect(bounceSocket(100000 + BOUNCE_EVERY_MS - 1, io)).toBe(false);
    expect(bounceSocket(100000 + BOUNCE_EVERY_MS, io)).toBe(true);
    expect(io.goOffline).toHaveBeenCalledTimes(2);
  });
  test("never bounces an idle-suspended line (its goOffline is on purpose)", () => {
    _resetBounceForTests();
    const io = { goOffline: vi.fn(), goOnline: vi.fn() };
    expect(bounceSocket(100000, io, () => true)).toBe(false);
    expect(io.goOffline).not.toHaveBeenCalled();
    expect(bounceSocket(100000, io, () => false)).toBe(true);
  });
  test("wiring: hidden 20 s then visible bounces and catches up once", () => {
    _resetBounceForTests();
    let t = 1_000_000;
    const handlers = {};
    const doc = { visibilityState: "visible", addEventListener: (e, f) => { handlers[e] = f; }, removeEventListener() {} };
    const win = { addEventListener: (e, f) => { handlers[e] = f; }, removeEventListener() {} };
    const bounce = vi.fn(() => true); const catchUp = vi.fn();
    wireResumeReconnect({ doc, win, now: () => t, bounce, catchUp, suspended: () => false });
    doc.visibilityState = "hidden"; handlers.visibilitychange();
    t += 20000; doc.visibilityState = "visible"; handlers.visibilitychange();
    expect(bounce).toHaveBeenCalledTimes(1); expect(catchUp).toHaveBeenCalledTimes(1);
    handlers.online();   // no absence recorded: nothing more
    expect(bounce).toHaveBeenCalledTimes(1);
  });
  test("an online event while still hidden keeps the absence; the real return bounces", () => {
    _resetBounceForTests();
    let t = 2_000_000;
    const handlers = {};
    const doc = { visibilityState: "visible", addEventListener: (e, f) => { handlers[e] = f; }, removeEventListener() {} };
    const win = { addEventListener: (e, f) => { handlers[e] = f; }, removeEventListener() {} };
    const bounce = vi.fn(() => true); const catchUp = vi.fn();
    wireResumeReconnect({ doc, win, now: () => t, bounce, catchUp, suspended: () => false });
    doc.visibilityState = "hidden"; handlers.visibilitychange();
    t += 5000; handlers.online();
    expect(bounce).not.toHaveBeenCalled();
    t += 15000; doc.visibilityState = "visible"; handlers.visibilitychange();
    expect(bounce).toHaveBeenCalledTimes(1);
  });
});

test("isRefused: a permission refusal is final, anything else is retried", () => {
  expect(isRefused({ code: "PERMISSION_DENIED" })).toBe(true);
  expect(isRefused({ message: "permission_denied at /orders" })).toBe(true);
  expect(isRefused({ code: "NETWORK_ERROR" })).toBe(false);
  expect(isRefused(null)).toBe(false);
});

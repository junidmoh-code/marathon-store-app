import { afterEach, describe, expect, it, vi } from "vitest";
import { doubleTap, watchDoubleTap } from "./doubletap";

const queue = { id: "queue" }, alert = { id: "alert", hold: true }, detail = { id: "detail" }, order1 = { id: "order 1" }, order2 = { id: "order 2" };
const on = (place, back) => ({ closest: (sel) => (sel === ".nx-back" ? (back ? {} : null) : sel === ".nx-hold" ? (place.hold ? place : null) : place) });
const tap = (place, x = 200, y = 400, more = {}) => ({ detail: 1, clientX: x, clientY: y, target: on(place), ...more });
/** [ms since the tap before it, the tap] */
const taps = (list) => { let t = 1000; const second = doubleTap(); return list.map(([wait, e]) => { t += wait; return second({ ...e, timeStamp: t }); }); };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("one double tap is one tap", () => {
  it("the second tap does not go through a window that closed, nor press one that just opened", () => {
    expect(taps([[0, tap(alert)], [120, tap(queue)]])).toEqual([false, true]);
    expect(taps([[0, tap(queue)], [250, tap(alert, 210, 390)]])).toEqual([false, true]);
    expect(taps([[0, tap(queue)], [200, tap(detail)]])).toEqual([false, true]);
  });
  it("nor the next order, which moved up under the finger", () => {
    expect(taps([[0, tap(order1)], [200, tap(order2)]])).toEqual([false, true]);
    expect(taps([[0, tap(order1)], [200, tap(order2, 200, 480)]])).toEqual([false, false]);   // meant: that one stood lower
  });
  it("also when a busy tablet hears it a second late", () => {
    vi.useFakeTimers(); const second = doubleTap();
    expect(second({ ...tap(alert), timeStamp: 1000 })).toBe(false); vi.advanceTimersByTime(1200);
    expect(second({ ...tap(queue), timeStamp: 1150 })).toBe(true);
  });
  it("a third one neither, but nobody is locked out by tapping on", () => {
    expect(taps([[0, tap(alert)], [150, tap(queue)], [150, tap(queue)], [200, tap(queue)]])).toEqual([false, true, true, false]);
  });
  it("a quick tap somewhere else, a later one, and two on the same thing work", () => {
    expect(taps([[0, tap(alert)], [150, tap(queue, 200, 520)]])).toEqual([false, false]);
    expect(taps([[0, tap(alert)], [450, tap(queue)]])).toEqual([false, false]);
    expect(taps([[0, tap(queue)], [100, tap(queue)]])).toEqual([false, false]);
  });
  it("keys, and Back twice, are left alone", () => {
    expect(taps([[0, tap(alert)], [50, tap(queue, 0, 0, { detail: 0 })]])).toEqual([false, false]);
    expect(taps([[0, tap(detail, 20, 60, { target: on(detail, true) })], [150, tap(queue, 20, 60, { target: on(queue, true) })]])).toEqual([false, false]);
  });
  it("Close twice on a full-screen window closes the window, and leaves the page's Back under it alone", () => {
    expect(taps([[0, tap(alert, 20, 60, { target: on(alert, true) })], [150, tap(queue, 20, 60, { target: on(queue, true) })]])).toEqual([false, true]);
  });
  it("it stops the tap before anything else hears it, and lets go when the app closes", () => {
    const heard = {}; vi.stubGlobal("window", { addEventListener: (n, f, c) => { heard[n] = [f, c]; }, removeEventListener: (n) => { delete heard[n]; } });
    const stop = watchDoubleTap(); const [f, capture] = heard.click; expect(capture).toBe(true);
    const ev = (e, timeStamp) => ({ ...e, timeStamp, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() }); const a = ev(tap(alert), 1000), b = ev(tap(queue), 1100); f(a); f(b);
    expect([a.stopImmediatePropagation, b.stopImmediatePropagation].map((x) => x.mock.calls.length)).toEqual([0, 1]);
    stop(); expect(heard.click).toBeUndefined();
  });
});

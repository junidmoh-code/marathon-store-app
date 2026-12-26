// No shop phone may be without the screens it works with every day (S161 round three, phase B). Each test takes a fresh
// module: the pass is one per app.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const tick = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const drawn = async () => {};
let m, on;
beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers(); on = {};
  vi.stubGlobal("window", { addEventListener: (e, f) => { (on[e] ||= []).push(f); } });
  m = await import("./lazyScreen.jsx");
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const fire = (e) => on[e].forEach((f) => f({ type: e }));
// screens whose files arrive when the test says so
const slow = (names) => Object.fromEntries(names.map((n) => {
  const s = { asked: 0 }; s.View = m.lazyScreen(() => { s.asked += 1; return new Promise((ok, no) => { s.arrive = async () => { ok({ default: () => <p>{`${n} is open`}</p> }); await tick(); }; s.fail = no; }); }, n);
  return [n, s];
}));
const never = () => new Promise(() => {});

describe("(a) the daily screens come straight after the first screen is drawn", () => {
  it("not before it is drawn; then two at a time, in order; no quiet moment, no products needed", async () => {
    const s = slow(["A", "B", "C", "D"]); let paint;
    m.setPreloadScreens(["A", "B", "C", "D"], ["A", "B", "C"]);
    const p = m.dailyPass({ drawn: () => new Promise((r) => { paint = r; }) });
    await tick(); expect([s.A.asked, s.B.asked]).toEqual([0, 0]);
    paint(); await tick(); expect([s.A.asked, s.B.asked, s.C.asked]).toEqual([1, 1, 0]);
    await s.B.arrive(); expect(s.C.asked).toBe(1);
    await s.A.arrive(); await s.C.arrive(); await p;
    expect(s.D.asked).toBe(0);                        // (b) not daily: left to the quiet pass
  });
  it("starts by itself in the app, within a second of being told who this is, while a finger is busy and the products are not there", async () => {
    const s = slow(["A", "B"]);
    m.schedulePreloadLazyScreens({ ready: never });
    m.setPreloadScreens(["A", "B"], ["A"]);
    fire("pointerdown"); await vi.advanceTimersByTimeAsync(900);
    expect([s.A.asked, s.B.asked]).toEqual([1, 0]);
  });
  it.each([["Data Saver", { saveData: true }], ["2G", { effectiveType: "2g" }], ["slow 2G", { effectiveType: "slow-2g" }]])("also on %s; the others still stay off it", async (_n, connection) => {
    vi.stubGlobal("navigator", { onLine: true, connection });
    const s = slow(["A", "B"]); m.setPreloadScreens(["A", "B"], ["A"]);
    const p = m.dailyPass({ drawn }); await tick(); await s.A.arrive(); await p;
    await m.backgroundPass({ quiet: async () => {} });
    expect([s.A.asked, s.B.asked]).toEqual([1, 0]);
  });
  it("the barcode reader last, for whoever has a screen that scans", async () => {
    const order = [], reader = vi.fn(async () => { order.push("reader"); return {}; });
    m.lazyScreen(async () => { order.push("A"); m.alsoPreload(reader); return { default: () => null }; }, "A");
    for (const n of ["B", "C"]) m.lazyScreen(async () => { order.push(n); return { default: () => null }; }, n);
    m.setPreloadScreens(["A", "B", "C"], ["A", "B", "C"]);
    await m.dailyPass({ drawn }); await m.dailyPass({ drawn });
    expect(order).toEqual(["A", "B", "C", "reader"]);   // and nothing twice
  });
});

describe("(b) the rest waits: first the daily screens, then quiet moments", () => {
  it("the background pass starts after the daily one", async () => {
    const s = slow(["A", "B"]); m.setPreloadScreens(["A", "B"], ["A"]);
    m.dailyPass({ drawn }); const q = m.backgroundPass({ quiet: async () => {} });
    await tick(); expect(s.B.asked).toBe(0);
    await s.A.arrive(); await tick(); expect(s.B.asked).toBe(1);
    await s.B.arrive(); await q;
  });
});

describe("(c) what did not come is tried again", () => {
  const start = async () => {
    let up = false; const n = { A: 0, B: 0 };
    for (const k of ["A", "B"]) m.lazyScreen(async () => { n[k] += 1; if (k === "A" && !up) throw new Error("Failed to fetch"); return { default: () => null }; }, k);
    m.schedulePreloadLazyScreens({ ready: never }); m.setPreloadScreens(["A", "B"], ["A", "B"]);
    await vi.advanceTimersByTimeAsync(10000);
    expect(n).toEqual({ A: 3, B: 1 });                // three tries; the others came all the same
    await vi.advanceTimersByTimeAsync(60000); expect(n.A).toBe(3);
    return { n, lineBack: () => { up = true; } };
  };
  it.each(["online", "pointerdown"])("at the next %s, and then no more", async (event) => {
    const { n, lineBack } = await start();
    lineBack(); fire(event); await vi.advanceTimersByTimeAsync(1000);
    expect(n).toEqual({ A: 4, B: 1 });
    fire(event); await vi.advanceTimersByTimeAsync(10000);
    expect(n).toEqual({ A: 4, B: 1 });
  });
});

describe("(d) a tap jumps the queue", () => {
  it("the opened screen is asked for at once, and nothing new starts until it is here", async () => {
    const s = slow(["A", "B", "C", "D", "E"]); m.setPreloadScreens(["A", "B", "C", "D", "E"], ["A", "B", "C", "D", "E"]);
    const p = m.dailyPass({ drawn }); await tick();
    let r; await act(async () => { r = TestRenderer.create(<s.E.View />); });
    expect(s.E.asked).toBe(1);
    await s.A.arrive(); await s.B.arrive(); expect([s.C.asked, s.D.asked]).toEqual([0, 0]);
    await act(async () => { await s.E.arrive(); });
    expect(JSON.stringify(r.toJSON())).toContain("E is open");
    await tick(); expect([s.C.asked, s.D.asked]).toEqual([1, 1]);
    await s.C.arrive(); await s.D.arrive(); await p;
    expect(s.E.asked).toBe(1);
  });
  it("a tapped screen that cannot be fetched does not hold up the others for good", async () => {
    const s = slow(["A", "B", "C"]); m.setPreloadScreens(["A", "B", "C"], ["A", "B", "C"]);
    m.dailyPass({ drawn }); await tick();
    vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {});
    const X = m.lazyScreen(async () => { throw new Error("Failed to fetch"); }, "X");
    await act(async () => { TestRenderer.create(<X />); });
    await s.A.arrive(); expect(s.C.asked).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(s.C.asked).toBe(1);
    vi.restoreAllMocks();
  });
});

describe("someone else signs in", () => {
  it("the old list stops, the new one is fetched", async () => {
    const s = slow(["A", "B", "C", "D"]); m.setPreloadScreens(["A", "B", "C"], ["A", "B", "C"]);
    m.dailyPass({ drawn }); await tick();
    m.setPreloadScreens(["D"], ["D"]);
    await s.A.arrive(); await s.B.arrive(); await tick();
    expect([s.C.asked, s.D.asked]).toEqual([0, 1]);
  });
});

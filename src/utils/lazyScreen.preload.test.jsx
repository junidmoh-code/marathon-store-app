// The background pass (S161 round three): after the first screen, in quiet moments, one at a time, only what this
// person may open, never on a data-saver line. Each test takes a fresh module: the pass is one per app.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
let m;
beforeEach(async () => { vi.resetModules(); vi.stubGlobal("window", { addEventListener: () => {} }); m = await import("./lazyScreen.jsx"); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const make = (names) => Object.fromEntries(names.map((n) => { const f = vi.fn(async () => ({ default: () => <p>{n}</p> })); m.lazyScreen(f, n); return [n, f]; }));

describe("which screens are fetched ahead", () => {
  it("nothing until App has said who this is, then only the named ones, in that order", async () => {
    const order = []; const f = make(["A", "B", "C"]);
    for (const n of ["A", "B", "C"]) f[n].mockImplementation(async () => { order.push(n); return { default: () => null }; });
    await m.backgroundPass({ quiet: async () => {} });
    expect(order).toEqual([]);
    m.setPreloadScreens(["C", "A", "NotAScreen"]);
    await m.backgroundPass({ quiet: async () => {} });
    expect(order).toEqual(["C", "A"]);
    expect(f.B).not.toHaveBeenCalled();
  });
  it("one at a time, with a quiet moment before EACH", async () => {
    const f = make(["A", "B"]); const gates = [];
    m.setPreloadScreens(["A", "B"]);
    const p = m.backgroundPass({ quiet: () => new Promise((r) => gates.push(r)) });
    await tick(); expect(f.A).not.toHaveBeenCalled();
    gates[0](); await tick(); expect(f.A).toHaveBeenCalledTimes(1); expect(f.B).not.toHaveBeenCalled();
    gates[1](); await p; expect(f.B).toHaveBeenCalledTimes(1);
  });
  it("someone signing out stops it before the next file", async () => {
    const f = make(["A", "B"]); const gates = [];
    m.setPreloadScreens(["A", "B"]);
    const p = m.backgroundPass({ quiet: () => new Promise((r) => gates.push(r)) });
    await tick(); gates[0](); await tick();
    m.setPreloadScreens(null); gates[1](); await p;
    expect(f.B).not.toHaveBeenCalled();
  });
  it("never on data saver", async () => {
    const f = make(["A"]); m.setPreloadScreens(["A"]);
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    await m.backgroundPass({ quiet: async () => {} });
    expect(f.A).not.toHaveBeenCalled();
  });
  it("nothing is fetched twice", async () => {
    const f = make(["A"]); m.setPreloadScreens(["A"]);
    await m.backgroundPass({ quiet: async () => {} }); await m.backgroundPass({ quiet: async () => {} });
    expect(f.A).toHaveBeenCalledTimes(1);
  });
  it("waits for the first screen to be ready", async () => {
    vi.useFakeTimers(); const f = make(["A"]); let ready; m.setPreloadScreens(["A"]);
    m.schedulePreloadLazyScreens({ ready: () => new Promise((r) => { ready = r; }) });
    await vi.advanceTimersByTimeAsync(60000); expect(f.A).not.toHaveBeenCalled();
    ready(); await vi.advanceTimersByTimeAsync(m.QUIET_MS - 100); expect(f.A).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000); expect(f.A).toHaveBeenCalledTimes(1);
  });
});

describe("a quiet moment", () => {
  it("waits out a touch, a hidden app and a busy phone", async () => {
    let t = 10000, touched = 9000, shown = false, late = 1; const slept = [];
    const sleep = async (ms) => { slept.push(ms); t += ms; if (ms === 50 && late) { late = 0; t += 400; } if (slept.length === 3) shown = true; };
    await m.whenQuiet({ sleep, now: () => t, front: () => shown, touched: () => touched });
    expect(slept[0]).toBe(m.QUIET_MS - 1000);          // the rest of the quiet time
    expect(slept.filter((x) => x === 250).length).toBeGreaterThan(0);   // not in front
    expect(slept.filter((x) => x === 50)).toHaveLength(2);   // the late timer did not count
  });
});

describe("a screen whose file is here", () => {
  it("is drawn in the very same render, with no frame first", async () => {
    make(["A"]); const S = m.lazyScreen(async () => ({ default: ({ who }) => <p>hi {who}</p> }), "Here");
    await m.preloadLazyScreens();
    let r; act(() => { r = TestRenderer.create(<S who="Sam" />); });
    expect(JSON.stringify(r.toJSON())).toContain("Sam");
    expect(JSON.stringify(r.toJSON())).not.toContain("Loading…");
  });
});

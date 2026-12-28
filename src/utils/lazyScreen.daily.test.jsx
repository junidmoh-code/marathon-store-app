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
  vi.stubGlobal("window", { addEventListener: (e, f) => { (on[e] ||= []).push(f); }, removeEventListener() {} });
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
    await tick(); expect([s.C.asked, s.D.asked]).toEqual([0, 0]);   // it is being drawn: its photos are asked for first
    await vi.advanceTimersByTimeAsync(m.OPENED_MS + 200); expect([s.C.asked, s.D.asked]).toEqual([1, 1]);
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

describe("(e) the line belongs to the photos on screen", () => {
  const photo = (top, over = {}) => ({ complete: false, getBoundingClientRect: () => ({ top, bottom: top + 100, left: 0, right: 100, width: 100, height: 100 }), ...over });
  const screen = (...images) => { vi.stubGlobal("document", { images, visibilityState: "visible" }); window.innerHeight = 800; window.innerWidth = 390; return images; };
  it("knows a photo on screen that is still coming from one that is here, off the screen or not laid out", () => {
    const see = (...i) => { screen(...i); return m.photoComing(); };
    expect(see(photo(100))).toBe(true);
    expect([see(), see(photo(100, { complete: true })), see(photo(900)), see(photo(-200)), see(photo(0, { getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) }))]).toEqual([false, false, false, false, false]);
  });
  it("no daily file starts while one is coming; they go on when it is here", async () => {
    const s = slow(["A", "B", "C"]); m.setPreloadScreens(["A", "B", "C"], ["A", "B", "C"]);
    const p = m.dailyPass({ drawn }); await tick();
    const [one] = screen(photo(100));
    await s.A.arrive(); await s.B.arrive(); await vi.advanceTimersByTimeAsync(5000); expect(s.C.asked).toBe(0);
    one.complete = true; await vi.advanceTimersByTimeAsync(200); expect(s.C.asked).toBe(1);
    await s.C.arrive(); await p;
  });
  it("nor a file of the quiet pass", async () => {
    const s = slow(["A"]); m.setPreloadScreens(["A"], null); const [one] = screen(photo(100));
    const p = m.backgroundPass({ quiet: async () => {} });
    await vi.advanceTimersByTimeAsync(5000); expect(s.A.asked).toBe(0);
    one.complete = true; await vi.advanceTimersByTimeAsync(200); expect(s.A.asked).toBe(1);
    await s.A.arrive(); await p;
  });
  it("nor right after a screen opens whose file is already here, before it has asked for its photos", async () => {
    const s = slow(["A", "B", "C"]); m.setPreloadScreens(["A", "B", "C"], ["A", "B", "C"]);
    m.dailyPass({ drawn }); await tick(); await s.A.arrive(); expect(s.C.asked).toBe(1);
    const t = slow(["D", "E"]); m.setPreloadScreens(["A", "B", "C", "D", "E"], ["A", "B", "C", "D", "E"]);
    await act(async () => { TestRenderer.create(<s.A.View />); });
    await s.B.arrive(); await s.C.arrive(); await vi.advanceTimersByTimeAsync(m.OPENED_MS - 200); expect(t.D.asked).toBe(0);
    await vi.advanceTimersByTimeAsync(400); expect([t.D.asked, t.E.asked]).toEqual([1, 1]);
  });
  it("a tap that opens no screen (a panel of Home) holds nothing up", async () => {
    const s = slow(["A", "B", "C"]); m.schedulePreloadLazyScreens({ ready: never }); m.setPreloadScreens(["A", "B", "C"], ["A", "B", "C"]);
    await vi.advanceTimersByTimeAsync(600); fire("pointerdown"); await s.A.arrive(); expect(s.C.asked).toBe(1);
  });
  it("never for good: photos that keep coming hold up the whole pass for PATIENCE_MS, not each file", async () => {
    const names = ["A", "B", "C", "D", "E"], n = {}; screen(photo(100));
    for (const k of names) m.lazyScreen(async () => { n[k] = 1; return { default: () => null }; }, k);
    m.setPreloadScreens(names, names); m.dailyPass({ drawn });
    await vi.advanceTimersByTimeAsync(m.PATIENCE_MS - 1000); expect(n).toEqual({});
    await vi.advanceTimersByTimeAsync(1500); expect(Object.keys(n)).toEqual(names);
  });
});

describe("(f) the Admin panel on view fetches Admin's own file", () => {
  it("at once, and once, while the daily ones go on beside it", async () => {
    const s = slow(["A", "B", "C", "AdminView"]); m.setPreloadScreens(["A", "B", "C", "AdminView"], ["A", "B", "C"]);
    m.dailyPass({ drawn }); await tick();
    m.fetchSoon("AdminView"); m.fetchSoon("AdminView"); expect(s.AdminView.asked).toBe(1);
    await s.A.arrive(); expect(s.C.asked).toBe(1);
  });
  it("not on Data Saver, and a name nobody made is no trouble", () => {
    const s = slow(["AdminView"]); vi.stubGlobal("navigator", { onLine: true, connection: { saveData: true } });
    m.fetchSoon("AdminView"); m.fetchSoon("Nothing"); expect(s.AdminView.asked).toBe(0);
  });
  it.each([["with the Admin card", [{ key: "admin", name: "Admin", onClick() {} }], 1], ["without it", [{ key: "stock", name: "Stock", onClick() {} }], 0]])("SkyHome asks for it %s, and only on the panel", async (_n, cards, asked) => {
    const s = slow(["AdminView"]); const { default: SkyHome } = await import("../components/sky/SkyHome.jsx");
    const home = (panel) => <SkyHome key={panel || "home"} tiles={[]} groups={[{ label: "x", cards }]} account={{ name: "x", initial: "x", rows: [] }} panel={panel} />;
    let r; await act(async () => { r = TestRenderer.create(home(null)); }); expect(s.AdminView.asked).toBe(0);
    await act(async () => { r.update(home("admin")); }); expect(s.AdminView.asked).toBe(asked);
    await act(async () => { r.unmount(); });
  });
  it("SkyHome asks for Barcodes the same way, for whoever has that card", async () => {
    const s = slow(["AdminView", "BarcodeCatalog"]); const { default: SkyHome } = await import("../components/sky/SkyHome.jsx");
    let r; await act(async () => { r = TestRenderer.create(<SkyHome tiles={[]} groups={[{ label: "x", cards: [{ key: "barcodes", name: "Barcodes", onClick() {} }] }]} account={{ name: "x", initial: "x", rows: [] }} panel="admin" />); });
    expect(s.BarcodeCatalog.asked).toBe(1); expect(s.AdminView.asked).toBe(0);
    await act(async () => { r.unmount(); });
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

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
vi.mock("react-dom", async (real) => ({ ...(await real()), flushSync: (f) => f() }));   // the test renderer is not react-dom
import { DayCollapsible } from "../../screens/shared.jsx";
import { onView, movedBy, measureNew, KeepPlace, useWhenStill, STILL_MS, AHEAD } from "./KeepPlace.jsx";
import * as way from "../sky/wayBack.js";
import { learnRoom, roomFor, isLearned } from "./knownHeights.js";

// A made-up list: cards of 100 px one under the other, the page scrolled down by `y`.
let y, order;
const el = (key) => ({ key, dataset: {}, style: {}, getAttribute: () => key, getBoundingClientRect: () => { const top = 200 + order.indexOf(key) * 100 - y; return { top, bottom: top + 100, width: 300 }; } });
const box = { querySelectorAll: () => order.map(el), parentElement: null };
const names = (n, from = 1) => Array.from({ length: n }, (_, i) => `o${from + i}`);

beforeEach(() => {
  vi.stubGlobal("window", { innerHeight: 800, get scrollY() { return y; }, scrollBy: (_x, d) => { y += d; } });
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: "visible" }));
});
afterEach(() => vi.unstubAllGlobals());

const draw = (props) => <KeepPlace {...props} sig={order.join("|")} />;
async function change(start, after, holdAfter = "all", hold = "all") {
  y = start; order = names(60);
  let r; await act(async () => { r = TestRenderer.create(draw({ hold }), { createNodeMock: () => box }); });
  const seen = onView(order.map(el), 0, 800)[0];
  // React writes the new cards between the two looks of the class: here the order changes in the same moment.
  const real = KeepPlace.prototype.componentDidUpdate, next = after(order);
  const spy = vi.spyOn(KeepPlace.prototype, "componentDidUpdate").mockImplementation(function (...a) { order = next; return real.apply(this, a); });
  await act(async () => { r.update(<KeepPlace hold={holdAfter} sig={next.join("|")} />); });
  spy.mockRestore();
  return { was: seen, now: el(seen.key).getBoundingClientRect().top };
}

describe("KeepPlace: the card on view stays on its pixel", () => {
  it("a new card on top, and a card gone from above", async () => {
    let r = await change(3000, (o) => ["new", ...o]); expect(r.now).toBe(r.was.top); expect(y).toBe(3100);
    r = await change(3000, (o) => o.slice(2)); expect(r.now).toBe(r.was.top); expect(y).toBe(2800);
  });
  it("nothing is moved at the top, for a new card at the end, for another tab or search, or without hold", async () => {
    await change(20, (o) => ["new", ...o]); expect(y).toBe(20);
    await change(3000, (o) => [...o, "new"]); expect(y).toBe(3000);
    await change(3000, (o) => ["new", ...o], "returned"); expect(y).toBe(3000);
    await change(3000, (o) => ["new", ...o], null, null); expect(y).toBe(3000);
  });
  it("the first card itself is gone: the next one that is still there stays", () => {
    y = 3000; order = names(60); const seen = onView(order.map(el), 0, 800);
    order = order.filter((k) => k !== seen[0].key);
    expect(movedBy(seen, order.map(el))).toBe(-100);
  });
});

describe("KeepPlace: a card that came in has its real height at once", () => {
  const card = (room, h) => ({ dataset: { room }, style: { contentVisibility: "auto" }, offsetHeight: h });
  it("a few are measured, a known one and a whole new list are left alone", () => {
    learnRoom("kp-old", 90);
    const a = card("kp-a", 154), old = card("kp-old", 300); measureNew([a, old]);
    expect(a.style).toEqual({ contentVisibility: "auto", containIntrinsicSize: "auto 154px" }); expect(roomFor("kp-old")).toBe("auto 90px");
    measureNew(names(11).map((n) => card(`kp-${n}`, 100))); expect(isLearned("kp-o1")).toBe(false);
    measureNew(names(13, 50).map((n) => card(`kp-${n}`, 100)), 200); expect(roomFor("kp-o62")).toBe("auto 100px");   // a place to keep: all of them
  });
});

describe("DayCollapsible: a card's name does not change with its place", () => {
  it("a new item on top builds one card, not all; two under one name are both drawn", async () => {
    vi.unstubAllGlobals();
    const at = new Date().toISOString(), built = [];
    const Card = ({ id }) => { React.useEffect(() => { built.push(id); }, []); return id; };
    const ui = (ids) => <DayCollapsible sectionKey="t" items={ids.map((id) => ({ id }))} dateOf={() => at} keyOf={(o) => o.id} hold="all" renderItem={(o) => <Card id={o.id} />} />;
    let r; await act(async () => { r = TestRenderer.create(ui(["a", "b", "c"])); });
    await act(async () => { r.update(ui(["n", "a", "b", "c"])); });
    expect(built).toEqual(["a", "b", "c", "n"]);
    await act(async () => { r.update(ui(["n", "n", "a"])); });
    expect(r.root.findAll((x) => x.type === "div" && x.props["data-place-key"]).map((x) => x.props["data-place-key"])).toEqual(["t|n", "t|n#1", "t|a"]);
  });
});

describe("while the page is moving nothing comes in", () => {
  it("a new item waits until the page stands still in three frames, also when no scroll events come; another view comes at once", async () => {
    vi.useFakeTimers();
    let pos = 0, frames = [];
    const on = {};
    vi.stubGlobal("document", {});
    vi.stubGlobal("window", { get scrollY() { return pos; }, addEventListener: (n, f) => { on[n] = f; }, removeEventListener: () => {} });
    vi.stubGlobal("requestAnimationFrame", (f) => frames.push(f)); vi.stubGlobal("cancelAnimationFrame", () => { frames = []; });
    const scroll = () => on.scroll();
    const frame = async (n = 1, by = 0) => { for (let i = 0; i < n; i++) { pos += by; await act(async () => { vi.advanceTimersByTime(16); const f = frames; frames = []; f.forEach((x) => x()); }); } };
    const Seen = ({ items, hold }) => useWhenStill(items, hold).join();
    const enough = Math.ceil(STILL_MS / 16) + 3;
    let r; await act(async () => { r = TestRenderer.create(<Seen items={["a"]} hold="all" />); });
    scroll(); await act(async () => { vi.advanceTimersByTime(STILL_MS + 100); });   // the page is busy: it moves and says nothing
    await act(async () => { r.update(<Seen items={["n", "a"]} hold="all" />); }); expect(r.toJSON()).toBe("a");
    await frame(10, 60); await frame(4); await frame(3, 60); await frame(4);           // four equal frames inside the flick are not the end of it
    expect(r.toJSON()).toBe("a");
    on.touchstart({}); await frame(40); expect(r.toJSON()).toBe("a");                  // a finger on the glass: the next stroke is coming
    on.touchend({ touches: [] }); await frame(4); expect(r.toJSON()).toBe("a");
    await frame(enough); expect(r.toJSON()).toBe("n,a"); expect(frames).toEqual([]);
    on.touchstart({}); await act(async () => { r.update(<Seen items={["m", "n", "a"]} hold="all" />); });
    await frame(320); expect(r.toJSON()).toBe("m,n,a");                                // its lifting was never told
    scroll(); await act(async () => { r.update(<Seen items={["x"]} hold="returned" />); }); expect(r.toJSON()).toBe("x");
    await act(async () => { r.update(<Seen items={["y"]} hold={null} />); }); expect(r.toJSON()).toBe("y");
    vi.useRealTimers();
  });
});

describe("one mover at a time, and cards drawn ahead", () => {
  it("while Back is putting the page in its place, KeepPlace does not move it", async () => {
    const spy = vi.spyOn(way, "backInPlace").mockReturnValue(true);
    await change(3000, (o) => ["new", ...o]); expect(y).toBe(3000);
    spy.mockRestore();
  });
  it("each card is watched once and marked while it is near", async () => {
    const watched = []; let tell;
    vi.stubGlobal("IntersectionObserver", class { constructor(f, o) { tell = f; expect(o.rootMargin).toBe(AHEAD); } observe(e) { watched.push(e.key); } disconnect() {} });
    y = 0; order = names(3);
    const all = new Map(), node = { querySelectorAll: () => order.map((k) => all.get(k) || all.set(k, el(k)).get(k)), parentElement: null };
    let r; await act(async () => { r = TestRenderer.create(draw({ hold: "all" }), { createNodeMock: () => node }); });
    order = ["new", ...order]; await act(async () => { r.update(draw({ hold: "all" })); });
    expect(watched).toEqual(["o1", "o2", "o3", "new"]);
    const marks = []; tell([{ target: { toggleAttribute: (...a) => marks.push(a) }, isIntersecting: true }]); expect(marks).toEqual([["data-near", true]]);
  });
  it("ahead without hold (the Warehouse queue): first the glass, then the nearest, a few in each frame; the page is never moved", async () => {
    vi.useFakeTimers();
    const watched = [], asked = [], frames = []; let tell;
    vi.stubGlobal("requestAnimationFrame", (f) => frames.push(f)); vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("IntersectionObserver", class { constructor(f) { tell = f; } observe(e) { watched.push(e.key); } disconnect() {} });
    y = 3000; order = names(3);
    const all = new Map(), node = { querySelectorAll: (q) => { asked.push(q); return order.map((k) => all.get(k) || all.set(k, el(k)).get(k)); }, parentElement: null };
    let r; await act(async () => { r = TestRenderer.create(draw({ hold: null, ahead: true }), { createNodeMock: () => node }); });
    expect(watched).toEqual([]);
    await act(async () => { vi.advanceTimersByTime(400); }); expect(watched).toEqual(["o1", "o2", "o3"]);
    order = ["new", ...order]; await act(async () => { r.update(draw({ hold: null, ahead: true })); });
    expect(watched).toEqual(["o1", "o2", "o3", "new"]); expect(new Set(asked)).toEqual(new Set(["[data-room]"])); expect(y).toBe(3000);
    const on = [], card = (n) => ({ n, toggleAttribute: (_a, v) => on.push(`${n}:${v}`) }), c = [900, 100, 700, 300, 500].map(card);
    tell(c.map((t) => ({ target: t, isIntersecting: true, boundingClientRect: { top: t.n } }))); expect(on).toEqual([]);
    frames.shift()(); expect(on).toEqual(["100:true", "300:true", "500:true"]);
    tell([{ target: c[0], isIntersecting: false }]); expect(on.pop()).toBe("900:false");   // left again before its turn: not drawn
    frames.shift()(); expect(on.at(-1)).toBe("700:true"); expect(on).not.toContain("900:true"); expect(frames).toEqual([]);
    await act(async () => { r.unmount(); }); vi.useRealTimers();
  });
});

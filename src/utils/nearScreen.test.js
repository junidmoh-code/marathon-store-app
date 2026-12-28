import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { watchNear, unwatchNear, _nearStateForTests } from "./nearScreen.js";

let made, frames;
beforeEach(() => {
  made = []; frames = [];
  vi.stubGlobal("document", { body: {}, documentElement: {} });
  vi.stubGlobal("getComputedStyle", (n) => ({ overflowY: n.oy }));
  vi.stubGlobal("requestAnimationFrame", (f) => frames.push(f));
  vi.stubGlobal("IntersectionObserver", class { constructor(cb, o) { Object.assign(this, { cb, o, on: new Set() }); made.push(this); } observe(e) { this.on.add(e); } unobserve(e) { this.on.delete(e); } disconnect() { this.off = true; } });
});
afterEach(() => vi.unstubAllGlobals());
const box = (oy, scrolls, parentElement = null) => ({ oy, scrollHeight: scrolls ? 900 : 100, clientHeight: 100, parentElement });
const pic = (parentElement) => ({ isConnected: true, loading: "lazy", parentElement });

describe("photos near the screen", () => {
  it("many cards, one observer per scrolling area, set up in one frame", () => {
    const list = box("auto", true), other = box("scroll", true), strip = box("auto", false, list);
    const els = [...Array(40)].map((_, i) => pic(i % 2 ? box("visible", true, list) : strip));
    els.push(pic(other));
    els.forEach(watchNear);
    expect(frames).toHaveLength(1); frames[0]();
    expect(made).toHaveLength(2);
    expect(made[0].o).toMatchObject({ root: list, rootMargin: "100% 0px" });
    expect(made[0].on.size).toBe(40);
    made[0].cb([{ isIntersecting: true, target: els[0] }, { isIntersecting: false, target: els[1] }]);
    expect([els[0].loading, els[1].loading]).toEqual(["eager", "lazy"]);
    expect(made[0].on.has(els[0])).toBe(false);
    els.forEach(unwatchNear);
    expect(made.every((m) => m.off)).toBe(true);
    expect(_nearStateForTests()).toEqual({ areas: 0, waiting: 0 });
  });
  it("a card gone before the frame is never watched", () => {
    const e = pic(box("auto", true)); watchNear(e); unwatchNear(e); frames[0]();
    expect(made).toHaveLength(0);
  });
});

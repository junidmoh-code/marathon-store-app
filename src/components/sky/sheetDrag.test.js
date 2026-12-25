// Every sheet follows the finger (Junid, 25 Dec 2026). The drag part on a made-up panel with a clock of its own.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { attachSheetDrag, landing, speedOf, spring, give } from "./sheetDrag.js";

let clock, frames, reduced;
const run = (ms) => { const end = clock + ms; while (clock < end) { clock += 16; vi.advanceTimersByTime(16); const f = frames; frames = []; f.forEach((x) => x.fn(clock)); } };
const target = (evs = {}) => ({ ...evs, style: { setProperty() {} }, on: {}, addEventListener(t, f) { (this.on[t] ||= []).push(f); }, removeEventListener(t, f) { this.on[t] = (this.on[t] || []).filter((x) => x !== f); } });
beforeEach(() => {
  clock = 1000; frames = []; reduced = false; vi.useFakeTimers();
  let id = 0;
  vi.stubGlobal("performance", { now: () => clock });
  vi.stubGlobal("requestAnimationFrame", (fn) => { frames.push({ id: ++id, fn }); return id; });
  vi.stubGlobal("cancelAnimationFrame", (n) => { frames = frames.filter((f) => f.id !== n); });
  vi.stubGlobal("window", { ...target(), innerHeight: 800, matchMedia: () => ({ matches: reduced }) });
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("getComputedStyle", (e) => ({ overflowY: e.overflowY || "visible", transform: /translate3d/.test(e.style?.transform || "") ? `matrix(1, 0, 0, 1, 0, ${/,(-?[\d.]+)px/.exec(e.style.transform)[1]})` : "none" }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function sheet(opts = {}, { height = 600, scrollTop = 0, long = false } = {}) {
  const panel = { ...target(), offsetHeight: height, isConnected: true, clientHeight: height, scrollHeight: long ? 2000 : height, scrollTop, overflowY: "auto", parentElement: null, tagName: "DIV" };
  const dim = { style: {} }, onClose = vi.fn(() => { panel.isConnected = false; });
  const off = attachSheetDrag(panel, () => dim, () => ({ onClose, ...opts }));
  const inner = { closest: () => null, parentElement: panel, scrollHeight: 10, clientHeight: 10, tagName: "BUTTON" };
  const ev = (y, x = 100) => ({ target: inner, touches: [{ clientX: x, clientY: y }], cancelable: true, prevented: false, preventDefault() { this.prevented = true; } });
  const fire = (t, e) => panel.on[t].forEach((f) => f(e));
  const y = () => Number(/translate3d\(0,(-?[\d.]+)px/.exec(panel.style.transform || "")?.[1] || 0);
  const drag = (from, to, ms) => { fire("touchstart", ev(from)); const n = Math.max(2, Math.round(ms / 16)); let last; for (let i = 1; i <= n; i++) { clock += 16; const f = frames; frames = []; f.forEach((x) => x.fn(clock)); last = ev(from + ((to - from) * i) / n); fire("touchmove", last); } return last; };
  return { panel, dim, onClose, fire, ev, y, drag, off, up: () => fire("touchend", { touches: [] }) };
}

describe("a sheet follows the finger", () => {
  it("moves with it exactly, and the dimming fades in step", () => {
    const s = sheet(); s.fire("touchstart", s.ev(100)); s.fire("touchmove", s.ev(110)); s.fire("touchmove", s.ev(210)); run(16);
    expect(s.y()).toBe(100);                                        // counted from where the drag began: no jump
    expect(Number(s.dim.style.opacity)).toBeCloseTo(1 - 100 / 600, 3);
  });
  it("a short drag comes back to exactly where it was, and does not close", () => {
    const s = sheet(); s.drag(100, 170, 400); run(200); s.up(); run(1200);
    expect(s.onClose).not.toHaveBeenCalled(); expect(s.panel.style.transform).toBe(""); expect(s.dim.style.opacity).toBe("");
  });
  it("a long drag closes it, once", () => { const s = sheet(); s.drag(100, 300, 800); s.up(); run(1500); expect(s.onClose).toHaveBeenCalledTimes(1); });
  it("a flick closes it, though short", () => { const s = sheet(); s.drag(100, 170, 64); s.up(); run(1500); expect(s.onClose).toHaveBeenCalledTimes(1); });
  it("down and then back up again does not close: only the speed at release counts", () => {
    const s = sheet(); s.drag(100, 240, 100); for (const y of [220, 190, 160, 140]) { clock += 16; s.fire("touchmove", s.ev(y)); } s.up(); run(1500);
    expect(s.onClose).not.toHaveBeenCalled();
  });
  it("carries on from the finger's place: no step at the release", () => { const s = sheet(); s.drag(100, 300, 160); run(1); const at = s.y(); s.up(); run(16); expect(s.y()).toBeGreaterThanOrEqual(at); expect(s.y() - at).toBeLessThan(60); });
  it("busy, or closed by its buttons only: it gives a little and comes back", () => {
    const s = sheet({ canClose: () => false }); s.drag(100, 500, 200); run(16); expect(s.y()).toBeGreaterThan(20); expect(s.y()).toBeLessThan(240); s.up(); run(1500);
    expect(s.onClose).not.toHaveBeenCalled(); expect(s.panel.style.transform).toBe("");
  });
  it("a sheet whose close was refused comes back up", () => { const onClose = vi.fn(); const s = sheet({ onClose }); s.drag(100, 400, 300); s.up(); run(2500); expect(onClose).toHaveBeenCalledTimes(1); expect(s.panel.style.transform).toBe(""); });
  it("content that is scrolled down scrolls; the sheet stays", () => { const s = sheet({}, { long: true, scrollTop: 50 }); const last = s.drag(100, 300, 300); s.up(); run(500); expect(last.prevented).toBe(false); expect(s.panel.style.transform || "").toBe(""); expect(s.onClose).not.toHaveBeenCalled(); });
  it("content at its top: a drag up scrolls it, a drag down moves the sheet", () => {
    const s = sheet({}, { long: true }); expect(s.drag(300, 200, 200).prevented).toBe(false); s.up(); expect(s.drag(100, 200, 200).prevented).toBe(true);
  });
  it("after a drag that came back, the content scrolls as before", () => {
    const s = sheet({}, { long: true }); s.drag(100, 160, 400); s.up(); run(1500); expect(s.y()).toBe(0);
    const last = s.drag(400, 200, 300); s.up(); run(500); expect(last.prevented).toBeFalsy(); expect(s.y()).toBe(0);
  });
  it("a busy phone: moves that arrive late, all at once, are timed by the touch", () => {
    const s = sheet(); const at = (e, t) => ({ ...e, timeStamp: t }); s.fire("touchstart", at(s.ev(100), 5000));
    [115, 130, 145, 160, 170].forEach((y, i) => s.fire("touchmove", at(s.ev(y), 5016 + i * 16))); clock += 400;
    s.panel.on.touchend.forEach((f) => f({ touches: [], timeStamp: 5084 })); run(1500); expect(s.onClose).toHaveBeenCalledTimes(1);
  });
  it("sideways is not the sheet's", () => { const s = sheet(); s.fire("touchstart", s.ev(100)); const e = s.ev(104, 160); s.fire("touchmove", e); expect(e.prevented).toBe(false); });
  it("a longer list opens at its first height; up opens it fully, down again returns, down once more closes", () => {
    const s = sheet({ rest: () => 200 }, { long: true }); expect(s.y()).toBe(200);
    s.drag(500, 380, 300); s.up(); run(1200); expect(s.y()).toBe(0); expect(s.onClose).not.toHaveBeenCalled();
    s.drag(300, 420, 300); s.up(); run(1200); expect(s.y()).toBe(200); expect(s.onClose).not.toHaveBeenCalled();
    s.drag(300, 460, 300); s.up(); run(1500); expect(s.onClose).toHaveBeenCalledTimes(1);
  });
  it("a drag never ends as a tap; the next tap is a tap", () => {
    const s = sheet(); s.drag(100, 150, 300); s.up();
    const c = { stopPropagation: vi.fn(), preventDefault: vi.fn() }; window.on.click.forEach((f) => f(c)); expect(c.stopPropagation).toHaveBeenCalled();
    s.fire("touchstart", s.ev(100)); s.up(); clock += 400; const d = { stopPropagation: vi.fn(), preventDefault: vi.fn() }; window.on.click.forEach((f) => f(d)); expect(d.stopPropagation).not.toHaveBeenCalled();
  });
  it("reduced motion: it follows the finger, then is where it belongs at once", () => { reduced = true; const s = sheet(); s.drag(100, 160, 400); run(16); expect(s.y()).toBeGreaterThan(40); clock += 200; s.up(); expect(s.panel.style.transform).toBe(""); });
  it("leaves nothing behind", () => { const s = sheet(); s.off(); expect(Object.values(s.panel.on).flat()).toHaveLength(0); expect(window.on.click).toHaveLength(0); });
});

describe("the sums", () => {
  it("speed is the last moments', and none after holding still", () => { const p = [{ y: 0, t: 0 }, { y: 0, t: 400 }, { y: 40, t: 440 }]; expect(speedOf(p, 440)).toBeCloseTo(1); expect(speedOf(p, 700)).toBe(0); });
  it("lands on the nearest height", () => { expect(landing({ y: 30, v: 0, rest: 200, height: 700 })).toBe(0); expect(landing({ y: 150, v: 0, rest: 200, height: 700 })).toBe(200); expect(landing({ y: 340, v: 0, rest: 200, height: 700 })).toBe(700); });
  it("where it is heading counts: a gentle flick closes, turning back does not", () => { expect(landing({ y: 67, v: 0.42, height: 298 })).toBe(298); expect(landing({ y: 67, v: 0, height: 298 })).toBe(0); expect(landing({ y: 160, v: -0.4, height: 600 })).toBe(0); });
  it("the spring settles, and hardly swings past", () => { let s = { y: 100, v: 0 }, low = 0; for (let i = 0; i < 40; i++) { s = spring(s.y, s.v, 0, 16); low = Math.min(low, s.y); } expect(Math.abs(s.y)).toBeLessThan(0.5); expect(low).toBeGreaterThan(-3); });
  it("gives less and less", () => { expect(give(10)).toBeLessThan(10); expect(give(2000)).toBeLessThan(240); });
});

describe("when it goes away", () => {
  it("leaves no offset on the panel: a phone turned to a wide screen uses the same one", () => { const s = sheet({ rest: () => 200 }, { height: 760 }); expect(s.y()).toBe(200); s.off(); expect(s.panel.style.transform).toBe(""); });
  it("a mouse still down when it goes closes nothing afterwards", () => {
    const s = sheet(); const grab = { closest: (q) => (/data-sheet-grab/.test(q) ? {} : null), parentElement: s.panel, scrollHeight: 10, clientHeight: 10 };
    s.panel.on.pointerdown.forEach((f) => f({ pointerType: "mouse", button: 0, pointerId: 1, clientX: 5, clientY: 100, target: grab }));
    expect(window.on.pointerup.length).toBe(1); s.off(); expect(window.on.pointerup.length + window.on.pointermove.length).toBe(0); expect(s.onClose).not.toHaveBeenCalled();
  });
});

describe("one part for all", () => {
  const files = readdirSync("src", { recursive: true }).filter((f) => /\.jsx$/.test(f) && !/test/.test(f));
  it("no screen draws a bottom sheet outside it", () => {
    const own = files.filter((f) => { const t = readFileSync(`src/${f}`, "utf8"); return /position: ?["']fixed["'][^}]*alignItems: ?["']flex-end["']/.test(t) || /alignItems: ?["']flex-end["'][^}]*position: ?["']fixed["']/.test(t); });
    expect(own).toEqual([]);
  });
  it("only transform and opacity are written while it moves", () => {
    const src = readFileSync("src/components/sky/sheetDrag.js", "utf8"), draw = src.slice(src.indexOf("const draw"), src.indexOf("const soon"));
    expect([...draw.matchAll(/\.style\.(\w+)/g)].map((m) => m[1]).sort()).toEqual(["opacity", "transform"]);
    expect(draw).not.toMatch(/offset|getBounding|getComputed|scroll/);
  });
});

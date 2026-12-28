// Every sheet follows the finger (Junid, 25 Dec 2026). The drag part on a made-up panel with a clock of its own.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { attachSheetDrag, landing, speedOf, glide, give } from "./sheetDrag.js";
import { dimAt } from "./sheetMotion.js";

let clock, frames, reduced, noAnimate;
const run = (ms) => { const end = clock + ms; while (clock < end) { clock += 16; vi.advanceTimersByTime(16); const f = frames; frames = []; f.forEach((x) => x.fn(clock)); } };
const target = (evs = {}) => ({ ...evs, style: { setProperty() {}, removeProperty() {} }, on: {}, how: {}, addEventListener(t, f, o) { (this.on[t] ||= []).push(f); this.how[t] = !!o?.passive; }, removeEventListener(t, f) { this.on[t] = (this.on[t] || []).filter((x) => x !== f); } });
beforeEach(() => {
  clock = 1000; frames = []; reduced = false; noAnimate = false; vi.useFakeTimers();
  let id = 0;
  vi.stubGlobal("performance", { now: () => clock });
  vi.stubGlobal("requestAnimationFrame", (fn) => { frames.push({ id: ++id, fn }); return id; });
  vi.stubGlobal("cancelAnimationFrame", (n) => { frames = frames.filter((f) => f.id !== n); });
  vi.stubGlobal("window", { ...target(), innerHeight: 800, matchMedia: () => ({ matches: reduced }) });
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("getComputedStyle", (e) => ({ overflowY: e.overflowY || "visible", transform: e.style && where(e) ? `matrix(1, 0, 0, 1, 0, ${where(e)})` : "none" }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// The browser's own animations, on the test's clock: a paused one stands at currentTime, a running one goes evenly.
const animated = (el) => {
  if (noAnimate) return el; el.live = [];
  el.animate = (frames2, o) => { const at0 = clock, a = { frames: frames2, o, currentTime: 0, paused: false, pause() { this.paused = true; }, cancel() { clearTimeout(t); el.live = el.live.filter((x) => x !== a); }, part() { return Math.min(1, (this.paused ? this.currentTime : clock - at0) / o.duration); } }; const t = setTimeout(() => { if (!a.paused) a.onfinish?.(); }, o.duration); el.live.push(a); return a; };
  return el;
};
const px = (t) => Number(/,(-?[\d.]+)px/.exec(t)[1]);
const where = (el) => { const a = el.live?.[el.live.length - 1]; if (a) { const [f, t] = a.frames.map((k) => px(k.transform)); return f + (t - f) * a.part(); } return Number(/translate3d\(0,(-?[\d.]+)px/.exec(el.style.transform || "")?.[1] || 0); };
const seen = (el) => { const a = el.live?.[el.live.length - 1]; return a ? a.frames[0].opacity + (a.frames[1].opacity - a.frames[0].opacity) * a.part() : el.style.opacity === "" || el.style.opacity === undefined ? 1 : Number(el.style.opacity); };

function sheet(opts = {}, { height = 600, scrollTop = 0, long = false } = {}) {
  const panel = animated({ ...target(), offsetHeight: height, isConnected: true, clientHeight: height, scrollHeight: long ? 2000 : height, scrollTop, overflowY: "auto", parentElement: null, tagName: "DIV" });
  const dim = animated({ style: {} }), onClose = vi.fn(() => { panel.isConnected = false; });
  const off = attachSheetDrag(panel, () => dim, () => ({ onClose, ...opts }));
  const inner = { closest: () => null, parentElement: panel, scrollHeight: 10, clientHeight: 10, tagName: "BUTTON" };
  const ev = (y, x = 100) => ({ target: inner, touches: [{ clientX: x, clientY: y }], cancelable: true, prevented: false, preventDefault() { this.prevented = true; } });
  const fire = (t, e) => panel.on[t].forEach((f) => f(e));
  const y = () => where(panel);
  const drag = (from, to, ms) => { fire("touchstart", ev(from)); const n = Math.max(2, Math.round(ms / 16)); let last; for (let i = 1; i <= n; i++) { clock += 16; const f = frames; frames = []; f.forEach((x) => x.fn(clock)); last = ev(from + ((to - from) * i) / n); fire("touchmove", last); } return last; };
  return { panel, dim, onClose, fire, ev, y, drag, off, up: () => fire("touchend", { touches: [] }) };
}

describe("a sheet follows the finger", () => {
  it("moves with it exactly, and the dimming fades in step", () => {
    const s = sheet(); s.fire("touchstart", s.ev(100)); s.fire("touchmove", s.ev(110)); s.fire("touchmove", s.ev(210)); run(16);
    expect(s.y()).toBe(100);                                        // counted from where the drag began: no jump
    expect(seen(s.dim)).toBeCloseTo(1 - 100 / 600, 3);
  });
  it("a short drag comes back to exactly where it was, and does not close", () => {
    const s = sheet(); s.drag(100, 170, 400); run(200); s.up(); run(1200);
    expect(s.onClose).not.toHaveBeenCalled(); expect(s.panel.style.transform).toBe(""); expect(s.dim.style.opacity || "").toBe(""); expect(s.panel.live).toEqual([]); expect(s.dim.live).toEqual([]);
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
it("the release starts at the finger's speed, ends where it should, and closing leaves quickly", () => {
    const pts = (g) => /\(([^)]+)\)/.exec(g.ease)[1].split(",").map(Number);
    const g = glide(200, 0, -0.6); expect(g.ms).toBe(340); { const [x1, y1] = pts(g); expect(y1 / x1).toBeCloseTo((-0.6 * 340) / -200, 1); }
    const back = glide(100, 0, 0.4); expect(pts(back)[1]).toBeLessThan(0);                    // still going down: it turns, no jolt
    expect(glide(200, 624, 3, true).ms).toBeLessThanOrEqual(300); expect(glide(5, 5.2, 0)).toBe(null);
  });
  it("the dimming is whole down to the first height, and gone when the sheet is", () => { expect(dimAt(-20, 0, 600)).toBe(1); expect(dimAt(200, 200, 700)).toBe(1); expect(dimAt(450, 200, 700)).toBe(0.5); expect(dimAt(900, 200, 700)).toBe(0); });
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
it("while the finger is down no style is written and no size or style is read", () => {
    const s = sheet(); s.fire("touchstart", s.ev(100)); s.fire("touchmove", s.ev(120)); run(16);   // taken hold of
    const writes = [], reads = []; s.panel.style = new Proxy(s.panel.style, { set(o, k, v) { writes.push(k); o[k] = v; return true; } }); s.dim.style = new Proxy(s.dim.style, { set(o, k, v) { writes.push(k); o[k] = v; return true; } });
    const h = s.panel.offsetHeight; Object.defineProperty(s.panel, "offsetHeight", { get() { reads.push("offsetHeight"); return h; } }); vi.stubGlobal("getComputedStyle", () => { reads.push("getComputedStyle"); return {}; });
    for (let y = 130; y < 300; y += 10) { s.fire("touchmove", s.ev(y)); s.fire("touchmove", s.ev(y + 4)); run(16); }
    expect(writes).toEqual([]); expect(reads).toEqual([]); expect(s.y()).toBe(174);
  });
  it("caught while springing back: it stops under the finger, and goes on from there", () => {
    const s = sheet(); s.drag(100, 190, 500); run(200); s.up(); run(96); const at = s.y(); expect(at).toBeGreaterThan(5); expect(at).toBeLessThan(90);
    s.fire("touchstart", s.ev(300)); expect(s.y()).toBeCloseTo(at, 1); run(200); expect(s.y()).toBeCloseTo(at, 1);
    s.fire("touchmove", s.ev(310)); s.fire("touchmove", s.ev(330)); run(16); expect(s.y()).toBeCloseTo(at + 20, 0); s.up(); run(1200); expect(s.panel.style.transform || "").toBe("");
  });
  it("grabbed while it is still coming in: it goes on from where it is when the drag takes over, not from where it was at touch-down", () => {
    const s = sheet(); s.panel.style.transform = "translate3d(0,300px,0)"; s.fire("touchstart", s.ev(100));
    s.panel.style.transform = "translate3d(0,180px,0)";                                              // the entrance went on under the finger
    s.fire("touchmove", s.ev(110)); expect(s.y()).toBe(180); s.fire("touchmove", s.ev(130)); run(16); expect(s.y()).toBe(200);
  });
  describe("grabbed low down while it is still coming in: only the finger's own pull closes it", () => {
    const low = (opts) => { const s = sheet(opts); s.panel.style.transform = "translate3d(0,400px,0)"; return s; };
    it("let go at once, or after a small pull: it finishes opening", () => {
      for (const pull of [110, 150]) { const s = low(); s.drag(100, pull, 400); run(200); s.up(); run(1500); expect(s.onClose).not.toHaveBeenCalled(); expect(s.y()).toBe(0); }
    });
    it("pulled down by the normal amount, or flicked: it closes", () => {
      const a = low(); a.drag(100, 260, 800); run(200); a.up(); run(1500); expect(a.onClose).toHaveBeenCalledTimes(1);
      const b = low(); b.drag(100, 170, 64); b.up(); run(1500); expect(b.onClose).toHaveBeenCalledTimes(1);
    });
    it("caught again on its way up: the same", () => {
      const s = low(); s.drag(100, 120, 400); run(200); s.up(); run(32); expect(s.y()).toBeGreaterThan(130);
      s.drag(300, 330, 400); run(200); s.up(); run(1500); expect(s.onClose).not.toHaveBeenCalled(); expect(s.y()).toBe(0);
    });
    it("a list with a first height finishes at that height", () => { const s = low({ rest: () => 200 }); s.panel.style.transform = "translate3d(0,500px,0)"; s.drag(100, 130, 400); run(200); s.up(); run(1500); expect(s.onClose).not.toHaveBeenCalled(); expect(s.y()).toBe(200); });
    it("busy: it stays under the finger, no jump up", () => { const s = low({ canClose: () => false }); s.drag(100, 110, 32); run(16); expect(s.y()).toBeGreaterThanOrEqual(400); });
    it("once it is open, a pull counts as always", () => { const s = low(); s.drag(100, 120, 400); run(200); s.up(); run(1500); s.drag(100, 260, 800); run(200); s.up(); run(1500); expect(s.onClose).toHaveBeenCalledTimes(1); });
  });
  it("with nothing in it to scroll it says so; with a list, or once it has grown, it does not", () => {
    let grown; vi.stubGlobal("ResizeObserver", class { constructor(f) { grown = f; } observe() {} disconnect() {} });
    const make = (inside, tall = 600) => { const has = new Set(), p = animated({ ...target(), offsetHeight: 600, clientHeight: 600, scrollHeight: tall, scrollTop: 0, overflowY: "auto", isConnected: true, parentElement: null, tagName: "DIV", querySelectorAll: () => inside, setAttribute: (k) => has.add(k), removeAttribute: (k) => has.delete(k) }); return { p, has, off: attachSheetDrag(p, () => null, () => ({ onClose() {} })) }; };
    const list = { scrollHeight: 900, clientHeight: 300, overflowY: "auto" }, cut = { scrollHeight: 90, clientHeight: 30, overflowY: "hidden" }, row = { scrollHeight: 40, clientHeight: 40, overflowY: "auto" };
    expect(make([], 900).has.has("data-fits")).toBe(false); expect(make([row, list]).has.has("data-fits")).toBe(false);
    const a = make([row, cut]); expect(a.has.has("data-fits")).toBe(true); a.p.scrollHeight = 900; grown(); expect(a.has.has("data-fits")).toBe(false);
    const b = make([row]); const inner = { ...list, closest: () => null, parentElement: b.p, scrollTop: 0, tagName: "DIV" };   // a list that filled without a change of size
    b.p.on.touchstart.forEach((f) => f({ target: inner, touches: [{ clientX: 1, clientY: 1 }] })); expect(b.has.has("data-fits")).toBe(false);
    const box = { scrollHeight: 40, clientHeight: 40, overflowY: "auto" }, t = make([box]); expect(t.has.has("data-fits")).toBe(true);   // a text box that fills up while it is typed in
    box.scrollHeight = 200; t.p.on.input.forEach((f) => f({ target: box })); run(120); expect(t.has.has("data-fits")).toBe(false);
    const c = make([]); expect(c.has.has("data-fits")).toBe(true); c.off(); expect(c.has.size).toBe(0);
  });
  it("a keyboard over a sheet that already has its full height: its size stays, and it can scroll all the same", () => {
    const vv = { ...target(), height: 800, offsetTop: 0 }; window.visualViewport = vv; const has = new Set();
    const p = animated({ ...target(), offsetHeight: 700, clientHeight: 700, scrollHeight: 700, scrollTop: 0, overflowY: "auto", isConnected: true, parentElement: null, tagName: "DIV", contains: () => true, getBoundingClientRect: () => ({ top: 100 }), querySelectorAll: () => [], setAttribute: (k) => has.add(k), removeAttribute: (k) => has.delete(k) });
    p.style.setProperty = () => { p.scrollHeight = 1040; }; attachSheetDrag(p, () => null, () => ({ onClose() {} })); expect(has.has("data-fits")).toBe(true);
    document.activeElement = { tagName: "INPUT", type: "tel", parentElement: p, getBoundingClientRect: () => ({ top: 300 }) }; vv.height = 460; vv.on.resize.forEach((f) => f()); run(32); expect(has.has("data-fits")).toBe(false);
  });
  it("a keyboard that opened during a touch that was no drag still gets its room when the finger lifts", () => {
    const vv = { ...target(), height: 800, offsetTop: 0 }; window.visualViewport = vv; const s = sheet(), wrote = [];
    s.panel.style.setProperty = (k, v) => wrote.push([k, v]); s.panel.contains = () => true; s.panel.getBoundingClientRect = () => ({ top: 200 });
    document.activeElement = { tagName: "INPUT", type: "text", parentElement: s.panel, getBoundingClientRect: () => ({ top: 300 }) };
    s.fire("touchstart", s.ev(100)); vv.height = 460; vv.on.resize.forEach((f) => f()); run(48); expect(wrote).toEqual([]);   // finger down: nothing is written
    s.up(); run(32); expect(wrote).toEqual([["--sheet-kb", "340px"]]);
  });
  it("content that has been scrolled is never held up: the listener that may stop a scroll is only there at the top", () => {
    const s = sheet({}, { long: true }); const list = { scrollTop: 40, isConnected: true }; expect(s.panel.how.touchmove).toBe(false);
    s.fire("scroll", { target: list }); expect(s.panel.how.touchmove).toBe(true); expect(s.panel.on.touchmove).toHaveLength(1);
    list.scrollTop = 0; s.fire("scroll", { target: list }); expect(s.panel.how.touchmove).toBe(false); expect(s.panel.on.touchmove).toHaveLength(1);
  });
  it("where the browser cannot animate, it still follows and closes", () => { noAnimate = true; const s = sheet(); s.drag(100, 300, 500); run(16); expect(s.y()).toBeGreaterThan(150); s.up(); run(1500); expect(s.onClose).toHaveBeenCalledTimes(1); });
});

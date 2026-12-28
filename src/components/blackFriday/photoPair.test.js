// The two photos of an opened product zoom as one (Junid, 25 Dec 2026), and the screen has a solid ground of its own.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { pairGestures, place, fit, ZOOM_DOUBLE } from "./PhotoPair.jsx";

const T = (x, y) => ({ clientX: x, clientY: y });
// Two photos of different shapes, beside each other: 180x180 and 180x240.
const boxes = () => [{ cx: 95, cy: 400, w: 180, h: 180 }, { cx: 285, cy: 400, w: 180, h: 240 }];
function pair() { let z = { k: 1, x: 0, y: 0 }, t = 0; const swipe = vi.fn(); const h = pairGestures({ boxes, z: () => z, set: (n) => { z = n; }, swipe, now: () => t }); return { h, z: () => z, swipe, wait: (ms) => { t += ms; } }; }
/** Which place of photo n (share of its size, from its centre) is at this spot of the screen. */
const seen = (z, n, x, y) => { const b = boxes()[n]; return [(x - b.cx - z.x * b.w) / z.k / b.w, (y - b.cy - z.y * b.h) / z.k / b.h]; };
const tap = (p, x, y) => { p.h.start({ touches: [T(x, y)] }); p.h.end({ touches: [], changedTouches: [T(x, y)] }); };

describe("one zoom for both", () => {
  it("a double tap on the right photo zooms both, to the same place of each", () => {
    const p = pair(); tap(p, 310, 430); p.wait(100); tap(p, 310, 430);
    expect(p.z().k).toBe(ZOOM_DOUBLE);
    const [u, v] = seen(p.z(), 1, 310, 430); expect(u).toBeCloseTo(25 / 180); expect(v).toBeCloseTo(30 / 240);      // it stayed under the finger
    expect(place(p.z())).toMatch(/^translate\(.+%, .+%\) scale\(2\.5000\)$/);                                         // shares of each photo's own size: the same place in both
    p.wait(1000); tap(p, 310, 430); p.wait(100); tap(p, 310, 430); expect(p.z()).toEqual({ k: 1, x: 0, y: 0 });
  });
  it("a pinch keeps the place between the fingers there, also as the hand moves; up to 4x", () => {
    const p = pair(); p.h.start({ touches: [T(80, 380), T(120, 380)] }); const at = seen({ k: 1, x: 0, y: 0 }, 0, 100, 380);
    p.h.move({ touches: [T(70, 390), T(150, 390)] }); expect(p.z().k).toBeCloseTo(2);
    const now = seen(p.z(), 0, 110, 390); expect(now[0]).toBeCloseTo(at[0]); expect(now[1]).toBeCloseTo(at[1]);
    p.h.move({ touches: [T(-500, 390), T(900, 390)] }); expect(p.z().k).toBe(4);
  });
  it("one finger moves both when zoomed, and stops at the photo's edge", () => {
    const p = pair(); tap(p, 95, 400); p.wait(50); tap(p, 95, 400); p.h.start({ touches: [T(95, 400)] }); p.h.move({ touches: [T(113, 400)] }); expect(p.z().x).toBeCloseTo(0.1);
    p.h.move({ touches: [T(2000, 400)] }); expect(p.z().x).toBeCloseTo((ZOOM_DOUBLE - 1) / 2);
  });
  it("a swipe steps to another product at normal size only", () => {
    const p = pair(); const swipe = (dx) => { p.h.start({ touches: [T(200, 400)] }); p.h.move({ touches: [T(200 + dx, 405)] }); p.h.end({ touches: [], changedTouches: [T(200 + dx, 405)] }); };
    swipe(-120); expect(p.swipe).toHaveBeenLastCalledWith(1); swipe(120); expect(p.swipe).toHaveBeenLastCalledWith(-1);
    p.wait(1000); tap(p, 95, 400); p.wait(50); tap(p, 95, 400); swipe(-120); expect(p.swipe).toHaveBeenCalledTimes(2);
  });
  it("lifting one finger of a pinch goes on as a drag: no swipe, no jump", () => {
    const p = pair(); p.h.start({ touches: [T(60, 400), T(130, 400)] }); p.h.move({ touches: [T(20, 400), T(170, 400)] }); const z = p.z();
    p.h.end({ touches: [T(20, 400)], changedTouches: [T(170, 400)] }); expect(p.z()).toEqual(z); p.h.end({ touches: [], changedTouches: [T(20, 400)] }); expect(p.swipe).not.toHaveBeenCalled();
  });
  it("each photo is as large as its room allows, whole", () => { expect(fit(1, 190, 480)).toEqual({ w: 190, h: 190 }); expect(fit(0.5, 190, 200)).toEqual({ w: 100, h: 200 }); });
});

describe("a layer over the page is never see-through", () => {
  it("the rule that lets the sky through the old black pages leaves fixed layers out", () => {
    const css = readFileSync("src/styles/sky-theme.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const rule = css.split("}").find((r) => /background: transparent !important/.test(r) && r.includes("rgb(0, 0, 0)"));
    for (const sel of rule.split("{")[0].split(/,\n/)) expect(sel).toContain(':not([style*="position: fixed"])');
  });
});

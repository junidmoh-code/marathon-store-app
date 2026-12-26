import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AHEAD, STALE_MS, enqueue, finished, left, photosLoading, pump, _resetPhotoQueueForTests } from "./photoQueue.js";

let now, on;
const img = (top) => ({ top, getBoundingClientRect() { return { top: this.top, bottom: this.top + 100, width: 90, height: 100 }; } });
const started = (els) => els.filter((e) => e.src).length;
const settle = () => Promise.resolve();
beforeEach(() => {
  now = 0; on = {}; vi.useFakeTimers();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("window", { innerHeight: 800 });
  vi.stubGlobal("document", { addEventListener: (k, f) => { on[k] = f; }, removeEventListener: (k) => { delete on[k]; } });
  vi.stubGlobal("requestAnimationFrame", (f) => { f(); return 0; });
  _resetPhotoQueueForTests();
});
afterEach(() => { _resetPhotoQueueForTests(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("photos on screen first, and alone", () => {
  const wall = () => { const s = [0, 250, 500].map(img), b = Array.from({ length: 10 }, (_, i) => img(900 + i * 250)); return { s, b }; };
  it("starts only what is on screen, whatever order the cards were built in", async () => {
    const { s, b } = wall();
    [...b, ...s].forEach((e, i) => enqueue(e, `u${i}`)); await settle();
    expect(started(s)).toBe(3); expect(started(b)).toBe(0);
    expect(s[0].fetchPriority).toBe("high");
  });
  it("the next ones wait for ALL of those, then go nearest first, a few at a time", async () => {
    const { s, b } = wall();
    [...s, ...[...b].reverse()].forEach((e, i) => enqueue(e, `u${i}`)); await settle();
    finished(s[0]); finished(s[1]); await settle();
    expect(started(b)).toBe(0);
    finished(s[2]); await settle();
    expect(b.map((e) => !!e.src)).toEqual(b.map((_, i) => i < AHEAD));
    finished(b[1]); await settle();
    expect(b[AHEAD].src).toBeTruthy(); expect(started(b)).toBe(AHEAD + 1);
  });
  it("a flick: what comes under the finger starts at once", async () => {
    const { s, b } = wall();
    [...s, ...b].forEach((e, i) => enqueue(e, `u${i}`)); await settle();
    for (const e of [...s, ...b]) e.top -= 2000;
    on.scroll();
    expect(b.filter((e) => e.top > -100 && e.top < 800).every((e) => e.src)).toBe(true);
  });
  it("one that was fetched ahead and is scrolled into view counts as on screen; one scrolled away no longer does", async () => {
    const { s, b } = wall();
    [...s, ...b].forEach((e, i) => enqueue(e, `u${i}`)); await settle();
    s.forEach(finished); await settle();
    expect(started(b)).toBe(AHEAD);
    for (const e of b) e.top -= 200;                       // the first of them is on screen now, still loading
    finished(b[1]); await settle();
    expect(started(b)).toBe(AHEAD);                        // nothing new shares the line with it
    finished(b[0]); await settle();
    expect(started(b)).toBe(AHEAD + 2);
    _resetPhotoQueueForTests();
    const a = img(0), c = img(900); enqueue(a, "a"); enqueue(c, "c"); await settle();
    expect(c.src).toBeUndefined();
    a.top = -2000; on.scroll(); expect(c.src).toBe("c");
  });
  it("one that never answers does not hold up the rest for ever", async () => {
    const { s, b } = wall();
    [...s, ...b].forEach((e, i) => enqueue(e, `u${i}`)); await settle();
    now = STALE_MS + 1; pump();
    expect(started(b)).toBe(AHEAD);
  });
  it("cards that leave are forgotten, and it stops listening when nothing waits", async () => {
    const { s, b } = wall();
    [...s, ...b].forEach((e, i) => enqueue(e, `u${i}`)); await settle();
    expect(on.scroll).toBeTruthy();
    [...s, ...b].forEach(finished); await settle();
    expect(started(b)).toBe(0); expect(on.scroll).toBeUndefined();
  });
  it("a card that leaves half-fetched gives the line back; a finished photo is left alone", async () => {
    const a = img(0), b = img(100); for (const e of [a, b]) e.removeAttribute = vi.fn(function () { this.src = undefined; });
    enqueue(a, "a"); enqueue(b, "b"); await settle();
    expect(photosLoading()).toBe(true);
    left(a); expect(a.removeAttribute).toHaveBeenCalledWith("src");
    b.complete = true; left(b); expect(b.removeAttribute).not.toHaveBeenCalled();
    expect(photosLoading()).toBe(false);
  });
  it("a hidden pane still loads, last", async () => {
    const h = { getBoundingClientRect: () => ({ top: 0, bottom: 0, width: 0, height: 0 }) };
    enqueue(h, "u"); await settle();
    expect(h.src).toBe("u"); expect(h.fetchPriority).toBe("low");
  });
});

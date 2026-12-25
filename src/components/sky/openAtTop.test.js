import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { holdAtTop, HOLD_MS } from "./openAtTop.js";

describe("holdAtTop: the rest of a flick never carries the next screen down", () => {
  let y;
  const slide = (to) => { y = to; window.dispatchEvent(new Event("scroll")); };
  beforeEach(() => {
    vi.useFakeTimers(); y = 0;
    const w = new EventTarget(); Object.defineProperty(w, "scrollY", { get: () => y }); w.scrollTo = (_x, to) => { y = to; };
    vi.stubGlobal("window", w); vi.stubGlobal("document", {});
  });
  afterEach(() => { vi.advanceTimersByTime(HOLD_MS + 1); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("puts the page back while the old glide is still running", () => { holdAtTop(); slide(42); expect(y).toBe(0); });
  it("puts it back when Safari's bar moves the page without a scroll event", () => { holdAtTop(); y = 40; vi.advanceTimersByTime(200); expect(y).toBe(0); });
  it("on a touch screen it still holds two seconds later, when Safari's bar moves again", () => { window.matchMedia = () => ({ matches: true }); holdAtTop(); vi.advanceTimersByTime(2200); y = 42; vi.advanceTimersByTime(200); expect(y).toBe(0); vi.advanceTimersByTime(6000); });
  it("lets go at the first touch", () => { holdAtTop(); window.dispatchEvent(new Event("touchstart")); slide(42); expect(y).toBe(42); });
  it("lets go by itself when the glide is long over", () => { holdAtTop(); vi.advanceTimersByTime(HOLD_MS + 1); slide(42); expect(y).toBe(42); });
});

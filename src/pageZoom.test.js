import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { allowPageZoom, installGestureGuard, pageZoomAllowed, LOCKED_VIEWPORT, UNLOCKED_VIEWPORT } from "./pageZoom.js";

// No jsdom in this repo: a tiny stand-in for the two DOM objects pageZoom touches.
let content;
const metaEl = { setAttribute: (_k, v) => { content = v; }, getAttribute: () => content };
const meta = () => metaEl;
beforeEach(() => {
  content = LOCKED_VIEWPORT;
  vi.stubGlobal("document", {
    addEventListener() {},
    querySelector: (q) => (q === 'meta[name="viewport"]' ? metaEl : null),
    documentElement: { style: { touchAction: "" } },
  });
});

describe("S124 Warehouse-only page zoom", () => {
  it("index.html stays locked, matching LOCKED_VIEWPORT", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(html).toContain(`content="${LOCKED_VIEWPORT}"`);
  });
  it("entering lifts the lock: unlocked viewport, guard off", () => {
    const restore = allowPageZoom();
    expect(meta().getAttribute("content")).toBe(UNLOCKED_VIEWPORT);
    expect(meta().getAttribute("content")).not.toMatch(/maximum-scale|user-scalable/);
    expect(document.documentElement.style.touchAction).toBe("");
    expect(pageZoomAllowed()).toBe(true);
    restore();
  });
  it("leaving restores the locked viewport, stylesheet touch-action and guard", () => {
    const restore = allowPageZoom();
    restore();
    expect(meta().getAttribute("content")).toBe(LOCKED_VIEWPORT);
    expect(pageZoomAllowed()).toBe(false);
  });
  it("a stale restore cannot re-lock an open Warehouse (StrictMode / quick re-entry)", () => {
    const first = allowPageZoom();
    first();
    const second = allowPageZoom();
    first(); // stale
    expect(pageZoomAllowed()).toBe(true);
    expect(meta().getAttribute("content")).toBe(UNLOCKED_VIEWPORT);
    second();
    expect(meta().getAttribute("content")).toBe(LOCKED_VIEWPORT);
  });
  it("leaving keeps nudging until the visual viewport is back at 1x, then ends locked", () => {
    const frames = [];
    vi.stubGlobal("requestAnimationFrame", (f) => { frames.push(f); return frames.length; });
    const vv = { scale: 2.5 };
    vi.stubGlobal("window", { visualViewport: vv });
    const restore = allowPageZoom();
    restore();
    const run = () => { const f = frames.splice(0); f.forEach((x) => x()); };
    run(); run(); // still zoomed: keeps trying
    expect(frames.length).toBeGreaterThan(0);
    vv.scale = 1;
    for (let i = 0; i < 6; i++) run();
    expect(frames.length).toBe(0);
    expect(meta().getAttribute("content")).toBe(LOCKED_VIEWPORT);
  });
  it("gesturestart is blocked when locked and let through while Warehouse is open", () => {
    let handler;
    vi.stubGlobal("navigator", { maxTouchPoints: 5 });
    document.addEventListener = (t, h) => { if (t === "gesturestart") handler = h; };
    installGestureGuard();
    const ev = () => { const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; handler(e); return e.defaultPrevented; };
    expect(ev()).toBe(true);
    const restore = allowPageZoom();
    expect(ev()).toBe(false);
    restore();
    expect(ev()).toBe(true);
  });
  it("main.jsx still installs the S105 guard", () => {
    expect(readFileSync(new URL("./main.jsx", import.meta.url), "utf8")).toContain("installGestureGuard();");
  });
});

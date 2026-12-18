import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { allowPageZoom, pageZoomAllowed, LOCKED_VIEWPORT, UNLOCKED_VIEWPORT } from "./pageZoom.js";

// No jsdom in this repo: a tiny stand-in for the two DOM objects pageZoom touches.
let content;
const metaEl = { setAttribute: (_k, v) => { content = v; }, getAttribute: () => content };
const meta = () => metaEl;
beforeEach(() => {
  content = LOCKED_VIEWPORT;
  vi.stubGlobal("document", {
    querySelector: (q) => (q === 'meta[name="viewport"]' ? metaEl : null),
    documentElement: { style: { touchAction: "" } },
  });
});

describe("S124 Warehouse-only page zoom", () => {
  it("index.html stays locked, matching LOCKED_VIEWPORT", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(html).toContain(`content="${LOCKED_VIEWPORT}"`);
  });
  it("entering lifts the lock: unlocked viewport, touch-action auto, guard off", () => {
    const restore = allowPageZoom();
    expect(meta().getAttribute("content")).toBe(UNLOCKED_VIEWPORT);
    expect(meta().getAttribute("content")).not.toMatch(/maximum-scale|user-scalable/);
    expect(document.documentElement.style.touchAction).toBe("auto");
    expect(pageZoomAllowed()).toBe(true);
    restore();
  });
  it("leaving restores the locked viewport, stylesheet touch-action and guard", () => {
    const restore = allowPageZoom();
    restore();
    expect(meta().getAttribute("content")).toBe(LOCKED_VIEWPORT);
    expect(document.documentElement.style.touchAction).toBe("");
    expect(pageZoomAllowed()).toBe(false);
  });
});

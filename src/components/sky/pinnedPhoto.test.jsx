// The photo behind a held row must come back after the screen let go of the row and took it back at the same size: the stock
// locator does that while you type on a phone, and then the sizes showed through the search box (26 Dec 2026).
import { it, expect, vi, afterEach } from "vitest";
import React from "react";
import { create, act } from "react-test-renderer";
import PinnedPhoto from "./PinnedPhoto.jsx";

afterEach(() => vi.unstubAllGlobals());

it("follows the row when its holding place changes without a change of size", () => {
  let top = "70px", held = false, writes = 0, asked = 0; let headRow = false; const head = { toggleAttribute: (n, v) => { headRow = n === "data-row" && v; }, removeAttribute: () => { headRow = "gone"; } }; const on = {}, bg = { style: {} };
  const row = { getBoundingClientRect: () => ({ top: 70, left: 0, right: 390 }) };
  const strip = { style: {}, parentElement: row, getBoundingClientRect: row.getBoundingClientRect, toggleAttribute: (_, v) => { held = v; writes += 1; } };
  vi.stubGlobal("window", { scrollY: 0, getComputedStyle: () => { asked += 1; return { get top() { return top; } }; }, addEventListener: (n, f) => { on[n] = f; }, removeEventListener: () => {} });
  vi.stubGlobal("document", { documentElement: { clientWidth: 390 }, querySelector: () => head });
  const scroll = (y) => { window.scrollY = y; on.scroll(); return held; };
  let r; act(() => { r = create(<PinnedPhoto />, { createNodeMock: (e) => (e.props.className === "sky-pinned" ? strip : bg) }); });
  expect(scroll(0)).toBe(false);
  expect(scroll(190)).toBe(true);
  expect(headRow).toBe(true);          // the header gives up its soft edge, or it would lie over the top of the row
  top = "0px"; on.resize();            // let go of
  expect(scroll(191)).toBe(false);
  top = "70px";                        // taken back: no resize tells it
  expect(scroll(190)).toBe(true);
  expect(bg.style.top).toBe("-70px");
  const before = writes; for (let y = 200; y < 260; y += 1) scroll(y);
  expect([writes - before, asked]).toEqual([0, 1]);   // a scroll that changes nothing writes nothing
  act(() => r.unmount());
  expect(headRow).toBe("gone");
});

// It stands up to 40px past its row for its soft sides, but never past the screen: on six screens the whole page could be
// pushed sideways by that (26 Dec 2026).
it.each([[0, 390, 390, "0px", "0px"], [18, 372, 390, "-18px", "-18px"], [300, 1140, 1440, "-40px", "-40px"], [-40, 350, 390, "0px", "0px", 40]])(
  "ends at the screen's edge: row %i to %i on a screen of %i", (left, right, wide, l, r2, pushed = 0) => {
    const row = { getBoundingClientRect: () => ({ top: 70, left, right }) }, strip = { style: {}, parentElement: row, getBoundingClientRect: row.getBoundingClientRect, toggleAttribute: () => {} };
    vi.stubGlobal("window", { scrollY: 0, scrollX: pushed, getComputedStyle: () => ({ top: "70px" }), addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("document", { documentElement: { clientWidth: wide }, querySelector: () => null });
    let t; act(() => { t = create(<PinnedPhoto />, { createNodeMock: (e) => (e.props.className === "sky-pinned" ? strip : { style: {} }) }); });
    expect([strip.style.left, strip.style.right]).toEqual([l, r2]);
    act(() => t.unmount());
  });

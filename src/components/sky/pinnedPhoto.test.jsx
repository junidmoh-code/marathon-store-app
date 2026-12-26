// The photo behind a held row must come back after the screen let go of the row and took it back at the same size: the stock
// locator does that while you type on a phone, and then the sizes showed through the search box (26 Dec 2026).
import { it, expect, vi, afterEach } from "vitest";
import React from "react";
import { create, act } from "react-test-renderer";
import PinnedPhoto from "./PinnedPhoto.jsx";

afterEach(() => vi.unstubAllGlobals());

it("follows the row when its holding place changes without a change of size", () => {
  let top = "70px", held = false; const on = {}, bg = { style: {} };
  const row = { getBoundingClientRect: () => ({ top: 70, left: 0 }) };
  const strip = { parentElement: row, getBoundingClientRect: row.getBoundingClientRect, toggleAttribute: (_, v) => { held = v; } };
  vi.stubGlobal("window", { scrollY: 0, getComputedStyle: () => ({ top }), addEventListener: (n, f) => { on[n] = f; }, removeEventListener: () => {} });
  vi.stubGlobal("document", { documentElement: { clientWidth: 390 }, querySelector: () => null });
  const scroll = (y) => { window.scrollY = y; on.scroll(); return held; };
  let r; act(() => { r = create(<PinnedPhoto />, { createNodeMock: (e) => (e.props.className === "sky-pinned" ? strip : bg) }); });
  expect(scroll(0)).toBe(false);
  expect(scroll(190)).toBe(true);
  top = "0px"; on.resize();            // let go of
  expect(scroll(191)).toBe(false);
  top = "70px";                        // taken back: no resize tells it
  expect(scroll(190)).toBe(true);
  expect(bg.style.top).toBe("-70px");
  act(() => r.unmount());
});

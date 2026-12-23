// P24's two shared pieces: the QA-only switch for the same-writes jobs, and the window-scroll bridge.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavProvider, ScreenCtx } from "../nav";
import { guard, mayWrite, tested, useWindowIsPage } from "./P24-blackfriday-parts.jsx";

afterEach(() => vi.unstubAllGlobals());
describe("the write switch, outside the made-up-data build", () => {
  it("every write job is off, and its handler does nothing", () => {
    for (const a of ["approve", "reject", "reset", "use", "bulk", "undo", "approveBig", "notForSale", "undoRemove", "extend", "endSale", "generate", "repost", "sale"]) {
      expect(mayWrite(a)).toBe(false); expect(tested(a)).toBe(false);
    }
    const fn = vi.fn(); guard("approve", fn)(); expect(fn).not.toHaveBeenCalled();
  });
});


describe("the window-scroll bridge", () => {
  let win, realTo, realBy, el, nav;
  beforeEach(() => {
    realTo = vi.fn(); realBy = vi.fn();
    win = { scrollY: 7, scrollTo: realTo, scrollBy: realBy, dispatchEvent: vi.fn(), addEventListener() {}, removeEventListener() {} };
    vi.stubGlobal("window", win); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("Event", class { constructor(t) { this.type = t; } });
    const ls = new Set();
    el = { scrollTop: 300, scrollTo: vi.fn(), scrollBy: vi.fn(), addEventListener: (t, f) => ls.add(f), removeEventListener: (t, f) => ls.delete(f), fire: () => ls.forEach((f) => f()), ls };
    nav = { scrollers: new Map([[5, el]]) };
  });
  const Probe = () => { useWindowIsPage(true); return null; };
  const tree = (ctx) => <NavProvider nav={nav}><ScreenCtx.Provider value={ctx}><Probe /></ScreenCtx.Provider></NavProvider>;
  const real = () => { expect(win.scrollY).toBe(7); expect(win.scrollTo).toBe(realTo); expect(win.scrollBy).toBe(realBy); expect(el.ls.size).toBe(0); };
  const bridged = () => {
    expect(win.scrollY).toBe(300);
    win.scrollTo(0, 40); expect(el.scrollTo).toHaveBeenCalledWith(0, 40); win.scrollBy({ top: 5 }); expect(el.scrollBy).toHaveBeenCalledWith({ top: 5 });
    el.fire(); expect(win.dispatchEvent).toHaveBeenCalled();
  };

  it("on while the screen is on top in the tab in front, the real window on every way out", () => {
    let r;
    act(() => { r = create(tree({ id: 5, top: true, active: true })); });
    bridged();
    // Another tab comes in front: the screen stays alive, the window is the real one.
    act(() => { r.update(tree({ id: 5, top: true, active: false })); }); real();
    act(() => { r.update(tree({ id: 5, top: true, active: true })); }); bridged();
    // A screen pushed over it.
    act(() => { r.update(tree({ id: 5, top: false, active: false })); }); real();
    act(() => { r.update(tree({ id: 5, top: true, active: true })); }); bridged();
    // Closed.
    act(() => { r.unmount(); }); real();
  });

  it("does nothing when the page has no scroller yet", () => {
    nav = { scrollers: new Map() };
    let r; act(() => { r = create(tree({ id: 5, top: true, active: true })); }); real();
    act(() => { r.unmount(); }); real();
  });
});

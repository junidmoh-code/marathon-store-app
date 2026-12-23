// P24's two shared pieces: the QA-only switch for the same-writes jobs, and the window-scroll bridge.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavProvider, ScreenCtx } from "../nav";
import { NEVER_QA, TESTED, qaWrites, tested, useWindowIsPage } from "./P24-blackfriday-parts.jsx";

const store = (v) => ({ getItem: (k) => (k === "qa.p24.writes" ? v : null) });
afterEach(() => vi.unstubAllGlobals());

describe("the QA switch", () => {
  it("nothing is switched on for real yet", () => { expect([...TESTED]).toEqual([]); });
  it("off with no window at all", () => { vi.stubGlobal("window", undefined); expect(qaWrites()).toBe(false); expect(tested("approve")).toBe(false); });
  it("off on the preview and live: no made-up database, even with the setting", () => {
    vi.stubGlobal("window", { localStorage: store("1") });
    expect(qaWrites()).toBe(false); expect(tested("approve")).toBe(false); expect(tested("notForSale")).toBe(false);
  });
  it("off in the QA build without the setting", () => {
    vi.stubGlobal("window", { __qa: {}, localStorage: store(null) });
    expect(qaWrites()).toBe(false); expect(tested("reject")).toBe(false);
  });
  it("off when storage cannot be read", () => {
    vi.stubGlobal("window", { __qa: {}, get localStorage() { throw new Error("blocked"); } });
    expect(qaWrites()).toBe(false);
  });
  it("on in the QA build with the setting, but never what posts, pays or makes a photo", () => {
    vi.stubGlobal("window", { __qa: {}, localStorage: store("1") });
    expect(qaWrites()).toBe(true);
    for (const a of ["approve", "reject", "reset", "use", "bulk", "undo", "approveBig", "notForSale", "undoRemove", "extend", "endSale"]) expect(tested(a)).toBe(true);
    for (const a of ["generate", "findOnline", "repost", "postNow", "schedule", "sale", "replace"]) { expect(NEVER_QA.has(a)).toBe(true); expect(tested(a)).toBe(false); }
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

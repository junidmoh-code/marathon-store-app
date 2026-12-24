// "N new, tap to show" (C319): nothing is pushed, and a tap in the first 700 ms does nothing, as today's NewRowsBar.
import fs from "node:fs";
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-dom", async (real) => ({ ...(await real()), createPortal: (x) => x }));
import { ScreenCtx } from "../nav";
import { GUARD_MS, NewRows, useNewRowsTap } from "./newrows";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let r; const show = vi.fn();
const draw = (count, scr = { top: true, active: true }) => act(() => { const x = <ScreenCtx.Provider value={scr}><NewRows count={count} onShow={show} /></ScreenCtx.Provider>; if (r) r.update(x); else r = create(x); });
const bar = () => r.root.findAllByType("button"), tap = () => act(() => bar()[0].props.onClick()), wait = (ms) => vi.advanceTimersByTime(ms);
beforeEach(() => { vi.useFakeTimers(); show.mockClear(); vi.stubGlobal("document", { getElementById: () => ({}) }); });
afterEach(() => { act(() => r?.unmount()); r = null; vi.useRealTimers(); vi.unstubAllGlobals(); });

it("a tap in the first 700 ms does nothing; after that it shows them", () => {
  draw(0); expect(bar()).toHaveLength(0); draw(2); expect(bar()[0].children.join("")).toBe("2 new, tap to show");
  tap(); wait(GUARD_MS - 1); tap(); expect(show).not.toHaveBeenCalled(); wait(1); tap(); expect(show).toHaveBeenCalledTimes(1);
});
it("one more row does not start the wait again; a bar that went and came back does", () => {
  draw(1); wait(GUARD_MS); draw(2); tap(); expect(show).toHaveBeenCalledTimes(1);
  draw(0); draw(1); tap(); expect(show).toHaveBeenCalledTimes(1); wait(GUARD_MS); tap(); expect(show).toHaveBeenCalledTimes(2);
});
it("only while its screen is in front", () => { draw(1, { top: false, active: true }); expect(bar()).toHaveLength(0); draw(1, { top: true, active: false }); expect(bar()).toHaveLength(0); });
it("the tap alone, for a screen's own button", () => {
  let go; const Own = ({ n }) => { go = useNewRowsTap(n, show); return null; }; act(() => { r = create(<Own n={0} />); }); wait(GUARD_MS); go(); expect(show).not.toHaveBeenCalled();
  act(() => r.update(<Own n={3} />)); go(); expect(show).not.toHaveBeenCalled(); wait(GUARD_MS); go(); expect(show).toHaveBeenCalledTimes(1);
});
it("no screen calls showNew past the guard, and the wait is today's", () => {
  const at = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
  for (const f of ["P04-hublists", "P07-restock", "P22-photos-arrivals", "P24-blackfriday-candidates"]) { const t = at(`../screens/${f}.jsx`); expect(t, f).toMatch(/<NewRows count=|useNewRowsTap\(/); expect(t, f).not.toMatch(/onClick=\{[^}]*\.showNew/); }
  expect(at("../../components/shared/StableRow.jsx")).toContain(`GUARD_MS = ${GUARD_MS};`);
});

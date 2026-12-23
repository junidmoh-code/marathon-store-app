// ChipRow, and Escape in the kit's Alert (S145-REDESIGN). No jsdom here: see parts2.test.jsx.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const had = { window: globalThis.window, document: globalThis.document, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame }; let Alert, ChipRow, LeaveAlert, L;
beforeAll(async () => {
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) }); globalThis.document = { getElementById: () => null, querySelectorAll: () => [], activeElement: null }; globalThis.requestAnimationFrame = () => 0; globalThis.cancelAnimationFrame = () => {};
  ({ Alert } = await import("../kit")); ({ ChipRow } = await import("./chips")); ({ LeaveAlert } = await import("./leaveguard")); L = await import("./leave");
});
afterAll(() => { globalThis.window = had.window; globalThis.document = had.document; globalThis.requestAnimationFrame = had.raf; globalThis.cancelAnimationFrame = had.caf; });
let tree; const draw = (x) => act(async () => { if (tree) tree.update(x); else tree = TestRenderer.create(x); }); afterEach(async () => { await act(async () => { tree?.unmount(); }); tree = null; });
const press = (key = "Escape", more = {}) => { const e = new Event("keydown", { cancelable: true }); Object.assign(e, { key }, more); act(() => { window.dispatchEvent(e); }); return e.defaultPrevented; };

it("ChipRow, one choice: a tap picks; only clearable gives null; a count is shown, also 0", async () => {
  const pick = vi.fn(); const see = (p) => draw(<ChipRow label="Tag" options={[["all", "All"], ["new", "New", 0]]} value="new" onChange={pick} {...p} />); await see({}); const b = () => tree.root.findAllByType("button");
  expect(b().map((x) => x.props["aria-pressed"])).toEqual([false, true]); expect(b()[1].findByType("small").children).toEqual(["0"]); b()[0].props.onClick(); b()[1].props.onClick(); expect(pick.mock.calls).toEqual([["all"], ["new"]]);
  await see({ clearable: true }); b()[1].props.onClick(); expect(pick).toHaveBeenLastCalledWith(null); await see({ disabled: true }); expect(b().every((x) => x.props.disabled)).toBe(true);
});

it("ChipRow, several: adds and takes away in the order of the options, and keeps a value it does not know", async () => {
  const pick = vi.fn(); const value = Object.freeze(["c", "gone"]); await draw(<ChipRow multiple options={[{ value: "a", label: "A" }, { value: "b", label: "B", disabled: true }, { value: "c", label: "C" }]} value={value} onChange={pick} />); const b = tree.root.findAllByType("button");
  b[0].props.onClick(); expect(pick).toHaveBeenLastCalledWith(["a", "c", "gone"]); b[2].props.onClick(); expect(pick).toHaveBeenLastCalledWith(["gone"]); expect(b[1].props.disabled).toBe(true);
});

it("Alert: Escape is its Cancel, and only that", async () => {
  const no = vi.fn(), yes = vi.fn(); const see = (open, buttons) => draw(<Alert open={open} title="Sure?" buttons={buttons} />); const two = [{ text: "Cancel", onClick: no }, { text: "Yes", onClick: yes }];
  await see(false, two); expect(press()).toBe(false); expect(no).not.toHaveBeenCalled();
  await see(true, two); expect(press("Enter")).toBe(false); expect(press("Escape", { repeat: true })).toBe(false); expect(press("Escape", { isComposing: true })).toBe(false); expect(no).not.toHaveBeenCalled(); expect(press()).toBe(true); expect(no).toHaveBeenCalledTimes(1);
  await see(true, [two[1], two[0]]); press(); expect(no).toHaveBeenCalledTimes(2);                                  // wherever it stands
  await see(true, [{ ...two[0], disabled: true }, two[1]]); expect(press()).toBe(false); expect(no).toHaveBeenCalledTimes(2);      // busy: as its button
  await see(true, [{ text: "Keep It", cancel: true, onClick: no }, two[1]]); press(); expect(no).toHaveBeenCalledTimes(3);
  const wrong = vi.fn(); await see(true, [{ text: "Wrong Store", onClick: wrong }, two[1]]); expect(press()).toBe(false); await see(true, [{ text: "OK", onClick: wrong }]); expect(press()).toBe(false); expect(wrong).not.toHaveBeenCalled(); expect(yes).not.toHaveBeenCalled();
  await see(false, two); press(); expect(no).toHaveBeenCalledTimes(3);
});

it("Alert: with two open, Escape reaches only the later one", async () => {
  const a = vi.fn(), b = vi.fn(), one = (open, f) => <Alert open={open} title="?" buttons={[{ text: "Cancel", onClick: f }]} />; await draw(<>{one(true, a)}{one(false, b)}</>); await draw(<>{one(true, a)}{one(true, b)}</>);
  press(); expect([a.mock.calls.length, b.mock.calls.length]).toEqual([0, 1]); await draw(<>{one(true, a)}{one(false, b)}</>); press(); expect(a).toHaveBeenCalledTimes(1);
});

it("unsaved work: Escape is Keep Editing", async () => {
  await draw(<LeaveAlert />); const g = L.addGuard({ screen: 7, words: () => ({ title: "T", message: "M", leaveText: "Discard" }) }), go = vi.fn(); await act(async () => { L.mayLeave([7], go); }); expect(L.currentAsk()).toBeTruthy();
  press(); expect(L.currentAsk()).toBe(null); expect(go).not.toHaveBeenCalled(); expect(L.anyDirty()).toBe(true); act(() => { g.off(); });
});

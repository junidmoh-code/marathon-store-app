// A window that is closing takes no more keys. (24 Dec 2026: Enter twice on "Send to Marathon PE" placed the order twice, because the
// alert keeps its last buttons for 200 ms while it fades, and those do not know that placing has begun.)
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-dom", async (real) => ({ ...(await real()), createPortal: (node) => node }));
import { Alert, Sheet } from "./kit";

beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (f) => setTimeout(f, 0)); vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("window", { innerWidth: 1280, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("document", { body: {}, activeElement: null, getElementById: () => ({}), querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const hold = (root) => root.root.findAll((n) => n.type === "div" && n.props.className === "nx-hold");
const step = (ms) => act(async () => { vi.advanceTimersByTime(ms); });
const alive = (root) => { const p = hold(root)[0].props; return p.inert === undefined && p.onClickCapture === undefined; };
/** Does a closing window stop a press? inside: on one of its own buttons, not on a window opened from inside it. */
const stops = (root, inside) => { const e = { currentTarget: { contains: () => inside }, target: {}, preventDefault: vi.fn(), stopPropagation: vi.fn() }; hold(root)[0].props.onClickCapture(e); return e.stopPropagation.mock.calls.length === 1; };

for (const [name, draw, gone] of [
  ["an alert", (open) => <Alert open={open} title="This order ships to Marathon PE" buttons={[{ text: "Send to Marathon PE", onClick() {} }]} />, 200],
  ["a sheet", (open) => <Sheet open={open} onClose={() => {}} title="Checkout">text</Sheet>, 480],
]) it(`${name} is deaf from the moment it closes, and usable again when it reopens`, async () => {
  let root; await act(async () => { root = create(draw(true)); });
  expect(alive(root)).toBe(true); await step(20); expect(alive(root)).toBe(true);                 // also before it has slid in
  await act(async () => { root.update(draw(false)); });
  expect(hold(root)).toHaveLength(1); expect(hold(root)[0].props.inert).toBe("");                  // still drawn
  expect([stops(root, true), stops(root, false)]).toEqual([true, false]);
  await act(async () => { root.update(draw(true)); }); expect(alive(root)).toBe(true); await step(20); expect(alive(root)).toBe(true);
  await act(async () => { root.update(draw(false)); }); await step(gone + 20);
  expect(hold(root)).toHaveLength(0);
  await act(async () => { root.unmount(); });
});

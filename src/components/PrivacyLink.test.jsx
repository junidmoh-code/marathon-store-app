// Signed out nobody listens for Back yet: the privacy page is its own step in the history, so Back closes it and never leaves the app.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
vi.mock("react-dom", () => ({ createPortal: (x) => x }));
vi.mock("../utils/lazyScreen.jsx", () => ({ lazyScreen: () => () => null }));
import { PrivacyLink } from "./PrivacyLink.jsx";

let steps, ears, tree;
const history = { pushState: (s) => steps.push(s), back: vi.fn(() => { steps.pop(); ears.forEach((f) => f()); }) };   // Back, whoever presses it
const page = () => tree.root.findAll((n) => n.props.role === "dialog" && n.type === "div")[0];
const tap = (label) => act(async () => tree.root.findAll((n) => n.type === "button" && (n.props["aria-label"] === label || n.props.children === label))[0].props.onClick());
beforeEach(async () => {
  steps = ["sign-in"]; ears = new Set(); history.back.mockClear();
  vi.stubGlobal("document", { getElementById: () => ({}) });
  vi.stubGlobal("window", { history, location: { href: "/" }, addEventListener: (n, f) => n === "popstate" && ears.add(f), removeEventListener: (n, f) => ears.delete(f) });
  await act(async () => { tree = TestRenderer.create(<PrivacyLink />); });
});
afterEach(async () => { await act(async () => tree.unmount()); vi.unstubAllGlobals(); });

it("Back closes the page and stays on the sign-in screen; it can be opened again", async () => {
  for (let k = 0; k < 2; k++) {
    await tap("Privacy policy"); expect(page()).toBeTruthy(); expect(steps).toHaveLength(2);
    await act(async () => history.back());
    expect(page()).toBeUndefined(); expect(steps).toEqual(["sign-in"]); expect(ears.size).toBe(0);
  }
});
it("the cross is that same one step, also when it is tapped twice before the browser has moved", async () => {
  await tap("Privacy policy");
  history.back.mockImplementationOnce(() => {}); await tap("Close"); await tap("Close");
  expect(history.back).toHaveBeenCalledTimes(1);
});

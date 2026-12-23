// The ways out to today's app on the You screen and on the not-built page: off while a cart or an order on its way would be lost.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ shop: null, old: null, subs: new Set(), app: { access: { canOpen: () => false, cards: new Set() }, permRecord: {} } }));
vi.mock("../engine", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useRoot: () => h.app, useHome: () => null, useShop: () => useSyncExternalStore((f) => { h.subs.add(f); return () => h.subs.delete(f); }, () => h.shop), shopNow: () => h.shop };
});
vi.mock("../nav", () => ({ useNav: () => ({ push() {}, pop() {} }), useScreen: () => ({ id: "1", active: true, canBack: true }) }));
vi.mock("../kit", async (real) => ({ ...(await real()), Page: ({ children }) => <main>{children}</main> }));
vi.mock("../registry", async (real) => ({ ...(await real()), openOldApp: (...a) => h.old(...a) }));
vi.mock("./settings", () => ({ SignOutRow: () => null }));
vi.mock("./lead-frame-notes", () => ({ InstallNotes: () => null }));
vi.mock("./find", () => ({ useFind: () => ({}) }));
vi.mock("./shared", () => ({ Avatar: () => null, ProductPic: () => null, clock: () => "", initials: () => "T", personName: () => "Test" }));
vi.mock("../../utils/useMySections", () => ({ useMySections: () => ({ canSee: () => true, registry: {} }) }));
vi.mock("../../utils/sectionRouting", () => ({ orderIsAtHub: () => false, warehouseHubGroups: () => [] }));

import { OrdersHome, YouHome } from "./homes";
import { NotBuilt } from "./notbuilt";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const FIRST = "Place the order or empty the cart first.";
let r; const draw = (el) => { act(() => { r = create(el); }); };
const out = () => r.root.findAll((n) => n.type === "button" && n.props["data-act"] === "current-app")[0];
const text = () => JSON.stringify(r.toJSON());
const shop = (v) => act(() => { h.shop = v; h.subs.forEach((f) => f()); });
beforeEach(() => { h.shop = null; h.old = vi.fn(); });
afterEach(() => { act(() => r?.unmount()); r = null; });

describe.each([
  ["You: Open the Current App", () => <YouHome />, ["", undefined]],
  ["not built: Open in the Current App", () => <NotBuilt screenKey="orders.track" hash="#from-a-link" />, ["orders.track", "#from-a-link"]],
])("%s", (_, el, args) => {
  it.each([["the shop is not open", null], ["the cart is empty", { cart: [], submitting: false }]])("opens the same place as before when %s", (_, S) => {
    h.shop = S; draw(el()); expect(out().props.disabled).toBeFalsy(); expect(text()).not.toContain(FIRST);
    act(() => out().props.onClick()); expect(h.old.mock.calls).toEqual([args]);
  });
  it.each([["something is in the cart", { cart: [{}], submitting: false }], ["an order is being placed", { cart: [], submitting: true }]])("is off, says why, and a tap that still arrives goes nowhere while %s", (_, S) => {
    h.shop = S; draw(el()); expect(out().props.disabled).toBe(true); expect(text()).toContain(FIRST);
    act(() => out().props.onClick()); expect(h.old).not.toHaveBeenCalled();
  });
  it("a cart that fills between drawing and tapping is not lost", () => { h.shop = { cart: [], submitting: false }; draw(el()); const b = out(); h.shop = { cart: [{}], submitting: false }; act(() => b.props.onClick()); expect(h.old).not.toHaveBeenCalled(); });
  it("follows the cart while it is open", () => {
    draw(el()); shop({ cart: [{}], submitting: false }); expect(out().props.disabled).toBe(true); act(() => out().props.onClick()); expect(h.old).not.toHaveBeenCalled();
    shop({ cart: [], submitting: false }); expect(out().props.disabled).toBeFalsy(); expect(text()).not.toContain(FIRST); act(() => out().props.onClick()); expect(h.old).toHaveBeenCalledTimes(1);
  });
});

it("Orders Settings has a row only when there is a screen behind it", () => {
  const was = h.app, rows = () => r.root.findAll((n) => n.type === "button" && n.props["data-to"] === "orders.settings").length;
  try { for (const there of [true, false]) { h.app = { access: { canOpen: (k) => k === "orders.settings", cards: new Set() }, orders: [], drawn: (k) => there && k === "orders.settings" }; draw(<OrdersHome />); expect(rows()).toBe(there ? 1 : 0); act(() => r.unmount()); } } finally { h.app = was; }
});

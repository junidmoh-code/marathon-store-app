// The way to today's app: there while any job is off, gone when all have passed, off while a cart would be lost, and every
// screen that uses it names a place today's app has.
import fs from "node:fs";
import React from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ old: vi.fn(), drawn: null, now: null }));
vi.mock("../registry", async (real) => ({ ...(await real()), openOldApp: h.old }));
vi.mock("../engine", () => ({ useShop: () => h.drawn, shopNow: () => h.now }));
import { SCREENS } from "../registry";
import { CurrentAppRow } from "./currentapp";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const CART = { cart: [{}], submitting: false }, PLACING = { cart: [], submitting: true }, EMPTY = { cart: [], submitting: false };
const FIRST = "Place the order or empty the cart first.", USUAL = "Some buttons here are switched off";
const draw = (may) => { let r; act(() => { r = create(<CurrentAppRow screen="orders.layby" may={may} />); }); return r; };
const words = (r, text) => r.root.findAll((n) => n.type === "span" && n.children.some((c) => typeof c === "string" && c.startsWith(text)))[0];
const shop = (S) => { h.drawn = S; h.now = S; };
beforeEach(() => { h.old.mockClear(); shop(null); });

it.each([["the shop not open", null], ["an empty cart", EMPTY]])("is shown while any job is off, and with %s opens that screen in today's app", (_, S) => {
  shop(S); const r = draw([true, false]), b = r.root.findByType("button"); expect(b.props.disabled).toBeFalsy(); expect(words(r, FIRST)).toBeUndefined();
  act(() => b.props.onClick()); expect(h.old.mock.calls).toEqual([["orders.layby", undefined]]);
});
it.each([["something in the cart", CART], ["an order being placed", PLACING]])("with %s it is off, says why, and a tap goes nowhere", (_, S) => {
  shop(S); const r = draw([false]), b = r.root.findByType("button"); expect(b.props.disabled).toBe(true); expect(words(r, FIRST)).toBeTruthy();
  expect(words(r, USUAL).props.style.visibility).toBe("hidden"); expect(words(r, USUAL).props.style.gridArea).toBe(words(r, FIRST).props.style.gridArea);   // still there, so as tall as before
  act(() => b.props.onClick()); expect(h.old).not.toHaveBeenCalled();
});
it("a cart that fills between drawing and tapping is not lost", () => {
  shop(EMPTY); const b = draw([false]).root.findByType("button"); expect(b.props.disabled).toBeFalsy();
  h.now = CART; act(() => b.props.onClick()); h.now = PLACING; act(() => b.props.onClick()); expect(h.old).not.toHaveBeenCalled();
});
it("is gone when every job has passed", () => { for (const S of [null, CART]) { shop(S); expect(draw([true, true]).toJSON()).toBe(null); } });
it("every screen that uses it names a screen today's app can open", () => {
  const dir = "src/next/screens/", keys = fs.readdirSync(dir).filter((f) => /\.jsx$/.test(f) && !/\.test\./.test(f)).flatMap((f) => [...fs.readFileSync(dir + f, "utf8").matchAll(/<CurrentAppRow screen="([^"]+)"/g)].map((m) => m[1]));
  expect(keys.length).toBeGreaterThan(0);
  for (const k of keys) expect([k, !!(SCREENS[k]?.role || SCREENS[k]?.hash)]).toEqual([k, true]);
});

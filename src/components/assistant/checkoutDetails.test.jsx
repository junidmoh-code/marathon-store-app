// Closing the Checkout loses nothing; a placed order, or an empty cart, empties it (Junid, 26 Dec 2026).
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";
import { useCheckoutDetails } from "./checkoutDetails.js";

function mount(first = { hasCustomer: true, submitting: false }) {
  let c; const Probe = (p) => { c = useCheckoutDetails(p); return null; };
  let t; act(() => { t = TestRenderer.create(<Probe {...first} />); });
  const type = () => act(() => { c.showCheckout(); c.setCustomerName("Test Person"); c.setCustomerPhone("0700000000"); c.setMarketingOptIn(false); });
  return { get: () => c, type, set: (p) => act(() => t.update(<Probe {...first} {...p} />)), run: (f) => act(() => f(c)) };
}
const typed = { customerName: "Test Person", customerPhone: "0700000000", marketingOptIn: false };
const emptied = { customerName: "", customerPhone: "", marketingOptIn: true };

describe("the checkout's details", () => {
  it("closing keeps everything typed", () => {
    const m = mount(); m.type(); m.run((c) => c.hideCheckout()); expect(m.get()).toMatchObject({ checkoutOpen: false, ...typed });
    m.run((c) => c.showCheckout()); expect(m.get()).toMatchObject({ checkoutOpen: true, ...typed });
  });
  it("a placed order empties them", () => { const m = mount({ hasCustomer: true, submitting: true }); m.type(); m.run((c) => c.finishCheckout()); expect(m.get()).toMatchObject({ checkoutOpen: false, ...emptied }); });
  it("the last customer line leaving the cart empties them, open or closed", () => {
    const m = mount(); m.type(); m.set({ hasCustomer: false }); expect(m.get()).toMatchObject({ checkoutOpen: true, ...emptied });
    const n = mount(); n.type(); n.run((c) => c.hideCheckout()); n.set({ hasCustomer: false }); expect(n.get()).toMatchObject(emptied);
  });
  it("details typed before the first item is added stay", () => { const m = mount({ hasCustomer: false, submitting: false }); m.type(); m.set({ hasCustomer: true }); expect(m.get()).toMatchObject(typed); });
  it("does not close while the order is being placed", () => { const m = mount(); m.type(); m.set({ submitting: true }); m.run((c) => c.hideCheckout()); expect(m.get()).toMatchObject({ checkoutOpen: true, ...typed }); });
  it("the app closes it only through this file (\"Wrong store\" too)", () => {
    const app = appSource(); expect(app).not.toMatch(/setCheckoutOpen|closeCheckout\b/); expect(app).toContain("setDestConfirm(null); hideCheckout();");
  });
});

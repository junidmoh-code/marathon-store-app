import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer from "react-test-renderer";
import { DisplaySellPrompt } from "./DisplaySell.jsx";

const text = (r) => JSON.stringify(r.toJSON());
const P = { name: "Nike Shox Grey Volt" };

describe("S95 out-size pop-up", () => {
  it("names the shop and offers the Display Partner request", () => {
    const onOrder = vi.fn();
    const r = TestRenderer.create(<DisplaySellPrompt prompt={{ product: P, size: "5", lastPair: true, outSize: true, stores: ["Marathon PE"], openRequest: false }} onOrder={onOrder} onClose={() => {}} />);
    expect(text(r)).toContain("Display is the last pair");
    expect(text(r)).toContain("On display at Marathon PE.");
    r.root.findByProps({ "data-testid": "order-display-pair" }).props.onClick();
    expect(onOrder).toHaveBeenCalledTimes(1);
  });
  it("an open request is said, and no request button is offered", () => {
    const r = TestRenderer.create(<DisplaySellPrompt prompt={{ product: P, size: "5", lastPair: true, outSize: true, stores: ["Trophy"], openRequest: true }} onOrder={() => {}} onClose={() => {}} />);
    expect(text(r)).toContain("already open");
    expect(r.root.findAllByProps({ "data-testid": "order-display-pair" }).length).toBe(0);
  });

  const base = { product: P, size: "5", lastPair: true, outSize: true, stores: ["Trophy"], openRequest: false };
  it("S108: both buttons; Show alternatives writes nothing, Request display requests", () => {
    const onOrder = vi.fn(), onShowAlternatives = vi.fn();
    const r = TestRenderer.create(<DisplaySellPrompt prompt={{ ...base, showAlternatives: () => {} }} onOrder={onOrder} onShowAlternatives={onShowAlternatives} onClose={() => {}} />);
    expect(text(r)).toContain("Show alternatives");
    expect(text(r)).toContain("Request display");
    r.root.findByProps({ "data-testid": "display-show-alternatives" }).props.onClick();
    expect(onShowAlternatives).toHaveBeenCalledTimes(1);
    expect(onOrder).not.toHaveBeenCalled();
    r.root.findByProps({ "data-testid": "order-display-pair" }).props.onClick();
    expect(onOrder).toHaveBeenCalledTimes(1);
    expect(onShowAlternatives).toHaveBeenCalledTimes(1);
  });
  it("S108: open request still offers Show alternatives and OK, no request button", () => {
    const r = TestRenderer.create(<DisplaySellPrompt prompt={{ ...base, openRequest: true, showAlternatives: () => {} }} onOrder={() => {}} onShowAlternatives={() => {}} onClose={() => {}} />);
    expect(r.root.findAllByProps({ "data-testid": "display-show-alternatives" }).length).toBe(1);
    expect(r.root.findAllByProps({ "data-testid": "display-request-already-open" }).length).toBe(1);
    expect(r.root.findAllByProps({ "data-testid": "order-display-pair" }).length).toBe(0);
  });
  it("S108: a plain last-pair prompt has no Show alternatives and keeps its label", () => {
    const r = TestRenderer.create(<DisplaySellPrompt prompt={{ product: P, size: "5", lastPair: true }} onOrder={() => {}} onShowAlternatives={() => {}} onClose={() => {}} />);
    expect(r.root.findAllByProps({ "data-testid": "display-show-alternatives" }).length).toBe(0);
    expect(text(r)).toContain("Request display partner");
  });
  it("S108: out-size buttons are phone-sized", () => {
    const r = TestRenderer.create(<DisplaySellPrompt prompt={{ ...base, showAlternatives: () => {} }} onOrder={() => {}} onShowAlternatives={() => {}} onClose={() => {}} />);
    for (const id of ["display-show-alternatives", "order-display-pair"]) {
      const st = r.root.findByProps({ "data-testid": id }).props.style;
      expect(st.fontSize).toBeGreaterThanOrEqual(16);
      expect(st.minHeight).toBeGreaterThanOrEqual(48);
    }
  });
});

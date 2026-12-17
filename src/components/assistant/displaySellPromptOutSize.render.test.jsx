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
});

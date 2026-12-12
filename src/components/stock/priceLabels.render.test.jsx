import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { describe, it, expect, vi } from "vitest";

const sent = vi.hoisted(() => []);
vi.mock("./printers", () => ({
  TRANSPORTS: [{ id: "phomemo", label: "Phomemo", supported: () => true }],
  defaultTransportId: () => "phomemo",
  rememberTransport: () => {},
}));
vi.mock("./printers/priceLabel", async (orig) => ({
  ...(await orig()),
  printPriceLabels: async (args) => { sent.push(args); return { ok: true, printed: 1, routeLabel: "x" }; },
}));
vi.mock("./PrinterStatus", () => ({ default: () => null }));

import PriceLabels from "./PriceLabels.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
const KEY = "marathon.priceLabels.lines";

describe("Price Labels card", () => {
  it("prints the ticked lines together and keeps the list across a reload", async () => {
    mem.set(KEY, JSON.stringify([
      { id: "a", name: "Bag", price: "300", count: "1", on: true },
      { id: "b", name: "Something", price: "20", count: "50", on: true },
    ]));
    let r;
    await act(async () => { r = TestRenderer.create(<PriceLabels onExit={() => {}} />); });
    const byLabel = (label) => r.root.find((n) => n.type !== "label" && n.props["aria-label"] === label);
    const buttons = () => r.root.findAllByType("button");
    const printBtn = () => buttons().find((b) => /^Print/.test(String(b.props.children)));
    const all = () => r.root.findAll((n) => n.type === "input" && n.props.type === "checkbox")[0];
    expect(printBtn().props.children).toBe("Print 51 labels");
    await act(async () => printBtn().props.onClick());
    expect(sent[0].lines.map((l) => l.name)).toEqual(["Bag", "Something"]);

    await act(async () => byLabel("Print line 2").props.onChange({ target: { checked: false } }));
    expect(printBtn().props.children).toBe("Print 1 label");
    await act(async () => all().props.onChange({ target: { checked: true } }));
    expect(printBtn().props.children).toBe("Print 51 labels");

    await act(async () => buttons().find((b) => b.props.children === "+ Add line").props.onClick());
    expect(printBtn().props.children).toBe("Print 51 labels");
    await act(async () => byLabel("Remove line 1").props.onClick());
    expect(printBtn().props.children).toBe("Print 50 labels");
    expect(JSON.parse(mem.get(KEY))).toHaveLength(2);
    act(() => r.unmount());
  });
});

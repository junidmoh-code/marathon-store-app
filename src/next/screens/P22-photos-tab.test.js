// Opening Style Kit or AI Spend remembers the AI Studio tool on this device, as tapping it does today
// (usePersistedTab("aistudio") → localStorage "tabState:aistudio"). Nothing else is written.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_TOOL_KEY, rememberAiTool, useAiTool } from "./P22-photos-tab.js";

let store;
beforeEach(() => { store = new Map(); vi.stubGlobal("localStorage", { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => store.delete(k) }); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(() => { vi.unstubAllGlobals(); });

function Opened({ id, on }) { useAiTool(id, on); return null; }

describe("the AI Studio tool on this device", () => {
  it("is today's key and value", () => {
    rememberAiTool("spend");
    expect(AI_TOOL_KEY).toBe("tabState:aistudio");
    expect([...store]).toEqual([["tabState:aistudio", "spend"]]);
  });

  it("opening Style Kit writes stylekit once; a viewer without the tool writes nothing", async () => {
    let r;
    await act(async () => { r = create(React.createElement(Opened, { id: "stylekit", on: true })); });
    await act(async () => { r.update(React.createElement(Opened, { id: "stylekit", on: true })); });
    expect([...store]).toEqual([["tabState:aistudio", "stylekit"]]);
    await act(async () => { r.unmount(); });
    store.clear();
    await act(async () => { r = create(React.createElement(Opened, { id: "spend", on: false })); });
    expect([...store]).toEqual([]);
    await act(async () => { r.unmount(); });
  });

  it("no storage (private Safari): nothing breaks", () => {
    vi.stubGlobal("localStorage", { setItem: () => { throw new Error("blocked"); } });
    expect(() => rememberAiTool("stylekit")).not.toThrow();
  });
});

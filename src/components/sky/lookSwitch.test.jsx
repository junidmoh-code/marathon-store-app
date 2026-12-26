// The Look tiles (Junid, 26 Dec 2026): three buttons of their own, the one in use said and ticked, a tap changes it at once.
import React from "react";
import { describe, it, expect, afterAll } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import LookSwitch from "./LookSwitch.jsx";
import { SKIN_KEY } from "../../theme/skin.js";

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
afterAll(() => { delete globalThis.localStorage; });

describe("the Look tiles", () => {
  it("say which look is in use, and a tap changes it and keeps it", () => {
    let t; act(() => { t = TestRenderer.create(<LookSwitch />); });
    const tiles = () => t.root.findAll((n) => n.type === "button" && n.props.role === "radio");
    const name = (b) => b.findByType("span").props.children;
    const inUse = () => tiles().filter((b) => b.props["aria-checked"]).map(name);
    const ticked = () => tiles().filter((b) => b.findAll((n) => n.props.className === "lk-tile__tick").length).map(name);
    expect(tiles().map(name)).toEqual(["Day", "Night", "Automatic"]);
    expect(inUse()).toEqual(["Automatic"]);
    for (const [label, key] of [["Night", "night"], ["Day", "day"], ["Automatic", "auto"]]) {
      act(() => tiles().find((b) => name(b) === label).props.onClick());
      expect(inUse()).toEqual([label]);
      expect(ticked()).toEqual([label]);
      expect(kept.get(SKIN_KEY)).toBe(key);
    }
  });
});

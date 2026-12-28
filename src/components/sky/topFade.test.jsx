import { describe, it, expect } from "vitest";
import React from "react";
import { act, create } from "react-test-renderer";
import { readFileSync } from "node:fs";
import TopFade from "./TopFade.jsx";

const read = (f) => readFileSync(f, "utf8");
const mount = () => {
  const list = {};
  const el = { style: {}, nextElementSibling: list, getBoundingClientRect: () => ({ top: 160, left: 30 }) }, bg = { style: {} };
  const had = [globalThis.window, globalThis.document]; globalThis.window ??= { addEventListener() {}, removeEventListener() {} }; globalThis.document ??= { documentElement: { clientWidth: 1440 } };
  let r; act(() => { r = create(<TopFade />, { createNodeMock: (e) => (e.props.className === "sky-bg" ? bg : el) }); });
  return { bg, end: () => { act(() => r.unmount()); [globalThis.window, globalThis.document] = had; } };
};

describe("the soft top edge of the Order list on a laptop", () => {
  it("shows the background exactly where it is", () => {
    const m = mount(); expect(m.bg.style.top).toBe("-160px"); expect(m.bg.style.left).toBe("-30px"); m.end();
  });
  it("stands right before the list, and the list wears no mask", () => {
    const av = read("src/screens/AssistantView.jsx");
    expect(av).toMatch(/<TopFade className="ad-fade" \/>\}\s*<div className="ad-scroll"/);
    expect(av.match(/\n\.ad-scroll\{([^}]*)\}/)[1]).not.toMatch(/mask/);
    expect(read("src/components/sky/TopFade.jsx")).toContain("pointer-events:none");
  });
});

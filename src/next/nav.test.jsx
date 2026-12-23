// The frame rests when nothing happens. (23 Dec 2026: it drew itself again without end, which used the battery and broke the edge swipe.)
import React, { useState } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useNavState } from "./nav";

const SHOP = { key: "shop", root: "shop.browse" }, YOU = { key: "you", root: "you.home" };
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, history: { pushState() {} } }); });
afterEach(() => vi.unstubAllGlobals());

it("does not draw again by itself, also after tabs arrive", async () => {
  let draws = 0, nav, addTab, root;
  function Frame() { const [tabs, setTabs] = useState([SHOP]); addTab = () => setTabs([SHOP, YOU]); nav = useNavState(tabs, { tab: "shop", keys: [] }); draws += 1; return null; }
  await act(async () => { root = create(<Frame />); });
  await act(async () => { addTab(); });
  expect(nav.stacks.you[0].key).toBe("you.home");
  const before = draws;
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  expect(draws).toBe(before); expect(draws).toBeLessThan(8);
  await act(async () => { nav.push("shop.settings"); });
  expect(nav.stacks.shop.map((x) => x.key)).toEqual(["shop.browse", "shop.settings"]);
  await act(async () => { root.unmount(); });
});

// @vitest-environment jsdom
// Restock (P07-restock): one row per Source tab this person sees, and a row opens
// that same tab in today's app. Made-up tabs; the kit is drawn plainly here.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const S = { value: null };
const calls = [];
vi.mock("../hosts/P07-restock", () => ({ useSource: () => S.value }));
vi.mock("../registry", () => ({ openOldApp: (...a) => calls.push(["open", ...a]) }));
vi.mock("../kit", () => ({
  Page: ({ title, children }) => <main data-title={title}>{children}</main>,
  Group: ({ header, footer, children }) => <section data-header={header || ""}>{children}{footer && <p>{footer}</p>}</section>,
  Row: ({ title, onClick, icon, chevron, ...p }) => <button type="button" data-icon={icon} onClick={onClick} {...p}>{title}</button>,
  SkeletonRows: () => <div data-testid="skeleton" />,
}));
const { Restock } = await import("./P07-restock.jsx");

const TABS = [
  { key: "hub1refill", label: "Hub 1 Refill", loc: "hub1", kind: "hub" },
  { key: "clothing", label: "Hub 2 Refill", loc: "hub2", kind: "hub" },
  { key: "loc:marathon-pine", label: "Pine", loc: "marathon-pine", kind: "shop" },
  { key: "refillhistory", label: "Refill History", loc: null, kind: "history" },
];
let box, root;
beforeEach(() => { calls.length = 0; box = document.createElement("div"); document.body.appendChild(box); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); });

it("shows loading until the Source engine is there", async () => {
  S.value = null;
  await act(async () => root.render(<Restock />));
  expect(box.querySelector("[data-testid=skeleton]")).toBeTruthy();
});

it("lists every tab in Source's own order, history apart", async () => {
  S.value = { sourceTabs: TABS, tab: "clothing", setTab: (k) => calls.push(["tab", k]) };
  await act(async () => root.render(<Restock />));
  const groups = [...box.querySelectorAll("section")];
  expect([...groups[0].querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Hub 1 Refill", "Hub 2 Refill", "Pine"]);
  expect([...groups[1].querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Refill History"]);
  expect([...box.querySelectorAll("button")].map((b) => b.dataset.icon)).toEqual(["restock", "restock", "shop", "clock"]);
});

it("a row remembers that tab first, then opens Source in today's app", async () => {
  S.value = { sourceTabs: TABS, tab: "hub1refill", setTab: (k) => calls.push(["tab", k]) };
  await act(async () => root.render(<Restock />));
  await act(async () => box.querySelector("[data-act='open-loc:marathon-pine']").click());
  expect(calls).toEqual([["tab", "loc:marathon-pine"], ["open", "stock.restock"]]);
  calls.length = 0;
  await act(async () => box.querySelector("[data-act=open-refillhistory]").click());
  expect(calls).toEqual([["tab", "refillhistory"], ["open", "stock.restock"]]);
});

// Overstock stands still (Junid, 27 Dec 2026): stock that changes elsewhere re-sorts the data, never the cards on the screen.
import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
let stock = {};
vi.mock("../../firebase", () => ({ database: {} }));
vi.mock("firebase/database", () => ({ get: vi.fn(async () => ({ val: () => ({}) })), orderByChild: vi.fn(), query: vi.fn(), ref: vi.fn(), startAt: vi.fn() }));
vi.mock("./useStock", () => ({ useStockCells: () => stock }));
vi.mock("./useAttentionLists", () => ({ useAttentionLists: () => ({ lists: [], addToList: () => {}, removeFromList: () => {} }) }));
vi.mock("../shared/PrimaryPhoto.jsx", () => ({ PrimaryPhoto: () => null }));
import AttentionView from "./AttentionView.jsx";
import { _setBarGuardMsForTests } from "../shared/StableRow.jsx";
_setBarGuardMsForTests(-1);
const cells = (o) => ({ central: Object.fromEntries(Object.entries(o).map(([id, qty]) => [id, { M: { qty } }])) });
const products = ["a", "b", "c", "n"].map((id) => ({ id, name: `Product ${id}`, category: "Sneakers", sizes: ["M"] }));
const draw = (r) => r.root.findAll((x) => x.type === "div" && /\batn-name\b/.test(x.props.className || "")).map((x) => String(x.props.children).slice(-1)); // the names as they stand on the screen
const off = (r) => r.root.findAll((x) => x.type === "span" && x.props.className === "atn-left").length;
const button = (r, re) => r.root.findAll((x) => x.type === "button" && re.test([].concat(x.props.children).filter((c) => typeof c === "string").join(" ")))[0];
it("new, changed and sold-down products move no card; the pill, a filter or Refresh takes the new order", async () => {
  stock = cells({ a: 900, b: 800, c: 700 });
  let r; const el = () => <AttentionView products={products} onExit={() => {}} />;
  await act(async () => { r = TestRenderer.create(el()); });
  await act(async () => { button(r, /Overstock/).props.onClick(); });
  expect(draw(r)).toEqual(["a", "b", "c"]);
  stock = cells({ a: 900, b: 950, c: 0, n: 2000 });
  await act(async () => { r.update(el()); });
  expect(draw(r)).toEqual(["a", "b", "c"]);
  expect(off(r)).toBe(1); // greyed in its place
  const pill = r.root.findAll((x) => x.type === "button" && x.props["data-testid"] === "new-rows-bar")[0];
  await act(async () => { pill.props.onClick(); });
  expect(draw(r)).toEqual(["n", "a", "b"]); expect(off(r)).toBe(0);
  await act(async () => { button(r, /Refresh/).props.onClick(); });
  expect(draw(r)).toEqual(["n", "b", "a"]);
});

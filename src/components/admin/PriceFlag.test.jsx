import { test, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
let cb;
vi.mock("firebase/database", () => ({ ref: (_d, p) => p, onValue: (_r, f) => { cb = f; return () => {}; } }));
vi.mock("../../firebase", () => ({ database: {} }));
import PriceFlag from "./PriceFlag";

test("says the price looks wrong while typing, clears when right, and follows the live ceiling", () => {
  let r;
  const show = (stockPrice, retailPrice) => <PriceFlag categoryKey="t-shirts" stockPrice={stockPrice} retailPrice={retailPrice} />;
  act(() => { r = TestRenderer.create(show("650", "750")); });
  expect(JSON.stringify(r.toJSON())).toMatch(/Price looks wrong: retail price R750/);
  act(() => r.update(show("300", "350")));
  expect(r.toJSON()).toBeNull();
  act(() => r.update(show("650", "750")));
  act(() => cb({ val: () => ({ "t-shirts": 800 }) }));
  expect(r.toJSON()).toBeNull();
});

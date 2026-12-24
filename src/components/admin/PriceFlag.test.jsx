import { test, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
const cbs = {};
vi.mock("firebase/database", () => ({ ref: (_d, p) => p, onValue: (r, f) => { cbs[r] = f; return () => {}; } }));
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
  act(() => cbs["settings/priceCeilings"]({ val: () => ({ "t-shirts": 800 }) }));
  expect(r.toJSON()).toBeNull();
  // On special below its stock price: the normal price is judged, so no flag.
  const special = <PriceFlag pid="p1" categoryKey="bags" stockPrice={300} retailPrice={280} />;
  act(() => r.update(special));
  expect(r.toJSON()).not.toBeNull();
  act(() => cbs.specials({ val: () => ({ p1: { wasPrice: 350 } }) }));
  expect(r.toJSON()).toBeNull();
});

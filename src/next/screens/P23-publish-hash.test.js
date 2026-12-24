// products.publish answers #shopify/<pid>: App.jsx then takes the address away before the screen mounts and hands it on
// as params.hash (so today's stale-hash guard never clears the address, which the nav would read as Back).
// The screen's side (the product from params.hash, no pop) is in P23-publish.test.jsx.
import { describe, expect, it } from "vitest";
import { SCREENS } from "../registry";
import { screenForHash } from "../links";

describe("#shopify/<pid> opens the Online Shop", () => {
  it("the registry entry answers #shopify, but opens today's screen by its role alone, as today's card does", () => {
    expect(SCREENS["products.publish"].answers).toBe("#shopify");
    expect([SCREENS["products.publish"].role, SCREENS["products.publish"].hash]).toEqual(["shopify_publish", undefined]);
    expect(screenForHash("#shopify/p9")).toBe("products.publish");
    expect(screenForHash("#shopify")).toBe("products.publish");
    expect(screenForHash("#shopifyx")).toBe(null);
  });
});

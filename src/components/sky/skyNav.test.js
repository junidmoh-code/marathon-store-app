import { test, expect } from "vitest";
import { parentOf, parentsOf, placeName, skyScreenTag, HOME } from "./skyNav.js";

// The hierarchy is for one case only since 26 Dec 2026: opened straight on a screen, with nothing to go back to.
// Everywhere else Back goes where you came from (wayBack.test.jsx).
test("opened straight on a product: Products, then the Admin page, then Home", () => {
  expect(parentOf({ role: "admin", hash: "#product/p1" })).toMatchObject({ level: "card", hash: "" });
  expect(parentsOf({ role: "admin", hash: "#product/p1" })).toEqual([
    { role: "admin", hash: "", panel: null }, { role: null, hash: "", panel: "admin" }, { role: null, hash: "", panel: null }]);
});

test("opened straight on an address: its list or card first, Home last", () => {
  const names = (at) => parentsOf(at).map(placeName);
  expect(names({ role: "shopify_publish", hash: "#shopify/p9" })).toEqual(["Shopify", "Admin", "Home"]);
  expect(names({ hash: "#admin/users/u1" })).toEqual(["Users", "Admin", "Home"]);
  expect(names({ hash: "#admin/users" })).toEqual(["Admin", "Home"]);
  expect(names({ hash: "#house-styles" })).toEqual(["New Arrivals", "Home"]);
  expect(names({ hash: "#new-arrivals" })).toEqual(["Home"]);       // a Home tile since 25 Dec 2026
  expect(names({ hash: "#missing-products" })).toEqual(["Admin", "Home"]);
  expect(names({ role: "stock", hash: "#admin/cost" })).toEqual(["Admin", "Home"]);
});

test("opened straight on a role's screen: Home for the tiles, the Admin page for every other card", () => {
  for (const r of ["assistant", "warehouse", "display_checks"]) expect(parentsOf({ role: r })).toEqual([{ role: null, hash: "", panel: null }]);
  for (const r of ["social", "stock", "barcodes", "insights", "ai_studio"]) expect(parentsOf({ role: r }).map(placeName)).toEqual(["Admin", "Home"]);
  expect(parentsOf({ panel: "account" })).toEqual([{ role: null, hash: "", panel: null }]);
  expect(parentsOf({})).toEqual([]);
  expect(HOME).toMatchObject({ level: "home", panel: null });
});

test("a screen is named by what is on view: an address over a role's screen first", () => {
  expect(skyScreenTag("admin", "#house-styles")).toBe("House styles");
  expect(skyScreenTag("admin", "#product/p1")).toBe("Admin");
  expect(placeName({ role: null, hash: "", panel: "account" })).toBe("Settings");
  expect(placeName(null)).toBe("Home");
});

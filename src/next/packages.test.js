import { describe, expect, it, vi } from "vitest";
import { PACKAGE_HOSTS, PACKAGE_PROBLEMS, PACKAGE_SCREENS, takeIn } from "./packages";
import { SCREENS } from "./registry";

describe("packages", () => {
  it("every package in the folder is sound", () => { expect(PACKAGE_PROBLEMS).toEqual([]); });
  it("every drawn screen is in the registry, and no two hosts answer for the same screen", () => {
    for (const k of Object.keys(PACKAGE_SCREENS)) expect(SCREENS[k], k).toBeTruthy();
    for (const k of Object.keys(SCREENS)) expect(PACKAGE_HOSTS.filter((h) => h.for.test(k) && !h.beside).length, k).toBeLessThan(2);
  });
  it("a bad package is left out and named, and the good one still works", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const C = () => null; const out = { screens: {}, hosts: [], problems: [] };
    takeIn({ "a.js": {}, "b.js": { default: { screens: { "stock.locator": C, "no.such": C } } }, "c.js": { default: { screens: { "stock.locator": C }, hosts: [{ Host: C }] } } }, out);
    expect(out.screens).toEqual({ "stock.locator": C }); expect(out.problems).toHaveLength(4); quiet.mockRestore();
  });
});

import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { hashScreenOf, preloadListFor } from "./openingScreen.js";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("the key of the open screen", () => {
  it("an item opened INSIDE a screen never changes it (the screen must not be taken away)", () => {
    for (const h of ["", "#", "#product/p1", "#shopify/p1", "#anything"]) expect(hashScreenOf(h)).toBe("");
    expect(hashScreenOf("#admin/users/u1")).toBe(hashScreenOf("#admin/users"));
    expect(hashScreenOf("#house-styles/concrete")).toBe("#house-styles");
    expect(hashScreenOf("#bf-sale-list/trophy")).toBe("#bf-sale-list");
    expect(hashScreenOf("#black-friday/")).toBe(hashScreenOf("#new-arrivals"));
  });
  it("#admin is a screen only while it shows the sign-in", () => {
    expect(hashScreenOf("#admin", { signIn: true })).toBe("#admin");
    expect(hashScreenOf("#admin")).toBe("");
  });
  it("knows every hash screen App.jsx routes", () => {
    const app = appSource();
    const routed = [...app.matchAll(/const want[A-Z]\w* = [^;]*?hash === "(#[^"]+)"/g)].map((x) => x[1]).filter((h) => h !== "#admin");
    expect(routed.length).toBeGreaterThan(12);
    for (const h of routed) expect([h, hashScreenOf(h) !== ""]).toEqual([h, true]);
  });
});

describe("the screens fetched ahead", () => {
  it("a shop assistant gets no admin screen", () => {
    const l = preloadListFor({ hasPermission: (p) => p === "store_assistant" });
    expect(l[0]).toBe("AssistantView");
    for (const n of ["AdminView", "StockView", "BlackFridayScreen", "EnginePolicyCard", "AiStudioView", "InsightsView"]) expect(l).not.toContain(n);
  });
  it("a hidden card's screen is left out", () => {
    const all = { isSuperAdmin: true, canAccessStock: true };
    expect(preloadListFor(all)).toContain("AttentionView");
    expect(preloadListFor({ ...all, hidden: (k) => k === "attention" })).not.toContain("AttentionView");
  });
  it("App.jsx shows the frame from the deferred key, never for Home or the TV board", () => {
    const app = appSource();
    expect(app).toContain("const drawnKey = useDeferredValue(screenKey);");
    expect(app).toContain('const opening = drawnKey !== screenKey && screenKey !== "home" && screenKey !== ROLES.DISPLAY;');
  });
});

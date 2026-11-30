import { describe, it, expect, beforeEach } from "vitest";

// No browser here: a small in-memory localStorage, as the device has.
if (typeof globalThis.localStorage === "undefined" || typeof globalThis.localStorage?.setItem !== "function") {
  const m = new Map();
  globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), clear: () => m.clear(), removeItem: (k) => m.delete(k) };
}
import { lookOf, styleField, readLook, LOOK_KEY } from "./genLook";
import { buildGenerateRequest, STYLE_HOUSE } from "../components/shopify/aiStudioCore";

describe("the Marathon | Concrete look", () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* none */ } });
  it("is Marathon unless exactly concrete", () => {
    expect(lookOf("concrete")).toBe("concrete");
    for (const v of [undefined, null, "", "house", "Concrete"]) expect(lookOf(v)).toBe("marathon");
  });
  it("only Concrete adds a style to a generate call (Marathon calls are unchanged)", () => {
    expect(styleField("marathon")).toEqual({});
    expect(styleField(null)).toEqual({});
    expect(styleField("concrete")).toEqual({ style: "concrete" });
  });
  it("is remembered on the device", () => {
    expect(readLook()).toBe("marathon");
    localStorage.setItem(LOOK_KEY, "concrete");
    expect(readLook()).toBe("concrete");
  });
  it("AI Studio: Concrete sends style concrete with no preset, engine or note; Marathon is as before", () => {
    const c = buildGenerateRequest({ productId: "p1", style: STYLE_HOUSE, engine: "gemini", note: "make it red", look: "concrete", sourceUrl: "https://x" });
    expect(c).toEqual({ productIds: ["p1"], reprocess: true, quality: "medium", style: "concrete", sourceUrl: "https://x" });
    const m = buildGenerateRequest({ productId: "p1", style: STYLE_HOUSE, look: "marathon" });
    expect(m.style).toBe("house");
    expect(buildGenerateRequest({ productId: "p1" })).toEqual(buildGenerateRequest({ productId: "p1", look: "marathon" }));
  });
});

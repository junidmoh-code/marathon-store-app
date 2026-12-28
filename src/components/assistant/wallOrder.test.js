import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { TOP_KEY, rememberTop, rememberedTop } from "./wallOrder.js";
let store;
beforeEach(() => { store = {}; vi.stubGlobal("localStorage", { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }); });
afterEach(() => vi.unstubAllGlobals());
const DAY = 86400000;
describe("the order the wall opens with", () => {
  it("is this shop's own last answer", () => {
    rememberTop("marathon-pe", "a,b", DAY); rememberTop("trophy", "c", DAY);
    expect(rememberedTop("marathon-pe", 2 * DAY)).toBe("a,b"); expect(rememberedTop("trophy", 2 * DAY)).toBe("c");
    expect(rememberedTop("marathon-pine", 2 * DAY)).toBe("");
    rememberTop("marathon-pe", "b,a", 3 * DAY); expect(rememberedTop("marathon-pe", 3 * DAY)).toBe("b,a");
  });
  it("an old answer is not used", () => { rememberTop("trophy", "c", DAY); expect(rememberedTop("trophy", 20 * DAY)).toBe(""); });
  it("junk or a refused store is no answer, never an error", () => {
    for (const v of ["{", "null", "[]", '{"trophy":{"top":5,"at":1}}', '{"trophy":"x"}']) { store[TOP_KEY] = v; expect(rememberedTop("trophy", 2)).toBe(""); }
    vi.stubGlobal("localStorage", { getItem() { throw new Error(); }, setItem() { throw new Error(); } });
    expect(rememberedTop("trophy")).toBe(""); expect(() => rememberTop("trophy", "a")).not.toThrow();
  });
});

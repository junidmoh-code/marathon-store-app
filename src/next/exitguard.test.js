// Any screen's way out to today's app asks first: the cart is only in the new app and would be lost.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openOldApp, setExitGuard } from "./registry";

describe("openOldApp asks the frame's guard", () => {
  let go;
  beforeEach(() => {
    go = vi.fn();
    vi.stubGlobal("window", { location: { pathname: "/new.html", assign: go } });
    vi.stubGlobal("localStorage", { setItem: vi.fn(), removeItem: vi.fn() });
  });
  afterEach(() => { setExitGuard(() => true); vi.unstubAllGlobals(); });

  it("stays, and touches nothing today's app remembers, while the guard says no", () => {
    setExitGuard(() => false); openOldApp("stock.count");
    expect(go).not.toHaveBeenCalled(); expect(localStorage.setItem).not.toHaveBeenCalled(); expect(localStorage.removeItem).not.toHaveBeenCalled();
  });
  it("goes when the guard says yes", () => {
    setExitGuard(() => true); openOldApp("stock.count");
    expect(go).toHaveBeenCalledTimes(1);
  });
  it("the frame sets the guard to the cart check", () => {
    const app = readFileSync(new URL("./App.jsx", import.meta.url), "utf8");
    expect(app).toContain("setExitGuard(() => { if (mayLeave()) return true;");
  });
});

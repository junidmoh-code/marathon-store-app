// P08-transfer: Set Qty or Adjust, as the device was last left (today's Stock tab memory, localStorage "tabState:stock").
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../engine", () => ({ createHost: () => ({ Host: () => null, use: () => null }) }));
vi.mock("../../components/stock/useStock", () => ({ useLocations: () => ({}) }));
vi.mock("../../components/stock/SetQuantity.engine.jsx", () => ({ useSetQuantityEngine: () => ({}) }));
vi.mock("../../components/stock/Adjust.engine.jsx", () => ({ useAdjustEngine: () => ({}) }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
import { forgetStockMode, setStockMode, useStockMode } from "./P08-transfer.jsx";

// useStockMode is useSyncExternalStore over a module value: read that value the way React does, without rendering.
vi.mock("react", async (orig) => ({ ...(await orig()), useSyncExternalStore: (_sub, get) => get() }));

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

describe("which tool stock.setqty opens on", () => {
  beforeEach(() => { store.clear(); forgetStockMode(); });
  it("a device last left on Adjust opens on Adjust", () => {
    store.set("tabState:stock", "adjust");
    expect(useStockMode()).toBe("adjust");
  });
  it("last left on Set Qty, on another tool, or never: Set Qty", () => {
    for (const v of ["setqty", "transfer", "nonsense", null]) {
      store.clear(); forgetStockMode(); if (v) store.set("tabState:stock", v);
      expect(useStockMode()).toBe("setqty");
    }
  });
  it("a tap on the other tool is kept on the device, as today's tab tap is", () => {
    expect(useStockMode()).toBe("setqty");
    setStockMode("adjust");
    expect([useStockMode(), store.get("tabState:stock")]).toEqual(["adjust", "adjust"]);
    setStockMode("setqty");
    expect(store.get("tabState:stock")).toBe("setqty");
  });
  it("the device is read once, not on every look", () => {
    store.set("tabState:stock", "adjust");
    expect(useStockMode()).toBe("adjust");
    store.set("tabState:stock", "setqty");
    expect(useStockMode()).toBe("adjust");
  });
});

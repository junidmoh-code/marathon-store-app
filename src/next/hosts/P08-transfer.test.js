// P08-transfer: Set Qty or Adjust, as the device was last left (today's Stock tab memory, localStorage "tabState:stock").
// The frame saves that key when any other Stock screen opens; Set Quantity reads it and saves its own tool each time it opens.
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../engine", () => ({ createHost: () => ({ Host: () => null, use: () => null }) }));
vi.mock("../../components/stock/useStock", () => ({ useLocations: () => ({}) }));
vi.mock("../../components/stock/SetQuantity.engine.jsx", () => ({ useSetQuantityEngine: () => ({}) }));
vi.mock("../../components/stock/Adjust.engine.jsx", () => ({ useAdjustEngine: () => ({}) }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
// useStockMode is useSyncExternalStore over a module value: read that value the way React does, without rendering.
vi.mock("react", async (orig) => ({ ...(await orig()), useSyncExternalStore: (_sub, get) => get() }));
import { openStockMode, setStockMode, useStockMode } from "./P08-transfer.jsx";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const KEY = "tabState:stock";

describe("which tool stock.setqty opens on, and what it saves", () => {
  beforeEach(() => store.clear());
  it("an admin last left on Adjust opens on Adjust, and opening saves it", () => {
    store.set(KEY, "adjust");
    expect(openStockMode(true)).toBe("adjust");
    expect([useStockMode(), store.get(KEY)]).toEqual(["adjust", "adjust"]);
  });
  it("opening saves the tool even when nothing was saved before", () => {
    expect(openStockMode(true)).toBe("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
  it("Transfer saved by the frame, then Set Quantity opens: it saves setqty", () => {
    store.set(KEY, "transfer");
    expect(openStockMode(true)).toBe("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
  it("the key is read again on every opening, not once per page load", () => {
    store.set(KEY, "adjust"); expect(openStockMode(true)).toBe("adjust");
    store.set(KEY, "intransit"); expect(openStockMode(true)).toBe("setqty");
    store.set(KEY, "adjust"); expect(openStockMode(true)).toBe("adjust");
  });
  it("someone who is not an admin never opens on, or saves, adjust", () => {
    store.set(KEY, "adjust");
    expect(openStockMode(false)).toBe("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
  it("Adjust, Back, Transfer (the frame saves transfer), Back, Adjust: Adjust is saved again and Set Quantity opens on it", () => {
    store.set(KEY, "adjust"); openStockMode(true);          // Stock > Adjust: opens on Adjust
    expect(useStockMode()).toBe("adjust");
    store.set(KEY, "transfer");                              // Back > Transfer: the frame saves "transfer"; this module still says adjust
    setStockMode("adjust");                                  // Back > Adjust: the row asks for Adjust
    expect(store.get(KEY)).toBe("adjust");
    expect(openStockMode(true)).toBe("adjust");              // Set Quantity opens: on Adjust, as tapped
  });
  it("a tap on the other tool is saved, as today's tab tap is", () => {
    openStockMode(true);
    setStockMode("adjust");
    expect([useStockMode(), store.get(KEY)]).toEqual(["adjust", "adjust"]);
    setStockMode("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
});

// P08-transfer: which half Set Quantity opens on. A way in called Set Quantity opens Set Qty; Adjust opens only when the
// Adjust row asked for it just now. A restart, even of a device left on Adjust, opens Set Qty. Nothing reads
// the device on opening; the half that opens is saved in localStorage "tabState:stock", as today's tab is.
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../engine", () => ({ createHost: () => ({ Host: () => null, use: () => null }) }));
vi.mock("../../components/stock/useStock", () => ({ useLocations: () => ({}) }));
vi.mock("../../components/stock/SetQuantity.engine.jsx", () => ({ useSetQuantityEngine: () => ({}) }));
vi.mock("../../components/stock/Adjust.engine.jsx", () => ({ useAdjustEngine: () => ({}) }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
// useStockMode is useSyncExternalStore over a module value: read that value the way React does, without rendering.
vi.mock("react", async (orig) => ({ ...(await orig()), useSyncExternalStore: (_sub, get) => get() }));
import { closeStockMode, openStockMode, pageLoadForTests, setStockMode, useStockMode } from "./P08-transfer.jsx";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const KEY = "tabState:stock";

// The ways in, as the app makes them. open: the screen mounts (its host asks once); back: it unmounts.
const open = (admin = true) => openStockMode(admin);
const back = () => closeStockMode();
const adjustRow = (admin = true) => { setStockMode("adjust"); return open(admin); };   // lead-frame-stock.jsx openAdjust
const setQtyRow = (admin = true) => open(admin);                                       // homes.jsx: a plain nav.push
const searchResult = (admin = true) => open(admin);                                    // find.jsx, links: a plain open
const tapHalf = (m) => setStockMode(m);                                                // the Set Qty / Adjust switch, while open

describe("which half Set Quantity opens on", () => {
  beforeEach(() => { store.clear(); pageLoadForTests(); });

  it("boot on home with adjust saved, then the Set Quantity row: Set Qty, with setqty saved", () => {
    store.set(KEY, "adjust");
    expect(setQtyRow()).toBe("setqty");
    expect([useStockMode(), store.get(KEY)]).toEqual(["setqty", "setqty"]);
  });
  it("boot straight into stock.setqty with adjust saved: Set Qty (a deliberate difference from today, S145-REDESIGN)", () => {
    store.set(KEY, "adjust");
    expect(open()).toBe("setqty");
  });
  it("the Adjust row opens Adjust, saved", () => {
    expect(adjustRow()).toBe("adjust");
    expect(store.get(KEY)).toBe("adjust");
  });
  it("Adjust row, Back, Set Quantity row: Set Qty, with setqty saved", () => {
    adjustRow(); back();
    expect(setQtyRow()).toBe("setqty");
    expect([useStockMode(), store.get(KEY)]).toEqual(["setqty", "setqty"]);
  });
  it("Adjust row, Back, a search result for Set Quantity: Set Qty, with setqty saved", () => {
    adjustRow(); back();
    expect(searchResult()).toBe("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
  it("the switch tapped to Adjust inside, Back, Set Quantity row: Set Qty", () => {
    open(); tapHalf("adjust"); expect(store.get(KEY)).toBe("adjust"); back();
    expect(setQtyRow()).toBe("setqty");
  });
  it("Adjust, Back, Transfer (the frame saves transfer), Back, Adjust row: Adjust again, saved", () => {
    adjustRow(); back();
    store.set(KEY, "transfer");
    expect(adjustRow()).toBe("adjust");
    expect(store.get(KEY)).toBe("adjust");
  });
  it("someone who is not an admin never opens on, or saves, adjust", () => {
    store.set(KEY, "adjust");
    expect(open(false)).toBe("setqty"); expect(store.get(KEY)).toBe("setqty"); back();
    expect(adjustRow(false)).toBe("setqty"); expect(store.get(KEY)).toBe("setqty");
  });
  it("asked twice for one opening (React's double call): the same half", () => {
    expect(adjustRow()).toBe("adjust");
    expect(open()).toBe("adjust");
  });
  it("a tap on the other half is saved, as today's tab tap is", () => {
    open();
    tapHalf("adjust");
    expect([useStockMode(), store.get(KEY)]).toEqual(["adjust", "adjust"]);
    tapHalf("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
});

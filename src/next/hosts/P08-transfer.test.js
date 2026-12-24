// P08-transfer: which half Set Quantity opens on. The Adjust row pushes stock.setqty with { half: "adjust" }; anything
// else (no half) opens Set Qty, a restart too. The half stays with that opened screen (its nav entry), also across a
// look at another tab. Nothing reads the device on opening; the half shown is saved in "tabState:stock", as today's tab.
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../engine", () => ({ createHost: () => ({ Host: () => null, use: () => null }) }));
vi.mock("../../components/stock/useStock", () => ({ useLocations: () => ({}) }));
vi.mock("../../components/stock/SetQuantity.engine.jsx", () => ({ useSetQuantityEngine: () => ({}) }));
vi.mock("../../components/stock/Adjust.engine.jsx", () => ({ useAdjustEngine: () => ({}) }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
vi.mock("../nav", () => ({ useNav: () => ({}) }));
// useStockMode is useSyncExternalStore over a module value: read that value the way React does, without rendering.
vi.mock("react", async (orig) => ({ ...(await orig()), useSyncExternalStore: (_sub, get) => get() }));
import { closeStockMode, openStockMode, pageLoadForTests, setQtyEntry, setStockMode, useStockMode } from "./P08-transfer.jsx";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const KEY = "tabState:stock";

// A small nav: entries as nav.jsx makes them ({ key, params, id }), pushed on the stock tab.
let seq = 0, stack = [];
const push = (params) => { const e = { key: "stock.setqty", params: params || {}, id: ++seq }; stack.push(e); return e; };
const mount = (e, admin = true) => openStockMode(e.id, e.params.half, admin);   // the host mounts for that entry
const unmount = () => closeStockMode();                                          // another tab, or the screen left
const adjustRow = (admin = true) => mount(push({ half: "adjust" }), admin);       // lead-frame-stock.jsx openAdjust
const setQtyRow = (admin = true) => mount(push(), admin);                        // homes.jsx: plain nav.push
const searchResult = (admin = true) => mount(push(), admin);                     // find.jsx, links: no half
const tapHalf = (m) => setStockMode(m);                                          // the Set Qty / Adjust switch

describe("which half Set Quantity opens on", () => {
  beforeEach(() => { store.clear(); pageLoadForTests(); stack = []; });

  it("the Adjust row opens Adjust, saved", () => {
    expect(adjustRow()).toBe("adjust");
    expect([useStockMode(), store.get(KEY)]).toEqual(["adjust", "adjust"]);
  });
  it("Adjust, a look at another tab, back: still Adjust", () => {
    const e = push({ half: "adjust" });
    expect(mount(e)).toBe("adjust"); unmount();
    expect(mount(e)).toBe("adjust");
  });
  it("Adjust switched to Set Qty inside, another tab, back: still Set Qty (the half stays with the screen)", () => {
    const e = push({ half: "adjust" });
    mount(e); tapHalf("setqty"); unmount();
    expect(mount(e)).toBe("setqty");
  });
  it("an Adjust tap whose screen never opened, then the Set Quantity row: Set Qty", () => {
    push({ half: "adjust" }); stack.pop();   // pushed and gone before its host mounted (or never pushed at all)
    expect(setQtyRow()).toBe("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
  it("a push without a half: Set Qty", () => {
    expect(mount(push())).toBe("setqty");
  });
  it("Adjust row, Back, Set Quantity row: Set Qty, with setqty saved", () => {
    adjustRow(); unmount(); stack.pop();
    expect(setQtyRow()).toBe("setqty");
    expect([useStockMode(), store.get(KEY)]).toEqual(["setqty", "setqty"]);
  });
  it("Adjust row, Back, a search result for Set Quantity: Set Qty", () => {
    adjustRow(); unmount(); stack.pop();
    expect(searchResult()).toBe("setqty");
  });
  it("a restart with adjust saved (start-up opens stock.setqty with no half): Set Qty", () => {
    store.set(KEY, "adjust");
    expect(mount(push())).toBe("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
  it("boot on home with adjust saved, then the Set Quantity row: Set Qty", () => {
    store.set(KEY, "adjust");
    expect(setQtyRow()).toBe("setqty");
  });
  it("Adjust, Back, Transfer (the frame saves transfer), Back, Adjust row: Adjust, saved", () => {
    adjustRow(); unmount(); stack.pop();
    store.set(KEY, "transfer");
    expect(adjustRow()).toBe("adjust");
    expect(store.get(KEY)).toBe("adjust");
  });
  it("someone who is not an admin never opens on, or saves, adjust", () => {
    expect(adjustRow(false)).toBe("setqty"); expect(store.get(KEY)).toBe("setqty"); unmount();
    store.set(KEY, "adjust"); expect(setQtyRow(false)).toBe("setqty");
  });
  it("asked twice for one opening (React's double call): the same half", () => {
    const e = push({ half: "adjust" });
    expect(mount(e)).toBe("adjust");
    expect(mount(e)).toBe("adjust");
  });
  it("a tap on the other half is saved, as today's tab tap is", () => {
    setQtyRow();
    tapHalf("adjust");
    expect([useStockMode(), store.get(KEY)]).toEqual(["adjust", "adjust"]);
    tapHalf("setqty");
    expect(store.get(KEY)).toBe("setqty");
  });
  it("the host finds the newest Set Quantity entry on the tab in front", () => {
    const nav = { tab: "stock", stacks: { stock: [{ key: "stock.home", id: 1 }, { key: "stock.setqty", id: 2, params: {} }, { key: "stock.transfer", id: 3 }], orders: [] } };
    expect(setQtyEntry(nav)?.id).toBe(2);
    expect(setQtyEntry({ ...nav, tab: "orders" })).toBe(null);
  });
});

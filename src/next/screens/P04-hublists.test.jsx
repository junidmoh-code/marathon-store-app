// ─── P04-hublists: A HUB WITHOUT THIS LIST MUST NOT SEND THE APP ROUND IN CIRCLES ──
// The hub engine puts a tab its hub does not have back to "queue" (engine/warehouse.jsx, the clamp). A screen that asks for
// that tab again whenever it changes would never stop. Here each screen is drawn against that same clamp, and every tab
// change it asks for is counted.
import React, { createContext, useContext, useEffect, useState } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ Hub: null, hub: null, asked: [], pop: null }));
vi.mock("../../firebase", () => ({ app: {}, database: {}, functions: {}, functionsUS: {}, storage: {}, auth: {}, googleProvider: {} }));
vi.mock("../engine", () => ({ useHub: () => useContext(h.Hub), useShop: () => null, shopNow: () => null, useRoot: () => ({ hub: h.hub, products: [] }) }));
vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => ({ push: () => {}, pop: () => {}, popToRoot: (t) => h.pop(t) }), useScreen: () => ({ top: false, active: false }) }));
vi.mock("./hub", () => ({ HubLists: () => null, orderRules: () => ({ sizes: [] }) }));
vi.mock("./shared", () => ({ OrderPic: () => null, Photos: () => null, ProductPic: () => null, clock: () => "", useGlide: () => ({ current: null }), useGrow: (n) => [n, null] }));
vi.mock("../kit", async (real) => ({ ...(await real()), Page: ({ title, children, footer }) => <main title={title}>{children}{footer}</main> }));
vi.mock("../../engine/core", () => ({ HUB_LABELS: { hub1: "Hub 1", hub2: "Hub 2", hubC: "Hub C" }, SHOP_LABELS: {}, getSADateString: () => "2026-12-23", getSAPastDateString: () => "2026-12-22" }));
vi.mock("../../engine/clothingRefills", () => ({ useClothingRefillsEngine: () => ({ view: "open", setView: () => {}, storeFilter: "all", setStoreFilter: () => {}, storeCount: () => 0, shownActive: [], shownCompleted: [], crList: { rows: [], newCount: 0, refresh: () => {} } }) }));
vi.mock("../../engine/crFulfil", () => ({ useCRFulfillEngine: () => ({ pending: [], resolved: [], rejects: {}, totalSend: 0, totalReject: 0, canSend: false, busy: false }) }));
vi.mock("../../engine/crUndo", () => ({ useCRUndoEngine: () => ({}) }));

import { SEED_REGISTRY as NET } from "../../utils/networkRegistry";
import { crHubIds, warehouseTabKeys } from "../../utils/sectionRouting";
import { ClothingRefill, ClothingRefills, DisplayRefills } from "./P04-hublists.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
h.Hub = createContext(null);
const CR = crHubIds(NET);
/** The hub engine as far as its tab goes: the clamp of engine/warehouse.jsx, line for line. */
function Engine({ hub, children }) {
  const [mainTab, set] = useState("queue");
  useEffect(() => {
    if (!CR.includes(hub) && mainTab === "clothing") set("queue");
    if (hub === "hubC" && mainTab !== "queue") set("queue");
  }, [hub, mainTab]);
  const H = { mainTab, selectedHub: hub, tabDefs: warehouseTabKeys(NET, hub).map((k) => [k]), setMainTab: (t) => { h.asked.push(t); if (h.asked.length > 20) throw new Error("the tab goes round in circles"); set(t); },
    whNet: NET, liveOrders: { settled: true }, clothingActiveBatches: [{ batchKey: "b1", productName: "Tee", items: [] }], clothingCompletedBatches: [], dueWithRevived: [], completedSansRevived: [], whProductsById: {}, crHubCells: {}, canFulfilCR: true };
  return <h.Hub.Provider value={H}>{children}</h.Hub.Provider>;
}
let r;
const words = (n) => (typeof n === "string" ? n : (n?.children || []).map(words).join(" "));
const draw = (hub, C, props) => { h.asked = []; h.pop = vi.fn(); h.hub = hub; act(() => { r = create(hub ? <Engine hub={hub}><C {...props} /></Engine> : <C {...props} />); }); return words({ children: [].concat(r.toJSON()) }); };
afterEach(() => { act(() => r?.unmount()); r = null; });

const SCREENS = [["Clothing Refills", ClothingRefills, {}, "hub1", "clothing"], ["Clothing Refill", ClothingRefill, { batchKey: "b1" }, "hub1", "clothing"], ["Display Refills", DisplayRefills, {}, "hubC", "refills"]];
describe.each(SCREENS)("%s", (_, C, props, without, tab) => {
  it("at a hub without this list: says so, and never asks for the tab", () => {
    expect(draw(without, C, props)).toMatch(/Not at This Hub/); expect(h.asked).toEqual([]);
  });
  it("at a hub that has it: asks once", () => {
    expect(draw("hub2", C, props)).not.toMatch(/Not at This Hub/); expect(h.asked).toEqual([tab]);
  });
  it("with no hub picked: says Pick a Hub and leads to the hubs, instead of loading for ever", () => {
    expect(draw(null, C, props)).toMatch(/Pick a Hub/);
    act(() => r.root.findAllByType("button")[0].props.onClick()); expect(h.pop).toHaveBeenCalledWith("orders");
  });
});

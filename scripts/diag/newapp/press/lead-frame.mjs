// newapp/lead-frame: the shop strip and its question, missing layby parcels, the Stock tab's new rows, install notes.
const shop = { as: "assistant", role: "assistant" };
const ask = async (p) => { await p.tap("button.nx-context"); await p.say(".nx-as__i,.nx-row", "Trophy"); };
const area = (key) => (p) => p.tap(`.nx-tab[data-tab=${key}],.nx-side__i[data-tab=${key}]`);
export const screens = [
  { name: "frame-switch-question", ...shop, go: ask },
  { name: "frame-away", ...shop, go: async (p) => { await ask(p); await p.tap("[data-act=switch-yes]"); } },
  { name: "frame-missing-parcels", as: "warehouse", role: "warehouse", store: { warehouseHub: "hub1" }, go: (p) => p.tap(".nx-back"), steps: [
    { name: "a parcel becomes late", do: (p) => p.fake("laybys/late-one", { laybyId: "late-one", invoiceNo: "L-09999", status: "inTransitToStorage", storageHub: "hub1", hub: "hub1", originStore: "trophy", customerName: "Testing Customer", createdBy: "Testing Person", createdAt: "2026-12-01T08:00:00.000Z", scanDeadline: "2026-12-02T08:00:00.000Z" }) },
  ] },
  { name: "frame-stock-home", as: "super", go: area("stock") },
  { name: "frame-you-home", as: "super", go: area("you") },
];

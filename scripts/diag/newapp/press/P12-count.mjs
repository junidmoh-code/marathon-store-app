// P12-count: the hub count, the stock take and counted stock. NOT RUN YET (written before the slice was up).
const toCount = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.count']"); };
const hub1 = async (p) => { await toCount(p); await p.say(".nx-seg__b", "Hub 1"); };
const session = { as: "super", role: "stock", store: { "tabState:stock": "count" } };
const review = { as: "super", role: "stock", store: { "tabState:stock": "recount", countedLoc: "marathon-pe" } };

export const screens = [
  { name: "hub-count", as: "super", go: toCount, steps: [
    { name: "a hub is picked and its list loads", do: (p) => p.say(".nx-seg__b", "Hub 1"), may: "[data-testid=count-list], [role=status], .nx-state, .nx-group, .nx-under" },
  ] },
  { name: "hub-count-list", as: "super", go: hub1, steps: [
    { name: "a product opens its sizes", do: (p) => p.tap("[data-act=row]"), may: "[data-row], [data-size], .nx-group" },
    { name: "typing a count", do: async (p) => { await p.tap("[data-act=row]"); await p.type("input[inputmode=numeric]", "3"); }, may: "[data-row], [data-size], .nx-group" },
    { name: "filtering the list", do: (p) => p.type('input[placeholder^="Filter this hub"]', "Court"), may: "[data-row], .nx-under, .nx-state" },
    { name: "a product not on the list is added from zero", do: async (p) => { await p.type("[data-testid=add-search]", "Dune Low Sand"); await p.tap("[data-act=add]"); }, may: "[data-row], [data-size], .nx-group, .nx-under, .nx-state" },
    { name: "history opens", do: (p) => p.say(".nx-seg__b", "History"), may: "[data-row], [data-history], .nx-state, .nx-group, .nx-under" },
  ] },
  { name: "hub-count-counter", as: "warehouse", go: hub1, steps: [
    { name: "a product opens its sizes", do: (p) => p.tap("[data-act=row]"), may: "[data-row], [data-size], .nx-group" },
  ] },
  { name: "stock-take", ...session, steps: [
    { name: "the location list opens", do: (p) => p.tap(".nx-row[aria-haspopup=dialog]") },
    { name: "searching a product", do: (p) => p.type('input[placeholder^="Search product or barcode"]', "Court"), may: ".nx-item, .nx-state, .nx-group" },
  ] },
  { name: "counted-stock", ...review, steps: [
    { name: "a product opens its sizes", do: (p) => p.tap("[data-act=expand]"), may: "[data-group], [data-size], .nx-group" },
    { name: "a size is corrected in place", do: async (p) => { await p.tap("[data-act=expand]"); await p.tap("[data-act=edit]"); }, may: "[data-group], [data-size], .nx-group" },
    { name: "the move sheet opens", do: (p) => p.tap("[data-act=move]") },
  ] },
  { name: "counted-clear", ...review, go: (p) => p.tap("[data-act=clear]") },
];

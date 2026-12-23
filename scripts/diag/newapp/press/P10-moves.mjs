// P10-moves: In Transit, Excess Stock, Shipment Release, Movement History, Shelf Checks.
const stock = (key) => async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap(`[data-to='${key}']`); };

export const screens = [
  { name: "p10-transit", as: "super", go: stock("stock.transit"), steps: [
    { name: "one fewer arrived", do: (p) => p.tap("[data-transfer] button[aria-label^=Less]") },
    { name: "transit lanes switched", do: (p) => p.tap('[role=switch][aria-label="Transit Lanes"]') },
    { name: "a transfer is received", do: (p) => p.tap("[data-act=receive]"), may: "[data-transfer]" },
  ] },
  { name: "p10-transit-warehouse", as: "warehouse", go: stock("stock.transit") },
  { name: "p10-excess", as: "super", go: stock("stock.excess"), steps: [
    { name: "to Central", do: (p) => p.say(".nx-seg__b", "To Central") },
    { name: "place menu opens", do: (p) => p.tap('[aria-haspopup=menu][aria-label="Place"]') },
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Tee") },
  ] },
  { name: "p10-excess-central", as: "super", go: async (p) => { await stock("stock.excess")(p); await p.tap("[data-to='stock.excess.central']"); }, steps: [
    { name: "a card opens", do: (p) => p.tap("[data-act=card]"), may: "[data-card]" },
    { name: "one fewer", do: (p) => p.tap("[data-card] button[aria-label^=Less]") },
  ] },
  { name: "p10-shipment", as: "super", go: stock("stock.shipment"), steps: [
    { name: "the lines open", do: (p) => p.tap("[data-act=lines]"), may: "[data-shipment] ~ *, [data-shipment]" },
    { name: "a line not arrived", do: (p) => p.tap("[data-act=not-arrived]") },
  ] },
  { name: "p10-movements", as: "super", go: stock("stock.movements"), steps: [
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Velo") },
    { name: "a product's history opens", do: (p) => p.tap("[data-act=history]") },
  ] },
];

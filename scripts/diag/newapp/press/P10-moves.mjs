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
  { name: "p10-shipment", as: "super", go: stock("stock.shipment"), steps: [
    { name: "the lines open", do: (p) => p.say(".nx-row", "Check the Lines"), may: "[data-shipment] ~ *, [data-shipment]" },
  ] },
  { name: "p10-movements", as: "super", go: stock("stock.movements"), steps: [
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Velo") },
    { name: "a product's history opens", do: (p) => p.tap("[data-act=history]") },
  ] },
];

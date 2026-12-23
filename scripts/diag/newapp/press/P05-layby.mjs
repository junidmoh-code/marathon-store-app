// P05-layby: Layby (Receiving, Exceptions, the scan cover), Marathon Pulls, Concrete Requests and its send sheet.
const at = (hub) => ({ as: "warehouse", role: "warehouse", store: { warehouseHub: hub } });
const open = (key) => (p) => p.tap(`[data-to='${key}']`);

export const screens = [
  { name: "layby", ...at("hub1"), go: open("orders.layby"), steps: [
    { name: "typing an invoice number", do: (p) => p.type("[data-testid=layby-manual]", "L-0") },
    { name: "a parcel is received", do: (p) => p.tap("[data-act=receive]"), may: "[data-testid=layby-receiving] > *" },
    { name: "the exceptions", do: (p) => p.say(".nx-seg__b", "Exceptions") },
  ] },
  { name: "layby-exceptions", ...at("hub1"), go: async (p) => { await open("orders.layby")(p); await p.say(".nx-seg__b", "Exceptions"); } },
  { name: "layby-scan", ...at("hub1"), go: async (p) => { await open("orders.layby")(p); await p.tap("[data-act=scan]"); } },
  { name: "concrete", ...at("hub1"), go: open("orders.concrete"), steps: [
    { name: "a product opens", do: (p) => p.tap("[data-act=open-card]") },
  ] },
  { name: "concrete-send", ...at("hub1"), go: async (p) => { await open("orders.concrete")(p); await p.tap("[data-act=open-card]"); }, steps: [
    { name: "one fewer", do: (p) => p.tap(".nx-sheet .nx-stepb") },
    { name: "a size rejected", do: (p) => p.tap("[data-act=reject-size]") },
    { name: "the product is sent", do: (p) => p.tap("[data-act=send]"), may: "[data-testid=pine-designer-list], [data-testid=pine-designer-list] > *" },
  ] },
  { name: "pulls", ...at("hub3"), go: open("orders.pulls"), steps: [
    { name: "Hub 2's asks", do: (p) => p.say(".nx-seg__b", "Hub 2") },
  ] },
];

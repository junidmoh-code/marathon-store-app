// P18-labels: Barcodes, its sizes sheet, Price Labels and Printers.
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const barcodes = async (p) => { await stock(p); await p.tap("[data-to='stock.barcodes']"); };
const sheet = async (p) => { await barcodes(p); await p.tap("[data-product] .nx-item__tap"); };

export const screens = [
  { name: "barcodes", as: "warehouse", go: barcodes, steps: [
    { name: "location choices open", do: (p) => p.tap("[aria-haspopup=dialog]") },
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Velo"), may: "[data-product]" },
  ] },
  { name: "barcodes-sizes", as: "warehouse", go: sheet, steps: [
    { name: "a size is chosen", do: (p) => p.tap(".nx-sz") },
    { name: "one more copy", do: async (p) => { await p.tap(".nx-sz", 1); await p.tap(".nx-stepb", 1); } },
  ] },
  { name: "barcodes-assistant", as: "assistant", go: barcodes },
  { name: "price-labels", as: "assistant", go: async (p) => { await stock(p); await p.tap("[data-to='stock.labels']"); }, steps: [
    { name: "typing a name", do: (p) => p.type("input[data-field=name]", "Made-up Cap") },
    { name: "a line is added", do: (p) => p.tap("[data-act=add-line]") },
  ] },
  // stock.settings.printers has no row yet on a screen of the lead's (stock.settings): add it here once there is one.
];

// P18-labels, second file (S145T-TEST): the printer choice, the USB printer's rows, the photo, and copies.
const usb = { "marathon.labelPrinter.transport": "xprinter" };
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const barcodes = async (p) => { await stock(p); await p.tap("[data-to='stock.barcodes']"); };
export const screens = [
  { name: "barcodes-t-usb", as: "warehouse", store: usb, go: barcodes, steps: [
    { name: "the printers open", do: (p) => p.say("button[aria-haspopup=dialog]", "Printer") },
    { name: "the categories open", do: (p) => p.say("button[aria-haspopup=dialog]", "Category") },
    { name: "the photo opens", do: (p) => p.tap("[aria-label='View full photo']") },
  ] },
  { name: "barcodes-t-chosen", as: "warehouse", store: usb, go: async (p) => { await barcodes(p); await p.tap("[data-product] .nx-item__tap"); await p.tap(".nx-sz"); }, steps: [
    { name: "one copy more", do: (p) => p.tap("#nx-sheets .nx-stepb", 1) },
    { name: "closed: the bar with Clear and Print", do: (p) => p.tap("#nx-sheets .nx-x") },
  ] },
  { name: "price-labels-t-usb", as: "assistant", store: usb, go: async (p) => { await stock(p); await p.tap("[data-to='stock.labels']"); }, steps: [
    { name: "the printers open", do: (p) => p.tap("button[aria-haspopup=dialog]") },
    { name: "all ticks off", do: (p) => p.tap("[data-act=select-all]") },
  ] },
];

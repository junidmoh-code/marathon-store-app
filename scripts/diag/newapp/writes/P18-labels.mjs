// P18-labels: same writes for Barcodes, Test Print and Price Labels.
// The USB label printer is chosen on the device (today's own key), so a print goes through
// the whole of today's path in both apps: connect (the harness answers "cancelled", and the
// USB driver falls back to the system print route), reserve or read the codes, print.
const usb = { "marathon.labelPrinter.transport": "xprinter" };
// One made-up shoe, named in full: "Airstride" alone finds two (Sail Orange and Midnight Navy), and each app took a different one.
const SHOE = "Airstride 90 Sail Orange";   // seed.js (signal-studio), brand Velo

const O = {
  open: async (p) => { await p.type('input[placeholder="Search products…"]', SHOE); await p.say(SHOE); },
  size: (p, n = 0) => p.tap("input[type=checkbox]", n),
  print: (p) => p.say("Print barcodes"),
};
const N = {
  open: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.barcodes']"); await p.type("input[type=search]", SHOE); await p.tap("[data-product] .nx-item__tap"); },
  size: (p, n = 0) => p.tap(".nx-sz", n),
  print: (p) => p.tap("[data-act=print]"),
};

export const jobs = [
  { name: "barcodes: print one size, warehouse (reserves its code)", as: "warehouse", role: "barcodes", size: "iphone", store: usb,
    old: async (p) => { await O.open(p); await O.size(p); await O.print(p); },
    new: async (p) => { await N.open(p); await N.size(p); await N.print(p); } },
  { name: "barcodes: print two sizes of one product, warehouse", as: "warehouse", role: "barcodes", size: "iphone", store: usb,
    old: async (p) => { await O.open(p); await O.size(p, 0); await O.size(p, 1); await O.print(p); },
    new: async (p) => { await N.open(p); await N.size(p, 0); await N.size(p, 1); await N.print(p); } },
  { name: "barcodes: reprint only, store assistant without canMint (no code yet: nothing reserved)", as: "assistant", role: "barcodes", size: "iphone", store: usb,
    old: async (p) => { await O.open(p); await O.size(p); await O.print(p); },
    new: async (p) => { await N.open(p); await N.size(p); await N.print(p); } },
  { name: "barcodes: Test Print on the Bluetooth printer (cancelled: nothing written)", as: "warehouse", role: "barcodes", size: "iphone", quiet: true,
    store: { "marathon.labelPrinter.transport": "phomemo" },
    old: async (p) => { await p.say("🔧 Test print"); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.barcodes']"); await p.tap("[data-act=test-print]"); } },
  { name: "price labels: print one line (nothing in the database; the lines kept on the device)", as: "assistant", role: "price_labels", size: "iphone", quiet: true, store: usb,
    old: async (p) => { await p.type('input[aria-label="Product name"]', "Made-up Cap"); await p.type("input[inputmode=decimal]", "199"); await p.say("Print 1 label"); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.labels']"); await p.type("input[data-field=name]", "Made-up Cap"); await p.type("input[data-field=price]", "199"); await p.tap("[data-act=print-prices]"); } },
  // Caught for the right reason: the same shoe and the same first size on both sides, so the only difference is the second
  // size the new side adds (its code reserved under products/…/barcodes and one more label printed).
  { name: "self-check: the new app prints a second size the old one did not", expect: "different", as: "warehouse", role: "barcodes", size: "iphone", store: usb,
    old: async (p) => { await O.open(p); await O.size(p); await O.print(p); },
    new: async (p) => { await N.open(p); await N.size(p, 0); await N.size(p, 1); await N.print(p); } },
];

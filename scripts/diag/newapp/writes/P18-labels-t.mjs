// P18-labels, second file (S145T-TEST): what writes/P18-labels.mjs leaves out. The wide Studio (1440), the place and
// category filters, changed copies, the printer choice and its USB list, the photo, and Price Labels with more lines.
// Product by its id, not by its place in the list: Velo Airstride 90 Sail Orange, a sneaker with sizes 3, 4, 5 ...
// Nothing real is printed: the USB list answers "cancelled" and the system print is recorded, not done.
const usb = { "marathon.labelPrinter.transport": "xprinter" };
const NAME = "Velo Airstride 90 Sail Orange", FIND = "Sail Orange", ID = "p1700000041906";
const phone = { as: "warehouse", role: "barcodes", size: "iphone", store: usb }, wide = { ...phone, size: "desktop" };
const prices = { as: "assistant", role: "price_labels", size: "iphone", store: usb };

/** Tap the n-th box, take what is in it, type over it. */
const put = async (p, css, n, text) => { await p.tap(css, n); await p.evaluate(() => document.activeElement?.select?.()); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };
/** A finger on a button that may be switched off (p.tap refuses those): nothing may come of it if it is. */
const press = async (p, css, words = "") => {
  const at = await p.evaluate((css, words) => { const e = [...document.querySelectorAll(css)].find((x) => x.getClientRects().length && x.textContent.trim().startsWith(words)); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, css, words);
  if (!at) throw new Error(`press ${css} ${words}: not found`);
  await p.mouse.click(...at); await p.settle();
};
const O = {
  find: async (p) => { await p.type('input[placeholder="Search products…"]', FIND); await p.say(NAME); },
  size: (p, n) => p.tap("input[type=checkbox]", n), copies: (p, n, v) => put(p, "input[type=number]", n, v),
  filter: async (p, label, choice) => { await p.say(label); await p.say(choice); },
  print: (p) => p.say("Print barcodes"),
};
const N = {
  open: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.barcodes']"); },
  find: async (p) => { await p.type("input[type=search]", FIND); await p.tap(`[data-product="${ID}"] .nx-item__tap`); },
  size: (p, s) => p.tap(`.nx-sz[data-size="${s}"]`), copies: (p, s, v) => put(p, `input[data-copies="${s}"]`, 0, v),
  pick: async (p, label, choice) => { await p.say(label, { in: "button[aria-haspopup=dialog]" }); await p.say(choice, { in: "#nx-sheets" }); },
  print: (p) => p.tap("[data-act=print]"), close: (p) => p.tap("#nx-sheets .nx-x"),
  prices: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.labels']"); },
};

export const jobs = [
  { ...phone, name: "barcodes: two sizes, copies typed over (2 and 1)",
    old: async (p) => { await O.find(p); await O.size(p, 0); await O.size(p, 1); await O.copies(p, 0, "2"); await O.copies(p, 1, "1"); await O.print(p); },
    new: async (p) => { await N.open(p); await N.find(p); await N.size(p, "3"); await N.size(p, "4"); await N.copies(p, "3", "2"); await N.copies(p, "4", "1"); await N.print(p); } },
  { ...phone, name: "barcodes: Hub 1 and Footwear chosen, copies start at what Hub 1 holds",
    old: async (p) => { await O.filter(p, "Location", "Hub 1"); await O.filter(p, "Category", "Footwear"); await O.find(p); await O.size(p, 0); await O.print(p); },
    new: async (p) => { await N.open(p); await N.pick(p, "Location", "Hub 1"); await N.pick(p, "Category", "Footwear"); await N.find(p); await N.size(p, "3"); await N.print(p); } },
  { ...phone, name: "barcodes: the USB printer is chosen, then its list of printers is asked for", store: {},
    old: async (p) => { await p.say("USB label printer (Xprinter)"); await p.say("Choose USB printer…"); },
    new: async (p) => { await N.open(p); await N.pick(p, "Printer", "USB label printer (Xprinter)"); await p.tap("[data-act=choose-usb]"); } },
  { ...phone, name: "barcodes: every USB device is asked for",
    old: (p) => p.say("Not listed? Show every USB device"),
    new: async (p) => { await N.open(p); await p.tap("[data-act=choose-usb-all]"); } },
  { ...phone, name: "barcodes: look at a photo", quiet: true,
    old: async (p) => { await p.type('input[placeholder="Search products…"]', FIND); await p.tap("img"); },
    new: async (p) => { await N.open(p); await p.type("input[type=search]", FIND); await p.tap(`[data-product="${ID}"] [aria-label='View full photo']`); await p.waitForSelector("#nx-covers img", { timeout: 3000 }); } },
  // ── The wide Studio ──
  { ...wide, name: "barcodes, wide: two sizes, one copy more, one taken out of the tray, print",
    old: async (p) => { await O.find(p); await O.size(p, 0); await O.size(p, 1); await p.say("+", { in: ".bcs-stp" }); await p.say("✕", { n: 1 }); await p.say("Print ", { in: "aside.bcs-tray" }); },
    new: async (p) => { await N.open(p); await N.find(p); await N.size(p, "3"); await N.size(p, "4"); await p.tap("#nx-sheets .nx-stepb", 1); await N.close(p); await p.tap("[data-act=tray-remove]", 1); await p.tap("[data-act=print-all]"); } },
  // Today the Studio's Print is switched off while every count is 0 (BarcodeCatalog.jsx, `off = busy || !totalCopies`).
  { ...wide, name: "barcodes, wide: Print with every count at 0 does nothing", quiet: true,
    old: async (p) => { await O.find(p); await O.size(p, 0); await O.copies(p, 0, "0"); await p.sees("Print 0 labels"); await press(p, "aside.bcs-tray button", "Print "); },
    new: async (p) => { await N.open(p); await N.find(p); await N.size(p, "3"); await N.copies(p, "3", "0"); await N.close(p); await press(p, "[data-act=print-all]"); } },
  // ── Price labels ──
  { ...prices, name: "price labels: two lines, the second not ticked, three copies",
    old: async (p) => { await put(p, 'input[aria-label="Product name"]', 0, "Made-up Cap"); await put(p, "input[inputmode=decimal]", 0, "199"); await put(p, "input[inputmode=numeric]", 0, "3"); await p.say("+ Add line"); await put(p, 'input[aria-label="Product name"]', 1, "Made-up Belt"); await put(p, "input[inputmode=decimal]", 1, "89"); await p.tap("[aria-label='Print line 2']"); await p.say("Print 3 labels"); },
    new: async (p) => { await N.prices(p); await put(p, "input[data-field=name]", 0, "Made-up Cap"); await put(p, "input[data-field=price]", 0, "199"); await put(p, "input[data-field=count]", 0, "3"); await p.tap("[data-act=add-line]"); await put(p, "input[data-field=name]", 1, "Made-up Belt"); await put(p, "input[data-field=price]", 1, "89"); await p.tap("[aria-label='Print line 2']"); await p.tap("[data-act=print-prices]"); } },
  // Nothing leaves the page here: the lines kept on the device are what is compared.
  { ...prices, name: "price labels: a line added, all ticks off, the first line removed (kept on the device)", quiet: true,
    old: async (p) => { await put(p, 'input[aria-label="Product name"]', 0, "Made-up Cap"); await p.say("+ Add line"); await put(p, 'input[aria-label="Product name"]', 1, "Made-up Belt"); await p.tap("input[type=checkbox]", 0); await p.tap("[aria-label='Remove line 1']"); },
    new: async (p) => { await N.prices(p); await put(p, "input[data-field=name]", 0, "Made-up Cap"); await p.tap("[data-act=add-line]"); await put(p, "input[data-field=name]", 1, "Made-up Belt"); await p.tap("[data-act=select-all]"); await p.tap("[aria-label='Remove line 1']"); } },
  // Self-check: the new side prints one copy more. It must be caught.
  { ...phone, name: "self-check: another number of copies is caught", expect: "different",
    old: async (p) => { await O.find(p); await O.size(p, 0); await O.copies(p, 0, "2"); await O.print(p); },
    new: async (p) => { await N.open(p); await N.find(p); await N.size(p, "3"); await N.copies(p, "3", "3"); await N.print(p); } },
];

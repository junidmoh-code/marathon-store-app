// More same-writes jobs for products.add (S145-REDESIGN, P20-add; the independent check). The builder's
// P20-add.mjs has the perfume with a shop barcode received into Central; these are the other writing roads.
// Made-up data only (signal-studio seed). WRITTEN, NOT YET RUN: the lead / S145T runs browser jobs.
// Nothing here pays or posts: the style-code lookup and the barcode reading are the fake callables of the test build,
// no generation, no publishing, no message. Every save job has a planted-difference self-check (expect: "different").
const IMG = new URL("../../../../public/apple-touch-icon.png", import.meta.url).pathname;   // a made-up product photo
const admin = { as: "super", role: "admin", size: "iphone", wait: 3000 };
// A picker's sheet with more than 12 choices draws only the rows near the top until something is typed in its
// Search box (parts/fields.jsx ChoiceList, LongList): type the label there first, then tap it in the sheet.
const pick = async (p, label) => { if (await p.$(".nx-sheet__b .nx-choice__q input")) await p.type(".nx-sheet__b .nx-choice__q input", label); await p.say(label, { in: ".nx-sheet__b" }); };
const NAME_BOX = 'input[placeholder="e.g. Nike Air Force 1 Triple White"]';
const CODE_BOX = 'input[placeholder="CT8527-016"]';
const BARCODE_BOX = 'input[placeholder^="…or type the number"]';   // same placeholder in both apps

// ── the same steps, in each app's own words ──
const O = {
  start: async (p, key) => { await p.say("Add Product"); await p.select("select", key); await p.say("Continue"); },
  code: async (p, code) => { await p.type(CODE_BOX, code); await p.say("Continue"); await p.say("Enter the details"); },   // the fake lookup answers nothing: "unknown"
  bypass: async (p, name) => {
    await p.say("This shoe has no style code"); await p.type('input[placeholder="e.g. Gucci Ace Leather Sneaker"]', name);
    await p.say("Search existing products"); await p.say("This shoe has no style code at all"); await p.say("Add without a style code");
  },
  size: (p, s) => p.say(s),
  qty: (p, s, n) => p.type(s === "_" ? 'input[aria-label="Quantity received"]' : `input[aria-label="Quantity received, size ${s}"]`, n),
  receive: async (p, id) => { const all = await p.$$("select"); await all[all.length - 1].select(id); },
  autoBarcode: (p) => p.say("Barcode unreadable — generate a shop barcode instead"),
  pickDuplicate: (p, name) => p.say(name, { in: "[role=button]" }),
  save: (p) => p.say("Save Product"),
  name: (p, t) => p.type(NAME_BOX, t),
};
const N = {
  start: async (p, label) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']"); await p.tap("[data-act=category] button"); await pick(p, label); await p.tap("[data-act=continue]"); },
  code: async (p, code) => { await p.type("[data-testid=style-code]", code); await p.tap("[data-act=lookup]"); await p.tap("[data-act=details]"); },
  bypass: async (p, name) => {
    await p.tap("[data-act=no-code]"); await p.type("[data-testid=bypass-name]", name);
    await p.tap("[data-act=dup-search]"); await p.say("This shoe has no style code at all"); await p.tap("[data-act=bypass]");
  },
  size: (p, s) => p.tap(`.nx-sz[data-size="${s}"]`),
  qty: (p, s, n) => p.type(`input[data-qty="${s}"]`, n),
  receive: async (p, label) => { await p.tap("[data-act=receive-into] button"); await pick(p, label); },
  name: (p, t) => p.type("[data-testid=product-name]", t),
  autoBarcode: (p) => p.tap("[data-act=barcode-auto]"),
  pickDuplicate: (p) => p.tap("[data-candidate] .nx-item__tap"),
  save: (p) => p.tap("[data-act=save]"),
};
// The photo: the guided step's own file box (the one beside "Choose from photos"), given a made-up picture.
const photo = async (p) => {
  const box = await p.evaluateHandle(() => [...document.querySelectorAll('input[type="file"]')].find((i) => /choose from photos/i.test(i.parentElement?.innerText || "")) || null);
  const el = box.asElement(); if (!el) throw new Error("no photo box beside Choose from photos");
  await el.uploadFile(IMG); await p.wait(1500);
};

// A sneaker with a style code (gate → "unknown" → details), size 8 ×2 and 9 ×1, into Marathon PE.
const sneaker = (A, old, { qty8 = "2" } = {}) => async (p) => {
  await A.start(p, old ? "sneakers" : "Sneakers"); await A.code(p, "ZQ9001-100");
  await A.name(p, "Testing Runner Grey"); await photo(p);
  await A.size(p, "8"); await A.size(p, "9"); await A.qty(p, "8", qty8); await A.qty(p, "9", "1");
  await A.receive(p, old ? "marathon-pe" : "Marathon PE"); await A.save(p);
};
// A tee: no style code, optional photo, sizes M ×3 and L ×0 (0 still saves), into Central.
const tee = (A, old, { qtyM = "3" } = {}) => async (p) => {
  await A.start(p, old ? "t-shirts" : "T-Shirts");
  await A.name(p, "Testing Tee Sand");
  await A.size(p, "M"); await A.size(p, "L"); await A.qty(p, "M", qtyM); await A.qty(p, "L", "0");
  await A.receive(p, old ? "central" : "Central"); await A.save(p);
};
// A perfume with the barcode printed on its box, typed (no camera in a test), one unit into Central.
const perfumeBox = (A, old, { code = "6291106065114" } = {}) => async (p) => {
  await A.start(p, old ? "perfumes" : "Perfumes");
  await A.name(p, "Testing Scent Cedar 50ml");
  await p.type(BARCODE_BOX, code); await p.keyboard.press("Enter"); await p.wait(1200);
  await A.receive(p, old ? "central" : "Central"); await A.qty(p, "_", "1"); await A.save(p);
};
// A perfume with a shop barcode received into a SHOP, not Central (the builder's job covers Central).
const perfumeShop = (A, old, { where } = {}) => async (p) => {
  await A.start(p, old ? "perfumes" : "Perfumes");
  await A.name(p, "Testing Scent Fig 30ml"); await A.autoBarcode(p);
  await A.receive(p, where || (old ? "marathon-pe" : "Marathon PE")); await A.qty(p, "_", "2"); await A.save(p);
};
// A sneaker with no style code: the exemption is recorded with the product.
const exempt = (A, old, { qty = "1" } = {}) => async (p) => {
  await A.start(p, old ? "sneakers" : "Sneakers"); await A.bypass(p, "Testing Handmade Loafer");
  await photo(p); await A.size(p, "7"); await A.qty(p, "7", qty);
  await A.receive(p, old ? "central" : "Central"); await A.save(p);
};
// The name is already in the catalogue: "use this" opens it (with what was typed, receivePrefill). Nothing is saved here.
const EXISTING = "Atelier Nine Amber Oud 100ml";
const useThis = (A, old, { typed = false } = {}) => async (p) => {
  await A.start(p, old ? "perfumes" : "Perfumes");
  if (typed) { await A.receive(p, old ? "central" : "Central"); await A.qty(p, "_", "4"); }
  await A.name(p, EXISTING); await p.wait(900);   // the duplicate check waits for typing to stop
  await A.pickDuplicate(p, EXISTING); await p.wait(1500);
};

const pair = (name, make, extra = {}) => ({ ...admin, ...extra, name, old: make(O, true), new: make(N, false) });
const planted = (name, make, oldOpts, newOpts) => ({ ...admin, name: `self-check: ${name}`, expect: "different", old: make(O, true, oldOpts), new: make(N, false, newOpts) });

export const jobs = [
  pair("save a new sneaker with a style code, two sizes, into Marathon PE", sneaker),
  planted("sneaker with a different quantity is caught", sneaker, {}, { qty8: "3" }),
  pair("save a clothing product, one size at 0, into Central", tee),
  planted("clothing with a different quantity is caught", tee, {}, { qtyM: "4" }),
  pair("save a perfume with the barcode printed on its box", perfumeBox),
  planted("a different box barcode is caught", perfumeBox, {}, { code: "6291106065121" }),
  pair("save a perfume received into a shop, not Central", perfumeShop),
  planted("a different receiving location is caught", perfumeShop, {}, { where: "Trophy" }),
  pair("save a sneaker without a style code (exemption recorded)", exempt),
  planted("a different exempt quantity is caught", exempt, {}, { qty: "2" }),
  // Opening an existing product writes nothing on this screen: its reads are compared (quiet).
  pair("duplicate: use the existing product instead", useThis, { quiet: true }),
  pair("add stock to an existing product, with the typed location and quantity carried", (A, old) => useThis(A, old, { typed: true }), { quiet: true }),
];

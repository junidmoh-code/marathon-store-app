// P20-add-g (S145T-TEST 3e helper): one more road through the New Product form (C203, C210) that no other P20 file takes:
// clothing received into a SHOP (Trophy), two sizes both received, a retail price and no stock price. The steps are the
// ones P20-add-more.mjs's tee uses (in batch 3 that road differed only by the productSaveIssues call S145E repaired).
// Made-up product, made-up data (signal-studio seed); the server is the fake one. Nothing paid, posted, printed or sent.
// WRITTEN, NOT RUN on this Mac (S145T: results come from the cloud run only).
const admin = { as: "super", role: "admin", size: "iphone", wait: 3000 };
// A picker's sheet with more than 12 choices draws only the rows near the top until something is typed in its
// Search box (parts/fields.jsx ChoiceList, LongList): type the label there first, then tap it in the sheet.
const pick = async (p, label) => { if (await p.$(".nx-sheet__b .nx-choice__q input")) await p.type(".nx-sheet__b .nx-choice__q input", label); await p.say(label, { in: ".nx-sheet__b" }); };
const NAME = "Testing Tee Plain Slate";

const O = {   // today: Admin > Products > Add Product
  start: async (p) => { await p.say("Add Product"); await p.select("select", "t-shirts"); await p.say("Continue"); },
  name: (p, t) => p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', t),
  size: (p, s) => p.say(s),
  qty: (p, s, n) => p.type(`input[aria-label="Quantity received, size ${s}"]`, n),
  receive: async (p, id) => { const all = await p.$$("select"); await all[all.length - 1].select(id); },
  retail: (p, r) => p.type('input[placeholder="Retail price (R)"]', r),
  save: async (p) => { await p.say("Save Product"); await p.sees(NAME); },
};
const N = {   // new: Products > Add Product
  start: async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']"); await p.tap("[data-act=category] button"); await pick(p, "T-Shirts"); await p.tap("[data-act=continue]"); },
  name: (p, t) => p.type("[data-testid=product-name]", t),
  size: (p, s) => p.tap(`.nx-sz[data-size="${s}"]`),
  qty: (p, s, n) => p.type(`input[data-qty="${s}"]`, n),
  receive: async (p, label) => { await p.tap("[data-act=receive-into] button"); await pick(p, label); },
  retail: async (p, r) => { await p.tap('input[placeholder="0.00"]', 1); await p.keyboard.type(r, { delay: 15 }); await p.settle(); },   // 0 = stock price, 1 = retail
  save: async (p) => { await p.tap("[data-act=save]"); await p.sees("Saved."); },
};

const tee = (A, old, { retail = "349" } = {}) => async (p) => {
  await A.start(p); await A.name(p, NAME);
  await A.size(p, "S"); await A.size(p, "M"); await A.qty(p, "S", "2"); await A.qty(p, "M", "1");
  await A.receive(p, old ? "trophy" : "Trophy"); await A.retail(p, retail); await A.save(p);
};

export const jobs = [
  { ...admin, name: "clothing into Trophy, two sizes, a retail price only", old: tee(O, true), new: tee(N, false) },
  // Planted: the new side types another retail price. This must be caught.
  { ...admin, name: "self-check: another retail price is caught", expect: "different", old: tee(O, true), new: tee(N, false, { retail: "399" }) },
];

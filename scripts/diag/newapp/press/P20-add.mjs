// P20-add: Add Product (what is it, the style code gate, the form), Still Saving, Share Out.
//
// Run at the three phone widths (the press tool also checks: no sideways scroll, 44 px targets, the keyboard
// leaving the typed-in field in sight, nothing moving on a press):
//   node scripts/diag/newapp/press.mjs <build> small     "^add-"     (320)
//   node scripts/diag/newapp/press.mjs <build> iphone    "^add-"     (390)
//   node scripts/diag/newapp/press.mjs <build> iphoneMax "^add-"     (440)
// Every screen here is named "add-…", so "^add-" runs exactly this file.
//
// Made-up data used (scripts/diag/signal-studio/seed.js): the style code lookup (resolveStyleCode) has no fake
// answer, so it returns { ok: true } and the gate lands on "Not in the catalogue". Seed product 0, Northpeak Court
// Classic White, carries style code QA1000-100, so typing that code shows the "check these first" rows. The steps
// "found", "existing" and "lookup unavailable" cannot be reached on this data (see the hand-in).
const ME = { as: "super" };
const NAME = "input[placeholder^='e.g. Nike Air Force']";       // the product form's Name
const CODE = "input[placeholder='CT8527-016']";                 // the gate's typed style code
const BYPASS_NAME = "input[placeholder^='e.g. Gucci']";          // the no-code sheet's Name

const toAdd = async (p) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap("[data-to='products.add']"); };
/** A picker row opens its sheet; the category list is long, so it is searched first (the row may be below the fold). */
const pick = async (p, row, words, search) => { await p.say("[aria-haspopup=dialog]", row); if (search) await p.type(".nx-choice__q input", search); await p.say("[role=radio]", words); };
const category = (p, words, search) => pick(p, "Category", words, search);
const clothingForm = async (p, words = "Hoodies", search = "hood") => { await toAdd(p); await category(p, words, search); await p.tap("[data-act=continue]"); };
const gate = async (p) => { await toAdd(p); await category(p, "Sneakers", "sneak"); await p.tap("[data-act=continue]"); };
const lookup = async (p, code) => { await gate(p); await p.type(CODE, code); await p.tap("[data-act=lookup]"); await p.wait(600); };
const sneakerForm = async (p) => { await lookup(p, "ZZ9999-001"); await p.tap("[data-act=details]"); };
/** Hub 1 is ticked by default and clothing may not use it: tick Hub 2 unless it already is. */
const hub2 = async (p) => { if (!(await p.$("[data-hub=hub2][aria-checked=true]"))) await p.tap("[data-hub=hub2]"); };
/** A number field by its label (Stock Price, Retail Price): tap it and type. */
const number = async (p, label, text) => { await p.say(".nx-fld--n", label); await p.keyboard.type(text, { delay: 40 }); await p.wait(400); };
/** A whole Hoodie: one size, two units, into `where`, then Save. Made-up data only; the test build turns the write on. */
const saved = async (p, where) => {
  await clothingForm(p);
  await p.type(NAME, "Zebrafin Press Test Hoodie");
  await p.tap(".nx-sz[data-size='M']");
  await p.type("input[data-qty='M']", "2");
  await pick(p, "Receive Into", where);
  await hub2(p);
  await p.tap("[data-act=save]"); await p.wait(1500);
};
const shareOut = (p) => saved(p, "Central");                       // stock landing at Central opens Share Out

export const screens = [
  // ── STEP 1 · WHAT IS IT? ──
  { name: "add-category", ...ME, go: toAdd, steps: [
    { name: "the category sheet opens", do: (p) => p.say("[aria-haspopup=dialog]", "Category") },
    { name: "searching the categories", do: async (p) => { await p.say("[aria-haspopup=dialog]", "Category"); await p.type(".nx-choice__q input", "ho"); }, may: ".nx-choice" },
    { name: "sneakers chosen: the style code line appears", do: (p) => category(p, "Sneakers", "sneak") },
    { name: "hoodies chosen: the no-code line appears", do: (p) => category(p, "Hoodies", "hood") },
    { name: "continue to the form", do: async (p) => { await category(p, "Hoodies", "hood"); await p.tap("[data-act=continue]"); } },
  ] },
  { name: "add-category-sheet", ...ME, go: async (p) => { await toAdd(p); await p.say("[aria-haspopup=dialog]", "Category"); } },

  // ── STEP 2 FOR SNEAKERS · THE STYLE CODE GATE ──
  { name: "add-gate", ...ME, go: gate, steps: [
    { name: "typing a style code: 'will be saved as' appears", do: (p) => p.type(CODE, "ZZ9999-001") },
    { name: "the lookup answers: not in the catalogue", do: async (p) => { await p.type(CODE, "ZZ9999-001"); await p.tap("[data-act=lookup]"); } },
    { name: "the no-code sheet opens", do: (p) => p.tap("[data-act=no-code]") },
    { name: "cancel goes back", do: (p) => p.tap("[data-act=cancel]") },
  ] },
  { name: "add-gate-bypass", ...ME, go: async (p) => { await gate(p); await p.tap("[data-act=no-code]"); }, steps: [
    { name: "typing the name", do: (p) => p.type(BYPASS_NAME, "Northpeak Court") },
    { name: "the duplicate search shows matches", do: async (p) => { await p.type(BYPASS_NAME, "Northpeak Court"); await p.tap("[data-act=dup-search]"); }, may: ".nx-item" },
    { name: "a reason is chosen", do: (p) => p.say("[role=checkbox]", "no style code at all") },
    { name: "all three done: add without a code", do: async (p) => {
      await p.type(BYPASS_NAME, "Northpeak Court"); await p.tap("[data-act=dup-search]"); await p.say("[role=checkbox]", "no style code at all"); await p.tap("[data-act=bypass]");
    } },
  ] },
  { name: "add-gate-unknown", ...ME, go: (p) => lookup(p, "ZZ9999-001"), steps: [
    { name: "enter the details", do: (p) => p.tap("[data-act=details]") },
    { name: "a different code", do: (p) => p.tap("[data-act=back]") },
  ] },
  // a code one of our own products carries: "but check these first" rows under the answer
  { name: "add-gate-unknown-similar", ...ME, go: (p) => lookup(p, "QA1000-100") },

  // ── STEP 2 · THE PRODUCT FORM ──
  { name: "add-form-sneaker", ...ME, go: sneakerForm, steps: [
    { name: "change the style code", do: (p) => p.tap("[data-act=change-code]") },
    { name: "typing a name", do: (p) => p.type(NAME, "Zebrafin") },
  ] },
  { name: "add-form", ...ME, go: clothingForm, steps: [
    // The "already in the catalogue" rows appear under the Name and push the form down. Not excused on purpose:
    // if this fails, the owner decides whether rows appearing under a typed name is allowed.
    { name: "typing a name that is in the catalogue", do: (p) => p.type(NAME, "Heavyweight Hoodie"), may: "[data-candidate]" },
    { name: "typing a new name", do: (p) => p.type(NAME, "Zebrafin") },
    { name: "a size is chosen: its quantity line appears", do: (p) => p.tap(".nx-sz[data-size='M']"), may: "[data-qty]" },
    { name: "receive into a place", do: (p) => pick(p, "Receive Into", "Central") },
    { name: "a hub is ticked", do: (p) => p.tap("[data-hub=hub2]") },
    { name: "typing a stock price", do: (p) => number(p, "Stock Price", "450") },
  ] },
  // with sizes chosen, so the quantity fields are there for the keyboard check
  { name: "add-form-filled", ...ME, go: async (p) => {
    await clothingForm(p); await p.type(NAME, "Zebrafin"); await p.tap(".nx-sz[data-size='M']"); await p.tap(".nx-sz[data-size='L']"); await pick(p, "Receive Into", "Central"); await hub2(p);
    await p.evaluate(() => document.activeElement?.blur?.());
  }, steps: [
    { name: "typing a quantity", do: (p) => p.type("input[data-qty='M']", "3") },
    { name: "a quantity one more", do: (p) => p.tap("button.nx-stepb[aria-label^='More']") },
  ] },
  { name: "add-form-onesize", ...ME, go: (p) => clothingForm(p, "Caps & Beanies", "cap") },
  { name: "add-form-perfume", ...ME, go: (p) => clothingForm(p, "Perfumes", "perf"), steps: [
    { name: "typing the printed barcode number", do: (p) => p.type("input[inputmode=numeric][placeholder^='…or type']", "6001234567890") },
    { name: "generate a shop barcode instead", do: (p) => p.tap("[data-act=barcode-auto]") },
  ] },

  // ── AFTER THE SAVE ──
  { name: "add-saved", ...ME, go: (p) => saved(p, "Hub 2"), steps: [
    { name: "add another", do: (p) => p.tap("[data-act=add-another]") },
  ] },
  { name: "add-saving", ...ME, go: async (p) => { await saved(p, "Hub 2"); await p.tap("[data-to='products.add.saving']"); } },
  // no connection: the row waits, with Try Now and the "keeps trying" note
  { name: "add-saving-offline", ...ME, store: { "qa.offline": "1" }, go: async (p) => { await saved(p, "Hub 2"); await p.tap("[data-to='products.add.saving']"); } },

  // ── SHARE OUT ──
  { name: "add-share-out", ...ME, go: shareOut, steps: [
    { name: "start distribution", do: (p) => p.tap("[data-act=start]") },
  ] },
  { name: "add-share-out-edit", ...ME, go: async (p) => { await shareOut(p); await p.tap("[data-act=start]"); }, steps: [
    { name: "a shop is ticked: its sizes appear", do: (p) => p.tap("[data-dest]"), may: ".nx-group" },
    { name: "one more unit to a shop", do: async (p) => { if (!(await p.$("[data-dest][aria-checked=true]"))) await p.tap("[data-dest]"); await p.tap("button.nx-stepb[aria-label^='More']"); } },
  ] },
];

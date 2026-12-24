// Same writes for P20-add (S145-REDESIGN): adding a product writes what today's Add Product writes.
// Made-up product, made-up data (signal-studio). WRITTEN, NOT YET RUN: the lead runs the browser jobs.
//
// A perfume: no style code, no required photo, keeps Hub 1, and its "generate a shop barcode instead"
// answer stands in for a box barcode (no camera in a test). One unit received into Central.
const NAME = "Testing Scent Amber 100ml";
const admin = { as: "super", role: "admin", size: "iphone", wait: 3000 };
// A picker's sheet with more than 12 choices draws only the rows near the top until something is typed in its
// Search box (parts/fields.jsx ChoiceList, LongList): type the label there first, then tap it in the sheet.
const pick = async (p, label) => { if (await p.$(".nx-sheet__b .nx-choice__q input")) await p.type(".nx-sheet__b .nx-choice__q input", label); await p.say(label, { in: ".nx-sheet__b" }); };

export const jobs = [
  { ...admin, name: "add a product with one unit received into Central",
    old: async (p) => {
      await p.say("Add Product");
      await p.select("select", "perfumes");                       // CategoryFirstStep's one <select>
      await p.say("Continue");
      await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', NAME);
      await p.say("Barcode unreadable — generate a shop barcode instead");
      const selects = await p.$$("select");                      // category, then "Receive into"
      await selects[selects.length - 1].select("central");
      await p.type('input[aria-label="Quantity received"]', "1");
      await p.say("Save Product");
      await p.sees(NAME);
    },
    new: async (p) => {
      await p.tap(".nx-tab[data-tab=products]");
      await p.tap("[data-to='products.add']");
      await p.tap("[data-act=category] button");
      await pick(p, "Perfumes");
      await p.say("Continue");
      await p.type("[data-testid=product-name]", NAME);
      await p.tap("[data-act=barcode-auto]");
      await p.tap("[data-act=receive-into] button");
      await pick(p, "Central");
      await p.type('input[data-qty="_"]', "1");
      await p.tap("[data-act=save]");
      await p.sees("Saved.");
    } },
  // add.lookup: the style code lookup calls the same server functions with the same code. Nothing is saved.
  { ...admin, name: "look a style code up", quiet: true,
    old: async (p) => {
      await p.say("Add Product"); await p.select("select", "sneakers"); await p.say("Continue");
      await p.type('input[placeholder="CT8527-016"]', "CT8527-016"); await p.say("Continue");
    },
    new: async (p) => {
      await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']");
      await p.tap("[data-act=category] button"); await pick(p, "Sneakers"); await p.say("Continue");
      await p.type("[data-testid=style-code]", "CT8527-016"); await p.tap("[data-act=lookup]");
    } },
  // add.exempt: a sneaker with no style code reaches the form; the exemption is only written with the save (photos needed).
  { ...admin, name: "no style code: the exemption reaches the form",
    old: async (p) => {
      await p.say("Add Product"); await p.select("select", "sneakers"); await p.say("Continue");
      await p.say("This shoe has no style code");
      await p.type('input[placeholder="e.g. Gucci Ace Leather Sneaker"]', "Testing Plain Runner");
      await p.say("Search existing products"); await p.say("This shoe has no style code at all");
      await p.say("Add without a style code");
      await p.sees("New Product");
    },
    new: async (p) => {
      await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']");
      await p.tap("[data-act=category] button"); await pick(p, "Sneakers"); await p.say("Continue");
      await p.tap("[data-act=no-code]");
      await p.type("[data-testid=bypass-name]", "Testing Plain Runner");
      await p.tap("[data-act=dup-search]"); await p.say("This shoe has no style code at all");
      await p.tap("[data-act=bypass]");
      await p.sees("New Product");
    }, quiet: true },
  // Self-check: a different name must be caught.
  { ...admin, name: "self-check: a different name is caught", expect: "different",
    old: async (p) => {
      await p.say("Add Product"); await p.select("select", "perfumes"); await p.say("Continue");
      await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', NAME);
      await p.say("Barcode unreadable — generate a shop barcode instead");
      const selects = await p.$$("select"); await selects[selects.length - 1].select("central");
      await p.type('input[aria-label="Quantity received"]', "1");
      await p.say("Save Product");
    },
    new: async (p) => {
      await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']");
      await p.tap("[data-act=category] button"); await pick(p, "Perfumes"); await p.say("Continue");
      await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', `${NAME} X`);
      await p.tap("[data-act=barcode-auto]");
      await p.tap("[data-act=receive-into] button"); await pick(p, "Central");
      await p.type('input[data-qty="_"]', "1");
      await p.tap("[data-act=save]");
    } },
];

// Same writes for P20-add (S145-REDESIGN): adding a product writes what today's Add Product writes.
// Made-up product, made-up data (signal-studio). WRITTEN, NOT YET RUN: the lead runs the browser jobs.
//
// A perfume: no style code, no required photo, keeps Hub 1, and its "generate a shop barcode instead"
// answer stands in for a box barcode (no camera in a test). One unit received into Central.
const NAME = "Testing Scent Amber 100ml";
const admin = { as: "super", role: "admin", size: "iphone", wait: 3000 };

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
      await p.type('input[aria-label="Quantity received, size Quantity"]', "1");
      await p.say("Save Product");
      await p.sees(NAME);
    },
    new: async (p) => {
      await p.tap(".nx-tab[data-tab=products]");
      await p.tap("[data-to='products.add']");
      await p.say("Category");
      await p.say("Perfumes");
      await p.say("Continue");
      await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', NAME);
      await p.tap("[data-act=barcode-auto]");
      await p.say("Receive Into");
      await p.say("Central");
      await p.type('input[data-qty="_"]', "1");
      await p.tap("[data-act=save]");
      await p.sees("Saved.");
    } },
  // Self-check: a different name must be caught.
  { ...admin, name: "self-check: a different name is caught", expect: "different",
    old: async (p) => {
      await p.say("Add Product"); await p.select("select", "perfumes"); await p.say("Continue");
      await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', NAME);
      await p.say("Barcode unreadable — generate a shop barcode instead");
      const selects = await p.$$("select"); await selects[selects.length - 1].select("central");
      await p.type('input[aria-label="Quantity received, size Quantity"]', "1");
      await p.say("Save Product");
    },
    new: async (p) => {
      await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']");
      await p.say("Category"); await p.say("Perfumes"); await p.say("Continue");
      await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', `${NAME} X`);
      await p.tap("[data-act=barcode-auto]");
      await p.say("Receive Into"); await p.say("Central");
      await p.type('input[data-qty="_"]', "1");
      await p.tap("[data-act=save]");
    } },
];

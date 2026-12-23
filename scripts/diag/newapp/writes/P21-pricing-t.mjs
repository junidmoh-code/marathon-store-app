// P21-pricing, the jobs P21-pricing.mjs does not have (S145T-TEST): Missing Prices, Bulk Pricing with its history,
// Specials, Marketing Lists, Categories and Sizes. Made-up data only.
// - Today's Admin remembers its section on the device. Each job starts it on the right one, so neither app changes it.
// - `qa.p21.writes` switches the new buttons on, only where the made-up database is.
// - Products are named, not counted, where both apps name them. In the made-up data six products are on special
//   (a retail write on those is refused), and four lack a price: Airstride Navy (on special), Skyline (stock price),
//   Box Logo Tee (retail price), Leather Belt (stock price), in that order, newest first.
const on = { "qa.p21.writes": "1" };
const admin = (section) => ({ as: "super", role: "admin", size: "iphone", store: { ...on, marathon_admin_section: section } });
const missing = admin("missing-prices"), bulk = admin("bulk-pricing"), specials = admin("specials"), taxonomy = admin("taxonomy");
const marketing = { as: "super", role: "marketing", size: "iphone", store: on };

const SKYLINE = "Velo Skyline Mesh Ice Blue", TEE = "Northpeak Box Logo Tee Forest", BELT = "Kairo Leather Belt Brown";
const RUNNER = "Solstice Retro Runner Cream Green", GREY = "Solstice Retro Runner Grey Red", MID = "Northpeak Heritage Mid Burgundy", GUM = "Kairo Terrace Gum Sole Forest";

const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
// No row on the Products screen leads to Categories and Sizes: it is in the menu of All Products.
const openTaxonomy = async (p) => { await open(p, "products.list"); await p.tap('[aria-label="Other product lists"]'); await p.say("Categories and Sizes"); };
/** Tap a box, choose all that is in it, type over it. */
const over = async (p, css, text) => { await p.tap(css); await p.evaluate(() => document.activeElement.select()); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };
/** What the phone's date picker does when a day is chosen. The picker itself is not part of either page. */
const day = async (p, css, iso) => {
  const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`);
  await h.evaluate((e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, iso);
  await p.settle();
};
const O = {
  row: (p, n) => p.tap("input[type=checkbox]", n),   // today's Missing Prices does not name its boxes: 1 Skyline, 2 Box Logo Tee, 3 Leather Belt
  tick: (p, name) => p.tap(`input[type=checkbox][aria-label="Select ${name}"]`),
  go: async (p, word = "Apply · ") => { await p.say("Preview…"); await p.say(word); },
};
const N = {
  tick: (p, name) => p.tap(`[data-act=tick][aria-label="Select ${name}"]`),
  go: async (p) => { await p.tap("[data-act=preview]"); await p.tap("[data-act=confirm]"); },
};
const PRICE = 'input[placeholder="0.00"]', PCT = 'input[placeholder="% e.g. -20"]';
// The boxes beside the percentage: Retail, Stock, Special, in that order in both apps.
const oldBox = (p, n) => p.tap("input[type=checkbox]:not([aria-label])", n), newBox = (p, n) => p.tap(".nx-foot [role=checkbox]", n);
const editMid = (retail, side) => async (p) => {
  if (side === "old") { await p.say("✎ Edit price"); await over(p, '[role=dialog] input[aria-label="Stock price"]', "600"); await over(p, '[role=dialog] input[aria-label="Retail price"]', retail); await p.say("Save"); return; }
  await open(p, "products.marketing"); await p.tap("[data-act=edit-price]"); await over(p, "[data-testid=stock-price]", "600"); await over(p, "[data-testid=retail-price]", retail); await p.tap("[data-act=save-price]");
};

/** Today's admin menu has a "Categories" of its own; the panel's button is the one beside "Size runs". */
const oldPanel = async (p, words) => { const n = await p.evaluate((w) => [...document.querySelectorAll("button")].filter((e) => e.getClientRects().length && !e.closest("[inert]")).findIndex((e) => e.textContent.trim() === w && e.previousElementSibling?.textContent.trim() === "Size runs"), words); if (n < 0) throw new Error(`no panel button ${words}`); await p.tap("button", n); };

export const jobs = [
  /* ── Missing Prices ── */
  { ...missing, name: "missing prices: a stock price, Save and Next, then the next one's retail price",
    old: async (p) => { await p.say("Edit Price", { n: 1 }); await p.type(PRICE, "500"); await p.say("Save & Next"); await p.type(PRICE, "300"); await p.say("Save & Next"); },
    new: async (p) => { await open(p, "products.prices"); await p.tap("[data-act=edit]", 1); await p.type(PRICE, "500"); await p.tap("[data-act=save-next]"); await p.type(PRICE, "300"); await p.tap("[data-act=save-next]"); } },
  { ...missing, name: "missing prices: Enter on the keyboard saves the price",
    old: async (p) => { await p.say("Edit Price", { n: 2 }); await p.type(PRICE, "300"); await p.keyboard.press("Enter"); },
    new: async (p) => { await open(p, "products.prices"); await p.tap("[data-act=edit]", 2); await p.type(PRICE, "300"); await p.keyboard.press("Enter"); } },
  { ...missing, name: "missing prices: oldest first, then price the first one",
    old: async (p) => { await p.select('select:has(option[value="oldest"])', "oldest"); await p.settle(); await p.say("Edit Price"); await p.type(PRICE, "90"); await p.say("Save & Next"); },
    new: async (p) => { await open(p, "products.prices"); await p.tap('[aria-label="Sort"]'); await p.say("Oldest First"); await p.tap("[data-act=edit]"); await p.type(PRICE, "90"); await p.tap("[data-act=save-next]"); } },
  { ...missing, name: "missing prices: search, then price what is found",
    old: async (p) => { await p.type('input[placeholder^="Search name, SKU"]', "Belt"); await p.say("Edit Price"); await p.type(PRICE, "90"); await p.say("Save & Next"); },
    new: async (p) => { await open(p, "products.prices"); await p.type(".nx-search input", "Belt"); await p.tap("[data-act=edit]"); await p.type(PRICE, "90"); await p.tap("[data-act=save-next]"); } },
  { ...missing, name: "missing prices: look at the photo large, close it, save the price",
    old: async (p) => { await p.say("Edit Price", { n: 1 }); await p.tap('[title="Tap to expand"]'); await p.tap('[aria-label="Close"]'); await p.type(PRICE, "500"); await p.say("Save & Next"); },
    new: async (p) => { await open(p, "products.prices"); await p.tap("[data-act=edit]", 1); await p.tap("[data-act=photo]"); await p.say("Close", { in: ".nx-cover" }); await p.type(PRICE, "500"); await p.tap("[data-act=save-next]"); } },
  { ...missing, name: "missing prices: a T-shirt above its price limit is warned about", quiet: true,
    old: async (p) => { await p.say("Edit Price", { n: 2 }); await p.type(PRICE, "650"); await p.sees("above the R500 limit for this category"); },
    new: async (p) => { await open(p, "products.prices"); await p.tap("[data-act=edit]", 2); await p.type(PRICE, "650"); await p.sees("above the R500 limit for this category"); } },
  { ...missing, name: "missing prices: one stock price on two products, Apply, then Undo",
    old: async (p) => { await O.row(p, 1); await O.row(p, 3); await p.type('input[placeholder="Stock price (R)"]', "90"); await O.go(p); await p.say("Undo"); },
    new: async (p) => { await open(p, "products.prices"); await N.tick(p, SKYLINE); await N.tick(p, BELT); await p.type('input[placeholder="Stock price"]', "90"); await N.go(p); await p.tap("[data-act=undo]"); } },
  { ...missing, name: "missing prices: overwrite a stock price that is already there",
    old: async (p) => { await O.row(p, 1); await O.row(p, 2); await p.type('input[placeholder="Stock price (R)"]', "120"); await p.say("Preview…"); await p.say("Overwrite existing prices"); await p.say("Apply · 2"); },
    new: async (p) => { await open(p, "products.prices"); await N.tick(p, SKYLINE); await N.tick(p, TEE); await p.type('input[placeholder="Stock price"]', "120"); await p.tap("[data-act=preview]"); await p.tap('[role=switch][aria-label="Overwrite Existing Prices"]'); await p.say("Apply · 2"); } },

  /* ── Bulk Pricing ── */
  { ...bulk, name: "bulk pricing: set a stock and a retail price on two products",
    old: async (p) => { await O.tick(p, RUNNER); await O.tick(p, GREY); await p.say("Set price"); await p.type('input[placeholder="Stock price (R)"]', "600"); await p.type('input[placeholder="Retail price (R)"]', "1350"); await O.go(p); },
    new: async (p) => { await open(p, "products.pricing"); await N.tick(p, RUNNER); await N.tick(p, GREY); await p.say("Set Price", { in: ".nx-foot" }); await p.type('input[placeholder="Stock price"]', "600"); await p.type('input[placeholder="Retail price"]', "1350"); await N.go(p); } },
  { ...bulk, name: "bulk pricing: -20% on retail and stock",
    old: async (p) => { await O.tick(p, RUNNER); await p.type(PCT, "-20"); await oldBox(p, 1); await O.go(p); },
    new: async (p) => { await open(p, "products.pricing"); await N.tick(p, RUNNER); await p.type(PCT, "-20"); await newBox(p, 1); await N.go(p); } },
  { ...bulk, name: "bulk pricing: -20% as a special that ends with new stock",
    old: async (p) => { await O.tick(p, RUNNER); await p.type(PCT, "-20"); await oldBox(p, 2); await O.go(p); },
    new: async (p) => { await open(p, "products.pricing"); await N.tick(p, RUNNER); await p.type(PCT, "-20"); await newBox(p, 2); await N.go(p); } },
  { ...bulk, name: "bulk pricing: apply a change, then restore it from the history",
    old: async (p) => { await O.tick(p, RUNNER); await p.type(PCT, "-10"); await O.go(p); await p.say("Restore"); await p.say("Restore", { n: 1 }); await p.sees("Restored 1 product"); },
    new: async (p) => { await open(p, "products.pricing"); await N.tick(p, RUNNER); await p.type(PCT, "-10"); await N.go(p); await p.tap("[data-act=restore]"); await p.tap("[data-act=confirm-restore]"); await p.sees("Restored 1 product"); } },

  /* ── Specials ── */
  { ...specials, name: "specials: start one at 20% off with a planned end",
    old: async (p) => { await p.type('input[placeholder^="Search name, SKU"]', "Terrace"); await O.tick(p, GUM); await p.type('input[placeholder="% off e.g. 20"]', "20"); await day(p, "input[type=date]", "2026-12-31"); await O.go(p, "Start special · "); },
    new: async (p) => { await open(p, "products.specials"); await p.type(".nx-search input", "Terrace"); await N.tick(p, GUM); await p.type('input[placeholder="% off, e.g. 20"]', "20"); await day(p, 'input[type=date][aria-label="Planned End"]', "2026-12-31"); await N.go(p); } },
  { ...specials, name: "specials: start one at a sale price, no planned end",
    old: async (p) => { await p.type('input[placeholder^="Search name, SKU"]', "Terrace"); await O.tick(p, GUM); await p.say("Sale price"); await p.type('input[placeholder="Sale price (R)"]', "999"); await O.go(p, "Start special · "); },
    new: async (p) => { await open(p, "products.specials"); await p.type(".nx-search input", "Terrace"); await N.tick(p, GUM); await p.say("Sale Price", { in: ".nx-foot" }); await p.type('input[placeholder="Sale price"]', "999"); await N.go(p); } },

  /* ── Marketing Lists ── */
  { ...marketing, name: "marketing: change one product's stock and retail price", old: editMid("1250", "old"), new: editMid("1250", "new") },
  { ...marketing, name: "marketing: -10% on two products, Apply, then Undo",
    old: async (p) => { await O.tick(p, MID); await O.tick(p, GREY); await p.type(PCT, "-10"); await O.go(p); await p.say("Undo"); },
    new: async (p) => { await open(p, "products.marketing"); await N.tick(p, MID); await N.tick(p, GREY); await p.type(PCT, "-10"); await N.go(p); await p.tap("[data-act=undo]"); } },
  { ...marketing, name: "marketing: set one price on a product",
    old: async (p) => { await O.tick(p, MID); await p.say("Set price"); await p.type('input[aria-label="New stock price"]', "500"); await p.type('input[aria-label="New retail price"]', "1100"); await O.go(p); },
    new: async (p) => { await open(p, "products.marketing"); await N.tick(p, MID); await p.say("Set Price", { in: ".nx-foot" }); await p.type('input[placeholder="Stock"]', "500"); await p.type('input[placeholder="Retail"]', "1100"); await N.go(p); } },
  { ...marketing, name: "marketing: take a product off the Marketing list",
    old: async (p) => { await p.tap('button[title="Remove from Marketing"]'); },
    new: async (p) => { await open(p, "products.marketing"); await p.tap("[data-act=remove]"); } },
  { ...marketing, name: "marketing: take a product off the Display list",
    old: async (p) => { await p.say("Display"); await p.tap('button[title="Remove from Display"]'); },
    new: async (p) => { await open(p, "products.marketing"); await p.say("Display", { in: '[aria-label="List"]' }); await p.tap('[data-act=remove][aria-label="Remove from Display"]'); } },

  /* ── Categories and Sizes ── */
  { ...taxonomy, name: "sizes: add 5XL to the letter sizes",
    old: async (p) => { await p.type('input[placeholder="Add size (e.g. 5XL)"]', "5XL"); await p.say("Add size"); },
    new: async (p) => { await openTaxonomy(p); await p.type("[data-testid=add-size-apparel]", "5XL"); await p.tap("[data-act=add-size]"); } },
  { ...taxonomy, name: "categories: create one, one size, no refill, no display checks",
    old: async (p) => { await oldPanel(p, "Categories"); await p.type('input[placeholder="e.g. Scarves"]', "Made Up Scarves"); await p.say("One size"); await p.say("No refill"); await p.say("No"); await p.say("Create category"); },
    new: async (p) => { await openTaxonomy(p); await p.say("Categories", { in: '[aria-label="Panel"]' }); await p.type("[data-testid=new-category-name]", "Made Up Scarves"); await p.say("SizesApparel (letters)"); await p.say("One Size"); await p.say("No Refill", { in: '[aria-label="Refill lane"]' }); await p.say("No", { in: '[aria-label="Display checks"]' }); await p.tap("[data-act=create-category]"); } },
  { ...taxonomy, name: "categories: rename the first one and give it a size run",
    old: async (p) => { await oldPanel(p, "Categories"); await p.say("Edit"); await over(p, "input:not([placeholder]):not([type])", "Trainers"); await p.select('select:has(option[value="footwear"])', "footwear"); await p.settle(); await p.say("Save"); },
    new: async (p) => { await openTaxonomy(p); await p.say("Categories", { in: '[aria-label="Panel"]' }); await p.tap("[data-act=edit-category]"); await over(p, "[data-testid=category-label]", "Trainers"); await p.say("Size RunCustom sizes"); await p.say("Footwear (UK)"); await p.tap("[data-act=save-category]"); } },

  /* ── Categories: the made-up data has no product without one, so only the empty screens can be shown ── */
  { ...admin("assign-categories"), name: "categories: nothing left to assign", quiet: true,
    old: async (p) => { await p.sees("Every product has a category"); },
    new: async (p) => { await open(p, "products.categories"); await p.sees("Every product has a category"); } },
  { ...admin("review-categories"), name: "categories: nothing uncategorised left to sort", quiet: true,
    old: async (p) => { await p.sees("All sorted"); },
    new: async (p) => { await open(p, "products.categories"); await p.say("Uncategorised", { in: '[aria-label="Which products"]' }); await p.sees("All sorted"); } },

  { ...marketing, name: "self-check: a retail price one rand off must be caught", expect: "different", old: editMid("1250", "old"), new: editMid("1251", "new") },
];

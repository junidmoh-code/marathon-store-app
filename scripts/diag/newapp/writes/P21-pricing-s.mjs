// P21-pricing-s: Categories, both halves. more.js "uncategorised" adds four made-up products without a (new) category:
// a tee with none at all, a cap still "Uncategorized", a bag without the new one, and a legacy sneaker. NOT RUN by the writer.
const at = (section) => ({ as: "super", role: "admin", size: "iphone", store: { "qa.p21.writes": "1", "qa.more": "uncategorised", marathon_admin_section: section } });
const assign = at("assign-categories"), sort = at("review-categories");
const TEE = "Made Up Loose Tee Plain", CAP = "Made Up Loose Cap Plain", BAG = "Made Up Loose Bag Plain";
const half = async (p, words) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.categories']"); if (words) await p.say(words, { in: ".nx-seg" }); };
const row = (name) => `.nx-item:has([aria-label="Select ${name}"])`;
const pick = async (p, choice) => { await p.say("Assign To", { in: ".nx-foot" }); await p.say(choice, { in: "#nx-sheets" }); await p.wait(500); };
/** Today's Categories list names neither its tick nor its "Move to": both are found in the row of the product. */
const oldRow = async (p, name) => { const n = await p.evaluate((name) => [...document.querySelectorAll("input[type=checkbox]")].findIndex((e) => e.parentElement.textContent.includes(name)), name); if (n < 0) throw new Error(`no row for ${name}`); return n; };
const oldMove = async (p, name, sub) => { const n = await oldRow(p, name); const h = await p.evaluateHandle((n) => document.querySelectorAll("input[type=checkbox]")[n].parentElement.querySelector("select"), n); await h.asElement().select(sub); await p.settle(); };

const O = {
  one: async (p, name, label) => { await p.tap(`[aria-label="Assign a category to ${name}"]`); await p.say(label); },
  bulk: async (p) => { await p.tap(`[aria-label="Select ${TEE}"]`); await p.tap(`[aria-label="Select ${CAP}"]`); await p.select('select[aria-label="Assign selected to"]', "t-shirts"); await p.settle(); await p.tap('select[aria-label="Assign selected to"] + button'); await p.say("Assign 2"); },
  sort2: async (p) => { await p.tap("input[type=checkbox]", await oldRow(p, TEE)); await p.tap("input[type=checkbox]", await oldRow(p, CAP)); await p.select('select:has(option[value="Bags"])', "Bags"); await p.settle(); await p.say("Review & assign"); await p.say("Assign 2"); },
};
const N = {
  one: async (p, name, label) => { await p.tap(`${row(name)} [data-act=pick]`); await p.say(label, { in: "#nx-sheets" }); },
  bulk: async (p) => { await p.tap(`[aria-label="Select ${TEE}"]`); await p.tap(`[aria-label="Select ${CAP}"]`); await pick(p, "T-Shirts"); await p.tap("[data-act=assign]"); await p.say("Assign 2"); },
  sort2: async (p) => { await p.tap(`[aria-label="Select ${TEE}"]`); await p.tap(`[aria-label="Select ${CAP}"]`); await pick(p, "Bags"); await p.tap("[data-act=review]"); await p.say("Assign 2"); },
};

export const jobs = [
  { ...assign, name: "categories: pick one for a product, then Undo",
    old: async (p) => { await O.one(p, BAG, "Bags"); await p.wait(600); await p.say("Undo 1"); await p.wait(800); },
    new: async (p) => { await half(p); await N.one(p, BAG, "Bags"); await p.wait(600); await p.tap("[data-act=undo]"); await p.wait(800); } },
  { ...assign, name: "categories: pick one for a product",
    old: async (p) => { await O.one(p, BAG, "Bags"); await p.wait(800); }, new: async (p) => { await half(p); await N.one(p, BAG, "Bags"); await p.wait(800); } },
  { ...assign, name: "categories: two ticked, one category for both, asked first",
    old: async (p) => { await O.bulk(p); await p.wait(800); }, new: async (p) => { await half(p); await N.bulk(p); await p.wait(800); } },
  { ...assign, name: "categories: stamp the legacy sneakers",
    old: async (p) => { await p.say("Auto-assign to Sneakers"); await p.say("Assign 1"); await p.wait(800); },
    new: async (p) => { await half(p); await p.tap("[data-act=stamp]"); await p.say("Assign 1"); await p.wait(800); } },
  { ...assign, name: "categories: from the large photo",
    old: async (p) => { await p.tap(`[aria-label="Open photo of ${TEE}"]`); await p.select(`select[aria-label="Assign a category to ${TEE}"]`, "t-shirts"); await p.wait(1000); },
    new: async (p) => { await half(p); await p.tap(`[aria-label="Open photo of ${TEE}"]`); await p.say("T-Shirts", { in: ".nx-cover" }); /* the categories are listed in the photo cover itself */ await p.wait(1000); } },
  { ...sort, name: "uncategorised: move one, then Undo",
    old: async (p) => { await oldMove(p, CAP, "Caps & Hats"); await p.wait(600); await p.say("Undo"); await p.wait(800); },
    new: async (p) => { await half(p, "Uncategorised"); await p.tap(`${row(CAP)} [data-act=move]`); await p.say("Caps & Hats", { in: "#nx-sheets" }); await p.wait(600); await p.tap("[data-act=undo]"); await p.wait(800); } },
  { ...sort, name: "uncategorised: two ticked, reviewed, then assigned",
    old: async (p) => { await O.sort2(p); await p.wait(800); }, new: async (p) => { await half(p, "Uncategorised"); await N.sort2(p); await p.wait(800); } },
  // Planted: the new side gives the bag another category.
  { ...assign, name: "self-check: another category is caught", expect: "different",
    old: async (p) => { await O.one(p, BAG, "Bags"); await p.wait(800); }, new: async (p) => { await half(p); await N.one(p, BAG, "Belts"); await p.wait(800); } },
];

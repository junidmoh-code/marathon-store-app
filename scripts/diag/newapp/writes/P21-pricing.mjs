// P21-pricing same writes (S145-REDESIGN): the price jobs of Admin (Missing Prices, Bulk Pricing, Specials), done in
// today's Admin tabs and in the new Products screens, on the made-up data only. Every new write button is off with
// "Not tested yet" until its job here has passed and been reviewed (the one switch, src/next/writes.js). The made-up-data
// build (scripts/diag/newapp/vite.qa.mjs) turns them all on by itself, so these jobs can press them.
// Today's Admin remembers its section on the device: each job starts it there, so neither app writes it (as P21-pricing-t.mjs).
const admin = (section) => ({ as: "super", role: "admin", size: "iphone", store: { marathon_admin_section: section } });
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };

// Missing Prices in the made-up data (scripts/diag/signal-studio/seed.js, products 3, 9, 24, 40), newest first:
// Airstride Navy (no retail, ON SPECIAL: a retail write on it is refused, so a job on it writes nothing), Skyline (no
// stock price), Box Logo Tee (no retail), Leather Belt (no stock price). The jobs below never use Airstride. Row 0 is
// Airstride, so they name their product (new app) or, where today's Admin names nothing, count only once all four rows
// are drawn (the order is then fixed: 1 Skyline, 2 Box Logo Tee).
const AIRSTRIDE = "Velo Airstride 90 Midnight Navy", SKYLINE = "Velo Skyline Mesh Ice Blue", TEE = "Northpeak Box Logo Tee Forest", BELT = "Kairo Leather Belt Brown";
/** Wait (up to 20 s) until every name is on the screen: the list has come from the made-up database. */
const rows = async (p, ...names) => {
  for (let i = 0; i < 80; i++) {
    if (await p.evaluate((ns) => { const t = document.body.innerText.replace(/\s+/g, " "); return ns.every((n) => t.includes(n)); }, names)) { await p.settle(); return; }
    await p.wait(250);
  }
  throw new Error(`Missing Prices never showed ${names.join(", ")}`);
};
const ALL = [AIRSTRIDE, SKYLINE, TEE, BELT];

export const jobs = [
  { ...admin("missing-prices"), name: "missing prices: one product (Skyline, no stock price), Save and Next",
    old: async (p) => { await rows(p, ...ALL); await p.say("Edit Price", { n: 1 }); await p.type('input[placeholder="0.00"]', "250"); await p.say("Save & Next"); },
    new: async (p) => { await open(p, "products.prices"); await rows(p, SKYLINE); await p.tap(`[data-act=edit][aria-label="Set the price of ${SKYLINE}"]`); await p.type('input[placeholder="0.00"]', "250"); await p.tap("[data-act=save-next]"); } },
  { ...admin("missing-prices"), name: "missing prices: two products (Skyline no stock, Box Logo Tee no retail), one price each, preview then Apply",
    old: async (p) => { await rows(p, ...ALL); await p.tap('input[type=checkbox]', 1); await p.tap('input[type=checkbox]', 2); await p.type('input[placeholder="Stock price (R)"]', "120"); await p.type('input[placeholder="Retail price (R)"]', "260"); await p.say("Preview…"); await p.say("Apply · "); },
    new: async (p) => { await open(p, "products.prices"); await rows(p, SKYLINE, TEE); await p.tap(`[data-act=tick][aria-label="Select ${SKYLINE}"]`); await p.tap(`[data-act=tick][aria-label="Select ${TEE}"]`); await p.type('input[placeholder="Stock price"]', "120"); await p.type('input[placeholder="Retail price"]', "260"); await p.tap("[data-act=preview]"); await p.tap("[data-act=confirm]"); } },
  { ...admin("bulk-pricing"), name: "bulk pricing: -10% on one product, preview then Apply",
    old: async (p) => { await p.tap('input[type=checkbox]:not([disabled])', 0); await p.type('input[placeholder="% e.g. -20"]', "-10"); await p.say("Preview…"); await p.say("Apply · "); },
    new: async (p) => { await open(p, "products.pricing"); await p.tap("[data-act=tick]:not([disabled])", 0); await p.type('input[placeholder="% e.g. -20"]', "-10"); await p.tap("[data-act=preview]"); await p.tap("[data-act=confirm]"); } },
  { ...admin("specials"), name: "specials: end one running special",
    old: async (p) => { await p.tap('input[type=checkbox]', 0); await p.say("End special on 1 product…"); await p.say("End special · "); },
    new: async (p) => { await open(p, "products.specials"); await p.tap("[data-act=tick-end]", 0); await p.tap("[data-act=end]"); await p.tap("[data-act=confirm]"); } },
  { ...admin("bulk-pricing"), name: "check: the preview's Cancel writes nothing, Apply does (must differ)", expect: "different",
    old: async (p) => { await p.tap('input[type=checkbox]:not([disabled])', 0); await p.type('input[placeholder="% e.g. -20"]', "-10"); await p.say("Preview…"); await p.say("Apply · "); },
    new: async (p) => { await open(p, "products.pricing"); await p.tap("[data-act=tick]:not([disabled])", 0); await p.type('input[placeholder="% e.g. -20"]', "-10"); await p.tap("[data-act=preview]"); await p.keyboard.press("Escape"); await p.wait(800); } },
];

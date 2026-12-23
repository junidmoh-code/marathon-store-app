// P21-pricing same writes (S145-REDESIGN): the price jobs of Admin (Missing Prices, Bulk Pricing, Specials), done in
// today's Admin tabs and in the new Products screens, on the made-up data only. Every new write button is off with
// "Not tested yet" until its job here has passed and been reviewed (the one switch, src/next/writes.js). The made-up-data
// build (scripts/diag/newapp/vite.qa.mjs) turns them all on by itself, so these jobs can press them.
// Today's Admin remembers its section on the device: each job starts it there, so neither app writes it (as P21-pricing-t.mjs).
const admin = (section) => ({ as: "super", role: "admin", size: "iphone", store: { marathon_admin_section: section } });
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };

export const jobs = [
  { ...admin("missing-prices"), name: "missing prices: one product, Save and Next",
    old: async (p) => { await p.say("Edit Price"); await p.type('input[placeholder="0.00"]', "250"); await p.say("Save & Next"); },
    new: async (p) => { await open(p, "products.prices"); await p.tap("[data-act=edit]"); await p.type('input[placeholder="0.00"]', "250"); await p.tap("[data-act=save-next]"); } },
  { ...admin("missing-prices"), name: "missing prices: two products, one price, preview then Apply",
    old: async (p) => { await p.tap('input[type=checkbox]', 0); await p.tap('input[type=checkbox]', 1); await p.type('input[placeholder="Stock price (R)"]', "120"); await p.type('input[placeholder="Retail price (R)"]', "260"); await p.say("Preview…"); await p.say("Apply · "); },
    new: async (p) => { await open(p, "products.prices"); await p.tap("[data-act=tick]", 0); await p.tap("[data-act=tick]", 1); await p.type('input[placeholder="Stock price"]', "120"); await p.type('input[placeholder="Retail price"]', "260"); await p.tap("[data-act=preview]"); await p.tap("[data-act=confirm]"); } },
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

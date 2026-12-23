// Same writes for package P11-locator: Stock Audit (writes), Stock Locator and Total Stock (read only).
const SHOE = "Velo Airstride 90 Sail Orange";
const audit = { as: "super", size: "iphone", role: "stock_audit" };
const locator = { as: "super", size: "iphone", role: "stock_locator" };
const totals = { as: "super", size: "iphone", role: "total_stock", quiet: true };
const FIELD = 'input[placeholder="Name, brand or code"]';   // the same words in both apps

export const jobs = [
  // ── Stock Audit: the one action, "Fixed", on each half ──
  { ...audit, name: "audit: out of stock line fixed, hub 1",
    old: (p) => p.say("Fixed"),
    new: (p) => p.tap("[data-act=fixed]") },
  { ...audit, name: "audit: out of stock line fixed, hub 2",
    old: async (p) => { await p.say("Hub 2"); await p.say("Fixed"); },
    new: async (p) => { await p.say("Hub 2"); await p.tap("[data-act=fixed]"); } },
  { ...audit, name: "audit: audit line fixed, first shop",
    old: async (p) => { await p.say("Audit"); await p.say("Fixed"); },
    new: async (p) => { await p.say("Audit"); await p.tap("[data-act=fixed]"); } },
  { ...audit, name: "audit: audit line fixed, Trophy",
    old: async (p) => { await p.say("Audit"); await p.say("Trophy"); await p.say("Fixed"); },
    new: async (p) => { await p.say("Audit"); await p.say("Trophy"); await p.tap("[data-act=fixed]"); } },
  { ...audit, as: "assistant", name: "audit: one-shop viewer, audit line fixed",
    old: async (p) => { await p.say("Audit"); await p.say("Fixed"); },
    new: async (p) => { await p.say("Audit"); await p.tap("[data-act=fixed]"); } },
  { ...audit, name: "audit: self-check, another line fixed", expect: "different",
    old: (p) => p.say("Fixed"),
    new: (p) => p.tap("[data-act=fixed]", 1) },

  // ── Stock Locator: reads one product at nine places; stores the recent list on this device ──
  { ...locator, name: "locator: find a product by name and open it", quiet: true,
    old: async (p) => { await p.type(FIELD, "Velo Airstride"); await p.say(SHOE); await p.sees("in stock"); },
    new: async (p) => { await p.type(FIELD, "Velo Airstride"); await p.say(SHOE); await p.sees("in stock"); } },
  { ...locator, name: "locator: choose a size", quiet: true,
    old: async (p) => { await p.type(FIELD, "Velo Airstride"); await p.say(SHOE); await p.tap(".sl-pill"); },
    new: async (p) => { await p.type(FIELD, "Velo Airstride"); await p.say(SHOE); await p.tap(".nx-sz"); } },

  // ── Total Stock: one-shot reads for the rows on screen ──
  // Open question 1 (the next-page observer's root): opening must read the same first page as today at each phone size.
  ...["small", "iphone", "iphoneMax"].map((size) => ({ ...totals, size, name: `totals: open, first page only, ${size}`, old: (p) => p.wait(2500), new: (p) => p.wait(2500) })),
  { ...totals, name: "totals: open, least first",
    old: (p) => p.say("Least first"),
    new: (p) => p.say("Least First") },
  { ...totals, name: "totals: refresh",
    old: (p) => p.say("Refresh"),
    new: (p) => p.tap("[data-act=refresh]") },
  { ...totals, name: "totals: search",
    old: (p) => p.type('input[placeholder="Search a product…"]', "Velo"),
    new: (p) => p.type('input[placeholder="Search a product"]', "Velo") },
];

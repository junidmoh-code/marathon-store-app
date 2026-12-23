// P15-health: Inventory Health, its checks, the Decision Queue's door, and Attention (src/next/packages/P15-health.js).
// The only write either app makes on these screens is filing a product into Marketing or Display (Attention).
// Every other action on Health (Fix to 0, Recounted, the Decision Queue) is done in the current app, so the new
// screens are compared on what they READ (quiet jobs): never more than today.
const stock = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); };
const attention = async (p) => { await stock(p); await p.tap("[data-to='stock.attention']"); };
const health = async (p) => { await stock(p); await p.tap("[data-to='stock.health']"); };
// The first product's "+" in today's grid (it comes before the place buttons), and the first row's menu here.
const oldAdd = (p) => p.tap(".atn-grid button[aria-expanded]", 0);
const newAdd = (p) => p.tap(".nx-prow .nx-live [aria-haspopup=menu]", 0);
const base = { as: "super", size: "iphone" };

export const jobs = [
  { ...base, role: "attention", name: "attention: file the first low product into Marketing",
    old: async (p) => { await oldAdd(p); await p.say("Marketing"); },
    new: async (p) => { await attention(p); await newAdd(p); await p.tap(".nx-mi", 0); } },
  { ...base, role: "attention", name: "attention: file the first low product into Display",
    old: async (p) => { await oldAdd(p); await p.say("Display"); },
    new: async (p) => { await attention(p); await newAdd(p); await p.tap(".nx-mi", 1); } },
  { ...base, role: "attention", name: "attention: overstock, first product into Marketing",
    old: async (p) => { await p.say("Overstock"); await oldAdd(p); await p.say("Marketing"); },
    new: async (p) => { await attention(p); await p.say("Overstock"); await newAdd(p); await p.tap(".nx-mi", 0); } },
  { ...base, role: "attention", name: "attention: dead stock reads the same sales, and Refresh reads them again", quiet: true,
    old: async (p) => { await p.say("Dead Stock"); await p.wait(800); await p.say("Refresh"); },
    new: async (p) => { await attention(p); await p.say("Dead Stock"); await p.wait(800); await p.tap("[data-act=refresh]"); } },
  { ...base, role: "health", name: "health: open the dashboard and Missing Sizes, reading no more than today", quiet: true,
    old: async (p) => { await p.say("Missing Sizes"); },
    new: async (p) => { await health(p); await p.say("Missing Sizes"); } },
  { ...base, as: "warehouse", role: "health", name: "health (warehouse): Recount Needed, reading no more than today", quiet: true,
    old: async (p) => { await p.say("Recount Needed"); },
    new: async (p) => { await health(p); await p.say("Recount Needed"); } },
  { ...base, role: "health", name: "health: the owner's write-offs", quiet: true,
    old: async (p) => { await p.say("Written off after refusal"); },
    new: async (p) => { await health(p); await p.say("Written Off After Refusal"); } },
  { ...base, role: "health", name: "decisions: the door to the Decision Queue reads no more than today", quiet: true,
    old: async (p) => { await p.say("Decision Queue"); },
    new: async (p) => { await health(p); await p.say("Decision Queue"); } },
  // Self-check: the new app files into Display where the old one files into Marketing. Must be caught.
  { ...base, role: "attention", name: "self-check: a different list is caught", expect: "different",
    old: async (p) => { await oldAdd(p); await p.say("Marketing"); },
    new: async (p) => { await attention(p); await newAdd(p); await p.tap(".nx-mi", 1); } },
];

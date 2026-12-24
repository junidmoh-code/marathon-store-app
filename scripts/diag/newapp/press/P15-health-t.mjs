// P15-health, second file (S145T-TEST). In press.mjs p.say takes (selector, words); every check is opened by its row.
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const health = async (p) => { await stock(p); await p.tap("[data-to='stock.health']"); };
// Two rows get a new name (S145-EYES 34): the one that is there is tapped.
const NEW = { "Unarmed Footwear": "Shoes the Engine Never Restocks", "Footwear Policy Drift": "Shoes Off the Shared Rules" };
const check = (title) => async (p) => { await health(p); const now = NEW[title] && await p.evaluate((t) => document.body.textContent.includes(t), NEW[title]) ? NEW[title] : title; await p.say("[data-to='stock.health.detail']", now); };
const decisions = async (p) => { await health(p); await p.tap("[data-to='stock.decisions']"); };
const attention = async (p) => { await stock(p); await p.tap("[data-to='stock.attention']"); };
const decide = (p) => p.say("[data-act=open]", "Decide");
const CARD = "[data-card]";   // a card that opens makes room for its actions

const CHECKS = ["Missing Sizes", "Short but Not Requested", "Retry Queue", "Auto Refill Status", "Waiting for Hub 2", "Written Off After Refusal", "Stranded in Transit", "Waiting for Stock", "Awaiting Transfer", "Waiting for Supplier",
  "Unarmed Footwear", "Footwear Policy Drift", "Concrete Division Policy", "Unorderable Footwear", "Sale Shortfalls", "Negative Inventory"];
export const screens = [
  ...CHECKS.map((title) => ({ name: `health-t-${title.toLowerCase().replace(/\W+/g, "-")}`, as: "super", go: check(title) })),
  { name: "health-t-recount-needed", as: "warehouse", go: check("Recount Needed") },
  { name: "decisions-t", as: "super", go: decisions, steps: [
    { name: "a card opens", do: decide, may: CARD },
    { name: "Set Targets, one more", do: async (p) => { await decide(p); await p.tap("[data-act=targets]"); await p.tap("[aria-label^='More ']"); }, may: CARD },
    { name: "Transfer, another place", do: async (p) => { await decide(p); await p.tap("[data-act=transfer]"); await p.tap("[data-act=dest-central]"); }, may: CARD },
    { name: "Later", do: async (p) => { await decide(p); await p.tap("[data-act=later]"); }, may: CARD },
  ] },
  { name: "attention-t-overstock", as: "super", go: async (p) => { await attention(p); await p.say(".nx-seg__b", "Overstock"); }, steps: [
    { name: "the quantity menu opens", do: (p) => p.tap("[data-pick=qty]") },
    { name: "the category menu opens", do: (p) => p.tap("[data-pick=category]") },
  ] },
  { name: "attention-t-dead", as: "super", go: async (p) => { await attention(p); await p.say(".nx-seg__b", "Dead Stock"); }, steps: [
    { name: "without new ones", do: (p) => p.tap("[data-act=exclude-new]"), may: ".nx-prow" },
    { name: "the period menu opens", do: (p) => p.tap("[data-pick=period]") },
  ] },
];

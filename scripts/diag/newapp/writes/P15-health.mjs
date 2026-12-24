// P15-health: Inventory Health, its checks, the Decision Queue and Attention (src/next/packages/P15-health.js).
// Writes compared with today: Attention lists; Fix to 0 and Recounted (HealthView, copied word for word); every
// Decision Queue action (NoTargetQueue, copied word for word). Opening screens is compared on reads (quiet jobs).

const stock = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); };
const attention = async (p) => { await stock(p); await p.tap("[data-to='stock.attention']"); };
const health = async (p) => { await stock(p); await p.tap("[data-to='stock.health']"); };
// The first product's "+" in today's grid (it comes before the place buttons), and the first row's menu here.
const oldAdd = (p) => p.tap(".atn-grid button[aria-expanded]", 0);
const newAdd = (p) => p.tap(".nx-prow .nx-live [aria-haspopup=menu]", 0);
const base = { as: "super", size: "iphone" };
// Made-up data both apps start from, put in the same way before the job: one negative clothing size at Hub 2
// (Negative Inventory reads live stock), and a reject streak on the first Recount Needed line (the button shows
// only where the scan recorded rejections: HealthView 248, `canClear && row.rejections != null`; canClear is admin
// or warehouse, line 220). The whole recountNeeded node is set at once: a set deep inside `items` would turn that
// array into an object in the fake database (database.js put), and then neither app draws a row at all.
const plantNegative = (p) => p.evaluate(() => { const all = window.__qa.get("products") || {}; const id = Object.keys(all).sort().find((k) => all[k]?.productType === "clothing" && (all[k].sizes || []).includes("M")); window.__qa.set(`stock/hub2/${id}/M`, { qty: -2 }); });
const plantRecount = (p) => p.evaluate(() => {
  const node = JSON.parse(JSON.stringify(window.__qa.get("stock_exceptions/latest/recountNeeded") || { count: 0, items: [] }));
  const items = Array.isArray(node.items) ? node.items : Object.values(node.items || {});
  items[0] = { ...items[0], rejections: 3, source: "hub2", showing: 2 };
  window.__qa.set("stock_exceptions/latest/recountNeeded", { ...node, count: Math.max(node.count || 0, items.length), items });
});
// The Decision Queue (NoTargetQueue.jsx, copied word for word): one made-up clothing product received at Central
// only. Cards are sorted new first, then by units, largest first (NoTargetQueue 252), so it carries more units than
// any other made-up product to be the first card, the one today's "Introduce" tap opens.
const plantNew = (p) => p.evaluate(() => {
  window.__qa.set("products/qa-dq-new", { id: "qa-dq-new", name: "QA Decision Tee", brand: "QA", productType: "clothing", category: "Clothing", subcategory: "T-Shirts", categoryKey: "qa-none", sizes: ["S", "M", "L"] });
  for (const [s, q] of [["S", 120], ["M", 150], ["L", 140]]) window.__qa.set(`stock/central/qa-dq-new/${s}`, { qty: q });
});
const oldQueue = async (p) => { await plantNew(p); await p.say("Decision Queue"); await p.sees("QA Decision Tee"); await p.say("Introduce"); };
const newQueue = async (p) => { await plantNew(p); await health(p); await p.tap("[data-to='stock.decisions']"); await p.sees("QA Decision Tee"); await p.tap("[data-card='central|qa-dq-new'] [data-act=open]"); };
const card = "[data-card='central|qa-dq-new']";

export const jobs = [
  { ...base, role: "health", name: "decisions: a new product, targets only",
    old: async (p) => { await oldQueue(p); await p.say("Targets only"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=targets-only]`); } },
  { ...base, role: "health", name: "decisions: a new product, save targets and distribute",
    old: async (p) => { await oldQueue(p); await p.say("Save targets & distribute"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=distribute]`); } },
  { ...base, role: "health", name: "decisions: a new product, one size up and Hub 2 left out, then distribute",
    old: async (p) => { await oldQueue(p); await p.say("+", { n: 1 }); await p.say("✓ Hub 2"); await p.say("Save targets & distribute"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [aria-label='More M']`); await p.tap(`${card} [data-act=loc-hub2]`); await p.tap(`${card} [data-act=distribute]`); } },
  { ...base, role: "health", name: "decisions: exclude",
    old: async (p) => { await oldQueue(p); await p.say("Exclude"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=exclude]`); } },
  { ...base, role: "health", name: "decisions: remind in 30 days",
    old: async (p) => { await oldQueue(p); await p.say("Later…"); await p.say("Remind in 30 days"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=later]`); await p.tap(`${card} [data-act=later-30]`); } },
  { ...base, role: "health", name: "decisions: ignore until stock moves",
    old: async (p) => { await oldQueue(p); await p.say("Later…"); await p.say("Ignore until stock moves"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=later]`); await p.tap(`${card} [data-act=later-0]`); } },
  { ...base, role: "health", name: "decisions: transfer from Central to the default place",
    old: async (p) => { await oldQueue(p); await p.say("Transfer", { n: 0 }); await p.say("Transfer", { n: 1 }); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=transfer]`); await p.tap(`${card} [data-act=do-transfer]`); } },
  { ...base, role: "health", name: "self-check (decisions): 60 days is caught against 30", expect: "different",
    old: async (p) => { await oldQueue(p); await p.say("Later…"); await p.say("Remind in 30 days"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=later]`); await p.tap(`${card} [data-act=later-60]`); } },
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
  // The two buttons that write on Health, copied word for word from HealthView.jsx (guarded). On a test build they
  // are on (window.__qa); on the preview they stay off until this job and the review have passed.
  { ...base, role: "health", name: "health: an admin fixes a negative clothing size to 0",
    old: async (p) => { await plantNegative(p); await p.say("Negative Inventory"); await p.say("Fix → 0"); },
    new: async (p) => { await plantNegative(p); await health(p); await p.say("Negative Inventory"); await p.tap("[data-act=negfix]"); } },
  { ...base, as: "warehouse", role: "health", name: "health (warehouse): recounted, ask again",
    old: async (p) => { await plantRecount(p); await p.say("Recount Needed"); await p.say("Recounted — ask again"); },
    new: async (p) => { await plantRecount(p); await health(p); await p.say("Recount Needed"); await p.tap("[data-act=recount]"); } },
  // Planted errors, one per key group; each must be caught. The new side presses the key, doing one thing differently.
  // list-display: the new app files into Display where the old one files into Marketing.
  { ...base, role: "attention", name: "self-check: a different list is caught", expect: "different",
    old: async (p) => { await oldAdd(p); await p.say("Marketing"); },
    new: async (p) => { await attention(p); await newAdd(p); await p.tap(".nx-mi", 1); } },
  // list-marketing: the same list, but the second product where the old one files the first.
  { ...base, role: "attention", name: "self-check (list-marketing): another product into Marketing is caught", expect: "different",
    old: async (p) => { await oldAdd(p); await p.say("Marketing"); },
    new: async (p) => { await attention(p); await p.tap(".nx-prow .nx-live [aria-haspopup=menu]", 1); await p.tap(".nx-mi", 0); } },
  // dq-ignore: "Ignore until stock moves" (until_change, with the stock fingerprint) where the old one snoozes 30 days.
  // (dq-later has its own above: 60 days against 30.)
  { ...base, role: "health", name: "self-check (dq-ignore): ignore until stock moves is caught against remind in 30 days", expect: "different",
    old: async (p) => { await oldQueue(p); await p.say("Later…"); await p.say("Remind in 30 days"); },
    new: async (p) => { await newQueue(p); await p.tap(`${card} [data-act=later]`); await p.tap(`${card} [data-act=later-0]`); } },
];

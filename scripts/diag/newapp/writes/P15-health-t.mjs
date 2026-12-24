// P15-health, second file (S145T-TEST): what writes/P15-health.mjs leaves out. Every check of Inventory Health opened
// once (reads compared), the Decision Queue's Decide cards, and Attention's filters and "take it out again".
// Uses only what seed.js holds. Poolside Slide Black is an overstock product already on the Display list. The caps and
// other one-size products have stock at Hub 2 and the shops and no target, so they are the "Decide" cards. BUT the
// Queue (NoTargetQueue.jsx, `loading`) waits for /stock_targets to hold something, and seed.js has none: until the seed
// gets one row there, the "decisions:" jobs below must stop in both apps. Nothing is planted here to get round it.
const base = { as: "super", size: "iphone" };
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const health = async (p) => { await stock(p); await p.tap("[data-to='stock.health']"); };
const attention = async (p) => { await stock(p); await p.tap("[data-to='stock.attention']"); };
const queue = async (p) => { await health(p); await p.tap("[data-to='stock.decisions']"); };

// ── Health: one job per check. [what, the card today, the row here, words only that check shows here, who] ──
// Two rows get a new name in the new app (S145-EYES 34, S145D): the name that is on the screen is tapped; with neither there the job stops.
const named = async (p, names) => { const all = [names].flat(), on = all.length === 1 ? all[0] : await p.evaluate((l) => l.find((t) => document.body.textContent.includes(t)), all); if (!on) throw new Error(`none of these rows is there: ${all.join(", ")}`); await p.say(on); };
/** One of these explanations must come on the screen within 3 seconds. */
const seesOne = async (p, words) => { const all = [words].flat(); for (let i = 0; i < 12; i++) { if (await p.evaluate((l) => { const t = document.body.innerText.replace(/\s+/g, " ").toLowerCase(); return l.some((w) => t.includes(w.toLowerCase())); }, all)) return; await p.wait(250); } throw new Error(`none of these is on the screen: ${all.join(" | ")}`); };
const CHECKS = [
  ["Auto Refills, from Waiting for Hub 2", "Waiting for Hub 2", "Waiting for Hub 2", "Monitoring only"],
  ["Auto Refills, from Rejected / Failed", "Rejected / Failed", "Rejected / Failed", "Rejected by warehouse (48h)"],
  ["Engine Activity, from Auto Refill Status", "Auto Refill Status", "Auto Refill Status", "Recent scans"],
  ["Engine Activity, from Stuck Refills", "Stuck Refills", "Stuck Refills", "Recent scans"],
  ["Waiting for Stock", "Waiting for Stock", "Waiting for Stock", "Reopens by itself"],
  ["Retry Queue", "Retry Queue", "Retry Queue", "The engine retries every 24 hours"],
  ["Awaiting Previous Transfer", "Awaiting Transfer", "Awaiting Transfer", "These legs are created by the scan"],
  ["Waiting for Supplier", "Waiting for Supplier", "Waiting for Supplier", "Nothing upstream can fill these"],
  ["Short but Not Requested", "Short but not requested", "Short but Not Requested", "Shop sizes below their keep"],
  ["Unarmed Footwear", "Unarmed Footwear", ["Shoes the Engine Never Restocks", "Unarmed Footwear"], ["Shoe sizes with units at a hub but no keep number", "Sizes holding units at a hub where no policy"]],
  ["Footwear Policy Drift", "Footwear Policy Drift", ["Shoes Off the Shared Rules", "Footwear Policy Drift"], ["Every kind of shoe at Hub 1 and Hub 2 follows the same footwear rules", "Every footwear category at Hub 1 and Hub 2"]],
  ["Concrete Division Policy", "Concrete Division Policy", "Concrete Division Policy", "Every product seated at Pine"],
  ["Unorderable Footwear", "Unorderable Footwear", "Unorderable Footwear", "Shoes with units in the network"],
  ["Sale Shortfalls", "Sale Shortfalls", "Sale Shortfalls", "rang more units than the place held"],
  ["Stranded in Transit", "Stranded In Transit", "Stranded in Transit", "released last run"],
  ["Negative Inventory, warehouse (no Fix)", "Negative Inventory", "Negative Inventory", "An admin can zero these", "warehouse"],
];
const checks = CHECKS.map(([what, was, is, words, as = "super"]) => ({ ...base, as, role: "health", name: `health check: ${what}`, quiet: true,
  old: async (p) => { await p.say(was); await p.sees("← Dashboard"); },
  new: async (p) => { await health(p); await p.wait(600); await named(p, is); await seesOne(p, words); } }));
// Cards that are another screen of the new app.
// Waiting for Central: the new row opens today's Health in today's app (38f3d9f1), and the Hub 2 queue is one tap further there.
const central = { ...base, role: "health", name: "health door: Waiting for Central", quiet: true,
  old: async (p) => { await p.say("Waiting for Central"); await p.sees("← Dashboard"); },
  new: async (p) => { await health(p); await p.tap("[data-act=old-central]"); await p.say("Waiting for Central"); await p.sees("← Dashboard"); } };
const REMEMBERED = { expected: { why: "in the new app In Transit is one and the same Stock screen however it is reached, and the device remembers the Stock screen it was left on; a note on that device only (S145-REDESIGN, 24 Dec 2026)",
  differences: /^DEVICE +tabState:stock: old \(not there\) +new "intransit"$/ } };
const doors = [["In Transit", "In Transit", "stock.transit", REMEMBERED], ["Excess Inventory", "Excess Inventory", "stock.excess.central"]].map(([was, is, to, agreed]) => ({
  ...base, role: "health", name: `health door: ${was}`, quiet: true, ...agreed,
  old: async (p) => { await p.say(was); await p.sees("← Dashboard"); },
  new: async (p) => { await health(p); await p.say(is, { in: `[data-to='${to}']` }); } }));

// ── The Decision Queue: the first "Decide" card (stock at a place, no target), the same first card in both apps ──
const oldDecide = async (p) => { await p.say("Decision Queue"); await p.say("Decide"); };
const newDecide = async (p) => { await queue(p); await p.say("Decide"); };
const decisions = [
  { ...base, role: "health", name: "decisions: Set Targets on a product without a standard run, one more",
    old: async (p) => { await oldDecide(p); await p.say("Set targets"); await p.say("+"); await p.say("Targets only"); },
    new: async (p) => { await newDecide(p); await p.tap("[data-act=targets]"); await p.tap("[aria-label^='More ']"); await p.tap("[data-act=targets-only]"); } },
  { ...base, role: "health", name: "decisions: exclude a product at one place",
    old: async (p) => { await oldDecide(p); await p.say("Exclude"); },
    new: async (p) => { await newDecide(p); await p.tap("[data-act=exclude]"); } },
  { ...base, role: "health", name: "decisions: transfer one fewer, to Central",
    old: async (p) => { await oldDecide(p); await p.say("Transfer"); await p.say("−"); await p.say("→ Central"); await p.say("Transfer", { n: 1 }); },
    new: async (p) => { await newDecide(p); await p.tap("[data-act=transfer]"); await p.tap("[aria-label^='Less ']"); await p.tap("[data-act=dest-central]"); await p.tap("[data-act=do-transfer]"); } },
  { ...base, as: "warehouse", role: "health", name: "decisions (warehouse): remind in 60 days",
    old: async (p) => { await oldDecide(p); await p.say("Later…"); await p.say("Remind in 60 days"); },
    new: async (p) => { await newDecide(p); await p.tap("[data-act=later]"); await p.tap("[data-act=later-60]"); } },
  { ...base, role: "health", name: "decisions: remind in 90 days",
    old: async (p) => { await oldDecide(p); await p.say("Later…"); await p.say("Remind in 90 days"); },
    new: async (p) => { await newDecide(p); await p.tap("[data-act=later]"); await p.tap("[data-act=later-90]"); } },
];

// ── Attention ──
// Today's "add to a list" menu closes on any scroll or resize (useAddToListEngine), and a search that just made the list short can still move the page. Both apps: leave
// the search box, go to the top and let it come to rest, as a person does who looks before tapping.
const rest = async (p) => { await p.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); for (const e of document.querySelectorAll(".nx-scroll")) e.scrollTop = 0; }); await p.wait(800); };
const A = {
  pick: async (p, label, choice) => { await p.say(label, { in: ".atn-bar" }); await p.say(choice, { in: ".atn-bar" }); },
  add: async (p) => { await rest(p); await p.tap('.atn-grid button[title^="Add to Marketing"], .atn-grid button[title^="Picked"]', 0); },
};
const B = {
  pick: async (p, id, choice) => { await p.tap(`[data-pick=${id}]`); await p.say(choice, { in: "#nx-menus" }); },
  add: async (p) => { await rest(p); await p.tap(".nx-prow .nx-live [aria-haspopup=menu]", 0); },
  marketing: (p) => p.tap(".nx-mi", 0), display: (p) => p.tap(".nx-mi", 1),
};
const attentions = [
  { ...base, role: "attention", name: "attention: take a product off the Display list",
    old: async (p) => { await p.say("Overstock"); await p.wait(400); await p.type(".atn-search", "Poolside Slide"); await A.add(p); await p.say("Display"); },
    new: async (p) => { await attention(p); await p.say("Overstock"); await p.wait(400); await p.type(".nx-search input", "Poolside Slide"); await B.add(p); await B.display(p); } },
  // The filters change which product is first; filing the first one proves both apps then show the same one.
  { ...base, role: "attention", name: "attention: Under 20, Clothing, by name, then the first into Marketing",
    old: async (p) => { await A.pick(p, "Qty", "Under 20"); await A.pick(p, "Category", "Clothing"); await A.pick(p, "Sort", "Name A–Z"); await A.add(p); await p.say("Marketing"); },
    new: async (p) => { await attention(p); await B.pick(p, "qty", "Under 20"); await B.pick(p, "category", "Clothing"); await B.pick(p, "sort", "Name A–Z"); await B.add(p); await B.marketing(p); } },
  { ...base, role: "attention", name: "attention: dead footwear over 7 days without new ones, the first into Display",
    old: async (p) => { await p.say("Dead Stock"); await p.wait(800); await A.pick(p, "Period", "7 days"); await p.wait(800); await A.pick(p, "Category", "Footwear"); await p.say("Exclude new"); await A.add(p); await p.say("Display"); },
    new: async (p) => { await attention(p); await p.say("Dead Stock"); await p.wait(800); await B.pick(p, "period", "7 days"); await p.wait(800); await B.pick(p, "category", "Footwear"); await p.tap("[data-act=exclude-new]"); await B.add(p); await B.display(p); } },
  { ...base, role: "attention", name: "attention: where a product is, and its sizes there", quiet: true,
    old: async (p) => { await p.tap("[title^='Sizes at']"); await p.waitForSelector("[role=tooltip]", { timeout: 3000 }); },
    new: async (p) => { await attention(p); await p.tap(".nx-prow [data-act=places]"); await p.waitForSelector("#nx-sheets .nx-group", { timeout: 3000 }); } },
];

export const jobs = [...decisions, ...attentions, ...checks, central, ...doors,
  // Self-check: the old side takes the product off Display, the new side files it into Marketing. It must be caught.
  { ...base, role: "attention", name: "self-check: another list for the same product is caught", expect: "different",
    old: async (p) => { await p.say("Overstock"); await p.wait(400); await p.type(".atn-search", "Poolside Slide"); await A.add(p); await p.say("Display"); },
    new: async (p) => { await attention(p); await p.say("Overstock"); await p.wait(400); await p.type(".nx-search input", "Poolside Slide"); await B.add(p); await B.marketing(p); } },
];

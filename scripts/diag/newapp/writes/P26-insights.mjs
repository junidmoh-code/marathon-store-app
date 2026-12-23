// P26-insights: Insights only READS (A110-A124), so every job is quiet and what is compared is the reads:
// the new screens must read exactly what today's InsightsView reads, and nothing more.
// The one action that writes is "Run Analysis" in the AI Reorder report: it calls analyzeReorderNeeds, which is
// PAID. It is deliberately NOT a job here, not even against the fakes (owner's rule for this package). Its button is
// tested on made-up values with the call mocked (src/next/screens/P26-insights.test.jsx).
// The new you.insights opens straight on the remembered report (here Overview, as the old one); the Reports menu
// at the top right switches report. The owner sees five stores, so Store is a row that opens the list.
const old = { as: "super", size: "iphone", role: "insights", store: { "tabState:insights": "overview" }, quiet: true };
const you = (p) => p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]");
const open = async (p) => { await you(p); await p.tap("[data-to='you.insights']"); };
const report = async (p, label) => { await open(p); await p.tap("[aria-label=Reports]"); await p.say(label, { in: "[role=menu]" }); };
const job = (name, oldDo, newDo, extra = {}) => ({ ...old, name, old: oldDo, new: newDo, ...extra });

export const jobs = [
  job("insights: overview, today", (p) => p.sees("Net Sales"), (p) => open(p)),
  job("insights: sales summary", (p) => p.say("Sales Summary"), (p) => report(p, "Sales Summary")),
  job("insights: product search, typed", async (p) => { await p.say("Product Search"); await p.type('input[placeholder="Search product name…"]', "Velo"); },
    async (p) => { await report(p, "Product Search"); await p.type("[data-report=search] input[type=search]", "Velo"); }),
  job("insights: out of stock", (p) => p.say("Out of Stock"), (p) => report(p, "Out of Stock")),
  job("insights: size popularity", (p) => p.say("Size Popularity"), (p) => report(p, "Size Popularity")),
  job("insights: busiest times", (p) => p.say("Busiest Times"), (p) => report(p, "Busiest Times")),
  job("insights: returns", (p) => p.say("Returns"), (p) => report(p, "Returns")),
  job("insights: clothing refills", (p) => p.say("Clothing Refills"), (p) => report(p, "Clothing Refills")),
  job("insights: stock depleted, hub and search", async (p) => { await p.say("Stock Depleted"); await p.type('input[type=search][placeholder="Search product name…"]', "Velo"); },
    async (p) => { await report(p, "Stock Depleted"); await p.type("[data-report=depleted] input[type=search]", "Velo"); }),
  // Opens the two reorderPlan listeners, in both apps. Run Analysis is NOT pressed (paid).
  job("insights: AI reorder, read only", (p) => p.say("AI Reorder"), (p) => report(p, "AI Reorder")),
  // The remembered report opens by itself, in both apps (one tap, as today).
  job("insights: remembered report opens by itself", (p) => p.sees("Clothing Refills"), async (p) => { await open(p); await p.sees("Clothing Units Requested"); },
    { store: { "tabState:insights": "clothing-refills" } }),

  job("insights: week, then one week back", async (p) => { await p.say("Week"); await p.say("◀"); },
    async (p) => { await open(p); await p.say("Week", { in: ".nx-seg" }); await p.tap("[data-act=period-back]"); }),
  job("insights: month", (p) => p.say("Month"), async (p) => { await open(p); await p.say("Month", { in: ".nx-seg" }); }),
  job("insights: year", (p) => p.say("Year"), async (p) => { await open(p); await p.say("Year", { in: ".nx-seg" }); }),
  job("insights: all time", (p) => p.say("All Time"), async (p) => { await open(p); await p.say("All", { in: ".nx-seg" }); }),
  job("insights: one day back", (p) => p.say("◀"), async (p) => { await open(p); await p.tap("[data-act=period-back]"); }),
  job("insights: store Trophy", (p) => p.say("Trophy"), async (p) => { await open(p); await p.tap("[aria-haspopup=dialog]"); await p.say("Trophy"); }),
  job("insights: order audit", (p) => p.say("Run Order Audit"), async (p) => { await open(p); await p.tap("[data-to='you.insights.audit']"); }),

  // Self-check: the new app opens AI Reorder where the old one stays on the Overview, so the new one reads
  // insights/reorderPlan and the old one does not. This must be caught.
  job("self-check: an extra report opened in the new app", (p) => p.sees("Net Sales"), (p) => report(p, "AI Reorder"), { expect: "different" }),
];

// P26-insights: Insights only READS (A110-A124), so every job is quiet and what is compared is the reads:
// the new screens must read exactly what today's InsightsView reads, and nothing more.
// The one action that writes is "Run Analysis" in the AI Reorder report: it calls analyzeReorderNeeds, which is
// PAID. It is deliberately NOT a job here, not even against the fakes (owner's rule for this package). Its button is
// tested on made-up values with the call mocked (src/next/screens/P26-insights.test.jsx).
const old = { as: "super", size: "iphone", role: "insights", store: { "tabState:insights": "overview" }, quiet: true };
const you = (p) => p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]");
const list = async (p) => { await you(p); await p.tap("[data-to='you.insights']"); };
const report = async (p, key) => { await list(p); await p.tap(`.nx-row[data-report='${key}']`); };
const job = (name, oldDo, newDo, extra = {}) => ({ ...old, name, old: oldDo, new: newDo, ...extra });

export const jobs = [
  job("insights: overview, today", (p) => p.sees("Net Sales"), (p) => report(p, "overview")),
  job("insights: sales summary", (p) => p.say("Sales Summary"), (p) => report(p, "sales")),
  job("insights: product search, typed", async (p) => { await p.say("Product Search"); await p.type('input[placeholder="Search product name…"]', "Velo"); },
    async (p) => { await report(p, "search"); await p.type("[data-report=search] input[type=search]", "Velo"); }),
  job("insights: out of stock", (p) => p.say("Out of Stock"), (p) => report(p, "oos")),
  job("insights: size popularity", (p) => p.say("Size Popularity"), (p) => report(p, "sizes")),
  job("insights: busiest times", (p) => p.say("Busiest Times"), (p) => report(p, "times")),
  job("insights: returns", (p) => p.say("Returns"), (p) => report(p, "returns")),
  job("insights: clothing refills", (p) => p.say("Clothing Refills"), (p) => report(p, "clothing-refills")),
  job("insights: stock depleted, hub and search", async (p) => { await p.say("Stock Depleted"); await p.type('input[type=search][placeholder="Search product name…"]', "Velo"); },
    async (p) => { await report(p, "depleted"); await p.type("[data-report=depleted] input[type=search]", "Velo"); }),
  // Opens the two reorderPlan listeners, in both apps. Run Analysis is NOT pressed (paid).
  job("insights: AI reorder, read only", (p) => p.say("AI Reorder"), (p) => report(p, "reorder")),

  job("insights: week, then one week back", async (p) => { await p.say("Week"); await p.say("◀"); },
    async (p) => { await list(p); await p.say("Week", { in: ".nx-seg" }); await p.tap("[data-act=period-back]"); }),
  job("insights: month", (p) => p.say("Month"), async (p) => { await list(p); await p.say("Month", { in: ".nx-seg" }); }),
  job("insights: year", (p) => p.say("Year"), async (p) => { await list(p); await p.say("Year", { in: ".nx-seg" }); }),
  job("insights: all time", (p) => p.say("All Time"), async (p) => { await list(p); await p.say("All Time", { in: ".nx-seg" }); }),
  job("insights: one day back", (p) => p.say("◀"), async (p) => { await list(p); await p.tap("[data-act=period-back]"); }),
  job("insights: store Trophy", (p) => p.say("Trophy"), async (p) => { await list(p); await p.say("Trophy"); }),
  job("insights: order audit", (p) => p.say("Run Order Audit"), async (p) => { await list(p); await p.tap("[data-to='you.insights.audit']"); }),

  // Self-check: the new app opens AI Reorder where the old one stays on the Overview, so the new one reads
  // insights/reorderPlan and the old one does not. This must be caught.
  job("self-check: an extra report opened in the new app", (p) => p.sees("Net Sales"), (p) => report(p, "reorder"), { expect: "different" }),
];

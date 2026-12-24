// P26-insights-t: the reads P26-insights.mjs does not cover. Insights only READS, so every job is quiet and the reads are compared.
// "Run Analysis" is PAID and is not pressed here either (the owner's rule, see P26-insights.mjs). NOT RUN by the writer.
const base = { as: "super", size: "iphone", role: "insights", store: { "tabState:insights": "overview" }, quiet: true };
const open = async (p) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.insights']"); };
const report = async (p, label) => { await open(p); await p.tap("[aria-label=Reports]"); await p.say(label, { in: "[role=menu]" }); };
/** The new app draws up to four choices as segments and more as a row that opens the list. */
const choose = async (p, scope, label) => {
  if (await p.$(`${scope} [aria-haspopup=dialog]`)) { await p.tap(`${scope} [aria-haspopup=dialog]`); await p.say(label, { in: "#nx-sheets" }); } else await p.say(label, { in: `${scope} .nx-seg` });
};
/** A date as the phone's own wheel hands it over: the value, then the input event. */
const setDate = async (p, css, v) => {
  for (let i = 0; i < 20 && !(await p.$(css)); i++) await p.wait(250);
  await p.evaluate((css, v) => { const e = document.querySelector(css); if (!e) throw new Error(`no ${css} on the screen`); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, css, v);
  await p.settle();
};
const job = (name, oldDo, newDo, extra = {}) => ({ ...base, name, old: oldDo, new: newDo, ...extra });
const OOS = "Velo Skyline Mesh Ice Blue", SOLD = "Velo Airstride 90 Midnight Navy";   // OOS: the first row of Out of Stock in both apps (cloud run 51515343743); SOLD: in the made-up log (seed.js)

export const jobs = [
  job("insights: one day back and on again", async (p) => { await p.say("◀"); await p.say("▶"); }, async (p) => { await open(p); await p.tap("[data-act=period-back]"); await p.tap("[data-act=period-next]"); }),
  job("insights: a date picked", (p) => setDate(p, "input[type=date]", "2026-12-15"), async (p) => { await open(p); await setDate(p, "input[aria-label=Day]", "2026-12-15"); }),
  job("insights: out of stock, a product opened", async (p) => { await p.say("Out of Stock"); await p.say(OOS); }, async (p) => { await report(p, "Out of Stock"); await p.tap(`[data-report=oos] .nx-item__tap[aria-label^="${OOS}"]`); }),
  job("insights: size popularity, one category", async (p) => { await p.say("Size Popularity"); await p.say("Footwear"); }, async (p) => { await report(p, "Size Popularity"); await choose(p, "[data-report=sizes]", "Footwear"); }),
  job("insights: stock depleted, one hub", async (p) => { await p.say("Stock Depleted"); await p.say("Hub 2"); }, async (p) => { await report(p, "Stock Depleted"); await choose(p, "[data-report=depleted]", "Hub 2"); }),
  job("insights: sales summary, a product opened", async (p) => { await p.say("Sales Summary"); await p.say(SOLD); }, async (p) => { await report(p, "Sales Summary"); await p.tap(`[data-report-row="${SOLD}"] .nx-item__tap`); }),
  job("insights: computer, a report and a month", async (p) => { await p.say("Busiest Times"); await p.say("Month"); }, async (p) => { await report(p, "Busiest Times"); await p.say("Month", { in: ".nx-seg" }); }, { size: "desktop" }),

  // Self-check: the new app opens AI Reorder (it reads insights/reorderPlan), the old one stays on the Overview.
  job("self-check: another report in the new app is caught", (p) => p.say("◀"), (p) => report(p, "AI Reorder"), { expect: "different" }),
];

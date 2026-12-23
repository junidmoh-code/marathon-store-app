// P26-insights: Insights (opens on the remembered report), each report, and the Order Audit.
// The paid call (analyzeReorderNeeds, behind Run Analysis / Run Again / Retry in AI Reorder) must be unreachable here:
//   - the AI Reorder screen is opened as a NON-owner Insights user ("admin": a preset with the insights permission,
//     not the owner), who is never shown those buttons;
//   - and `go` stops the screen before any check if a [data-act=run] or [data-act=retry] is on it anyway, and
//     takes such a button out of reach (disabled and inert), so no check ever holds or taps it.
const you = (p) => p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]");
const open = async (p) => { await you(p); await p.tap("[data-to='you.insights']"); };
const report = (label) => async (p) => { await open(p); await p.tap("[aria-label=Reports]"); await p.say("[role=menuitem]", label); };
const owner = { as: "super", store: { "tabState:insights": "overview" } };
const PAID = "[data-act=run],[data-act=retry]";
const noPaid = async (p) => {
  const found = await p.evaluate((sel) => { const l = [...document.querySelectorAll(sel)]; l.forEach((e) => { e.disabled = true; e.setAttribute("inert", ""); }); return l.length; }, PAID);
  if (found) throw new Error(`a Run / Retry button is on the AI Reorder screen for a non-owner (${found}): stopped, the paid call must be unreachable`);
};

export const screens = [
  { name: "insights", ...owner, go: open, steps: [
    { name: "week", do: (p) => p.say(".nx-seg button", "Week") },
    { name: "one week back", do: (p) => p.tap("[data-act=period-back]") },
    { name: "one week on", do: (p) => p.tap("[data-act=period-next]") },
    { name: "all", do: (p) => p.say(".nx-seg button", "All") },
    { name: "day", do: (p) => p.say(".nx-seg button", "Day") },
    { name: "a point of the chart is tapped", do: (p) => p.tap("svg[role=img]") },
    { name: "reports menu opens", do: (p) => p.tap("[aria-label=Reports]") },
  ] },
  { name: "insights-sales", ...owner, go: report("Sales Summary"), steps: [
    { name: "a product opens its sizes", do: (p) => p.tap("[data-report-row] .nx-item__tap"), may: ".nx-item" },
  ] },
  { name: "insights-search", ...owner, go: report("Product Search"), steps: [
    { name: "typing a name", do: (p) => p.type("[data-report=search] input[type=search]", "Ve"), may: ".nx-item, .nx-state" },
  ] },
  { name: "insights-oos", ...owner, go: report("Out of Stock"), steps: [
    { name: "a product opens its sizes", do: (p) => p.tap("[data-report=oos] .nx-item__tap"), may: ".nx-item" },
  ] },
  { name: "insights-sizes", ...owner, go: report("Size Popularity") },
  { name: "insights-times", ...owner, go: report("Busiest Times") },
  { name: "insights-returns", ...owner, go: report("Returns") },
  { name: "insights-clothing", ...owner, go: report("Clothing Refills") },
  { name: "insights-depleted", ...owner, go: report("Stock Depleted"), steps: [
    { name: "typing a name", do: (p) => p.type("[data-report=depleted] input[type=search]", "Ve"), may: ".nx-item, .nx-state" },
  ] },
  // NOT the owner: no Run / Retry button exists for this user (see the top of this file).
  { name: "insights-reorder", as: "admin", store: { "tabState:insights": "reorder" }, go: async (p) => { await open(p); await p.wait(400); await noPaid(p); } },
  { name: "insights-audit", ...owner, go: async (p) => { await open(p); await p.tap("[data-to='you.insights.audit']"); } },
];

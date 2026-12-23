// P26-insights: the list of reports, each report, and the Order Audit.
// Never presses Run Analysis / Run Again / Retry in the AI Reorder report: that calls analyzeReorderNeeds (paid).
const you = (p) => p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]");
const list = async (p) => { await you(p); await p.tap("[data-to='you.insights']"); };
const report = (key) => async (p) => { await list(p); await p.tap(`.nx-row[data-report='${key}']`); };
const owner = { as: "super", store: { "tabState:insights": "overview" } };

export const screens = [
  { name: "insights", ...owner, go: list, steps: [
    { name: "week", do: (p) => p.say("Week", { in: ".nx-seg" }) },
    { name: "one week back", do: (p) => p.tap("[data-act=period-back]") },
    { name: "one week on", do: (p) => p.tap("[data-act=period-next]") },
    { name: "all time", do: (p) => p.say("All Time", { in: ".nx-seg" }) },
    { name: "day", do: (p) => p.say("Day", { in: ".nx-seg" }) },
  ] },
  { name: "insights-overview", ...owner, go: report("overview"), steps: [
    { name: "a point of the chart is tapped", do: (p) => p.tap("svg[role=img]") },
    { name: "reports menu opens", do: (p) => p.tap("[aria-label=Reports]") },
  ] },
  { name: "insights-sales", ...owner, go: report("sales"), steps: [
    { name: "a product opens its sizes", do: (p) => p.tap("[data-report-row] .nx-item__tap"), may: ".nx-item" },
  ] },
  { name: "insights-search", ...owner, go: report("search"), steps: [
    { name: "typing a name", do: (p) => p.type("[data-report=search] input[type=search]", "Ve"), may: ".nx-item, .nx-state" },
  ] },
  { name: "insights-oos", ...owner, go: report("oos"), steps: [
    { name: "a product opens its sizes", do: (p) => p.tap("[data-report=oos] .nx-item__tap"), may: ".nx-item" },
  ] },
  { name: "insights-sizes", ...owner, go: report("sizes") },
  { name: "insights-times", ...owner, go: report("times") },
  { name: "insights-returns", ...owner, go: report("returns") },
  { name: "insights-clothing", ...owner, go: report("clothing-refills") },
  { name: "insights-depleted", ...owner, go: report("depleted"), steps: [
    { name: "typing a name", do: (p) => p.type("[data-report=depleted] input[type=search]", "Ve"), may: ".nx-item, .nx-state" },
  ] },
  { name: "insights-reorder", ...owner, go: report("reorder") },
  { name: "insights-audit", ...owner, go: async (p) => { await list(p); await p.tap("[data-to='you.insights.audit']"); } },
];

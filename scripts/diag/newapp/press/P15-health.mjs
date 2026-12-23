// P15-health: Inventory Health, one check, Decisions, Attention.
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const health = async (p) => { await stock(p); await p.tap("[data-to='stock.health']"); };
const check = (title) => async (p) => { await health(p); await p.say(title); };
const attention = async (p) => { await stock(p); await p.tap("[data-to='stock.attention']"); };

export const screens = [
  { name: "health", as: "super", go: health },
  { name: "health-warehouse", as: "warehouse", go: health },
  { name: "health-missing-sizes", as: "super", go: check("Missing Sizes") },
  { name: "health-short", as: "super", go: check("Short but Not Requested") },
  { name: "health-recount", as: "warehouse", go: check("Recount Needed") },
  { name: "health-retry", as: "super", go: check("Retry Queue") },
  { name: "health-activity", as: "super", go: check("Engine Activity") },
  { name: "health-writeoffs", as: "super", go: check("Written Off After Refusal") },
  { name: "health-stranded", as: "super", go: check("Stranded in Transit") },
  { name: "decisions", as: "super", go: check("Decision Queue") },
  { name: "attention", as: "super", go: attention, steps: [
    { name: "overstock", do: (p) => p.say("Overstock"), may: ".nx-prow" },
    { name: "quantity menu opens", do: (p) => p.tap("[data-pick=qty]") },
    { name: "places and sizes sheet", do: (p) => p.tap(".nx-prow .nx-item__tap") },
    { name: "list menu opens", do: (p) => p.tap(".nx-prow .nx-live [aria-haspopup=menu]") },
    { name: "typing a search", do: (p) => p.type("input[type=search]", "ve"), may: ".nx-prow" },
  ] },
  { name: "attention-dead", as: "super", go: async (p) => { await attention(p); await p.say("Dead Stock"); }, steps: [
    { name: "exclude new", do: (p) => p.tap("[data-act=exclude-new]"), may: ".nx-prow" },
    { name: "period menu opens", do: (p) => p.tap("[data-pick=period]") },
  ] },
];

// Press jobs P12-count lacks: the two switches, pages, photos, History with a count in it, the filters, Change and the move sheet.
const hub = (name) => async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.count']"); await p.say(".nx-seg__b", name); };
const review = { as: "super", role: "stock", store: { "tabState:stock": "recount", countedLoc: "marathon-pe" } };
const session = { as: "super", role: "stock", store: { "tabState:stock": "count" } };
const LIST = "[data-row], [data-size], .nx-group, .nx-under, .nx-state";
const counted = async (p) => { await hub("Hub 1")(p); await p.tap("[data-act=row]"); await p.tap("[data-act=confirm]"); await p.say(".nx-seg__b", "History"); };
const picked = async (p) => { await p.type('input[placeholder^="Search product or barcode"]', "Court"); await p.tap("[data-act=pick]"); };

export const screens = [
  { name: "hub-count-switches", as: "super", go: hub("Hub 3"), steps: [
    { name: "Hub 3 counting goes on", do: (p) => p.tap("[data-testid=count-mode-toggle] [role=switch]") },
    { name: "the Pine shop is paused", do: (p) => p.tap("[data-testid=engine-pause-toggle] [role=switch]") },
  ] },
  { name: "hub-count-pages", as: "super", store: { "qa.long": "1" }, go: hub("Hub 1"), may: LIST, steps: [
    { name: "the next page", do: (p) => p.say("button", "Next"), may: LIST },
  ] },
  { name: "hub-count-photo", as: "super", go: async (p) => { await hub("Hub 1")(p); await p.tap("[aria-label^='Photo of']"); } },
  { name: "hub-count-history", as: "super", go: counted },
  { name: "counted-photo", ...review, go: (p) => p.tap("[aria-label^='Photo of']") },
  { name: "counted-filters", ...review, steps: [
    { name: "the location menu opens", do: (p) => p.tap("[aria-label=Location]") },
    { name: "the category menu opens", do: (p) => p.tap("[aria-label=Category]") },
  ] },
  { name: "counted-move", ...review, go: (p) => p.tap("[data-act=move]") },
  { name: "stock-take-product", ...session, go: picked, steps: [
    { name: "another product is asked for", do: (p) => p.tap("[data-act=change]"), may: ".nx-group, .nx-search, .nx-state" },
  ] },
];

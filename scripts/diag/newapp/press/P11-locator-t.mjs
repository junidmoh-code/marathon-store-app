// Press jobs P11-locator lacks: Recent, the exact code, clearing the search, Total Stock's Refresh and its next page.
const open = (key) => async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap(`[data-to='${key}']`); };
const recent = { "marathon.stockLocator.recent": JSON.stringify(["p1700000041906", "p1700000043728"]) };   // seed.js: two shoes

export const screens = [
  { name: "locator-recent", as: "super", store: recent, go: open("stock.locator"), may: "[role=listitem]", steps: [
    { name: "an exact code shows its product", do: (p) => p.type("input[type=search]", "00020002"), may: "[role=listitem], [data-testid=locator-recent], [data-testid=locator-product]" },
    { name: "the search is cleared", do: async (p) => { await p.type("input[type=search]", "Velo"); await p.tap("[aria-label='Clear search']"); }, may: "[role=listitem], [data-testid=locator-recent]" },
  ] },
  { name: "totals-refresh", as: "super", go: open("stock.totals"), may: "[role=listitem]", steps: [
    { name: "refresh", do: (p) => p.tap("[data-act=refresh]") },
  ] },
];

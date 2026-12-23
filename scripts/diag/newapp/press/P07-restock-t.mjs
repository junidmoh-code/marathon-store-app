// P07-restock, tester's press jobs: what press/P07-restock.mjs does not reach. The Hub 2 and Hub 3 lists through the
// list chooser, the status line's Details, and the supply sheet's Central choice and quantity.
const go = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await p.waitForSelector("[aria-label='Choose a list'],[aria-label=List]", { visible: true, timeout: 5000 }); };
// A menu on some builds, a bar on others (the lead changed it on 23 Dec).
const list = async (p, name) => {
  if (await p.$("[aria-label='Choose a list']")) { await p.tap("[aria-label='Choose a list']"); await p.say(".nx-menu button", `${name} Refill`); }
  else await p.say("[aria-label=List] button", name);
};
const LINES = ".nx-group:has([data-row])";   // the picking cards: another list has other cards, and the opened detail pushes them down
const steps = [
  { name: "the Hub 2 list", do: (p) => list(p, "Hub 2"), may: LINES },
  { name: "the waiting detail opens", do: (p) => p.tap("[data-act=detail]"), may: LINES },
  { name: "supply sheet, Central chosen", do: async (p) => { await p.tap("[data-act=fulfil]"); await p.tap("[data-act=from-central]"); } },
  { name: "supply sheet, one fewer", from: (p) => p.tap("[data-act=fulfil]"), do: (p) => p.tap("[aria-label='Less quantity']") },
];
export const screens = [
  { name: "restock-t", as: "super", go, steps: [...steps, { name: "the Hub 3 list", do: (p) => list(p, "Hub 3"), may: LINES }] },
  { name: "restock-t-warehouse", as: "warehouse", go, steps },
];

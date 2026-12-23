// P07-restock: Restock. The list chooser, the line split, a size line's Fulfil (opens the supply sheet) and the
// supply sheet's source choice. Steps never press a writing button (Out of Stock, Transfer & Fulfil, Undo):
// those are the same-writes jobs' (scripts/diag/newapp/writes/P07-restock.mjs).
const go = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); };

const steps = [
  { name: "list chooser", do: (p) => p.tap("[aria-label='Choose a list']") },
  { name: "Hub 2 with its line split", do: async (p) => { await p.tap("[aria-label='Choose a list']"); await p.say("Hub 2 Refill", { in: ".nx-menu" }); } },
  { name: "supply sheet", do: (p) => p.tap("[data-act=fulfil]") },
  { name: "supply sheet, Hub 3 chosen", do: async (p) => { await p.tap("[data-act=fulfil]"); await p.tap("[data-act=from-hub3]"); } },
];

export const screens = [
  { name: "restock", as: "super", go, steps },
  { name: "restock-warehouse", as: "warehouse", go, steps },
];

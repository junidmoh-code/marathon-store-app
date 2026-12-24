// P07-restock: Restock. The list chooser, the line split, a size line's Fulfil (opens the supply sheet) and the
// supply sheet's source choice. Steps never press a writing button (Out of Stock, Transfer & Fulfil, Undo):
// those are the same-writes jobs' (scripts/diag/newapp/writes/P07-restock.mjs).
const go = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); };

const steps = [
  // The list bar: its buttons in today's tab order (Hub 1, Hub 2, ...), as a Segmented or as chips.
  { name: "Hub 1 list", do: (p) => p.tap("[aria-label=List] button", 0) },
  { name: "Hub 2 with its line split", do: (p) => p.tap("[aria-label=List] button", 1) },
  { name: "supply sheet", do: (p) => p.tap("[data-act=fulfil]") },
  // A request row offers Central only as its source.
  { name: "supply sheet, Central chosen", do: async (p) => { await p.tap("[data-act=fulfil]"); await p.tap("[data-act=from-central]"); } },
];

export const screens = [
  { name: "restock", as: "super", go, steps },
  { name: "restock-warehouse", as: "warehouse", go, steps },
];

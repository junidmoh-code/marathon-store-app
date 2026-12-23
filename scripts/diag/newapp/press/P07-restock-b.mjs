// P07-restock, second builder: Refill History. Choosing a day, a status or a
// location changes the list under them; nothing above the list may move.
const go = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock.history']"); await p.wait(1200); };
const LIST = "[data-testid=history-row],.nx-state,[role=status]";

export const screens = [
  { name: "restock-history", as: "super", go, may: LIST,
    steps: [
      { name: "the day before", do: async (p) => { await p.tap("[data-act=day-back]"); await p.wait(1200); }, may: LIST },
      { name: "another status", do: async (p) => { await p.tap("[data-act=status-fulfilled]"); }, may: LIST },
      { name: "another location", do: async (p) => { await p.tap(".nx-seg__b", 1); }, may: LIST },
    ] },
  { name: "restock-history-warehouse", as: "warehouse", go, may: LIST },
];

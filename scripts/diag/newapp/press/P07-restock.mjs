// P07-restock: Restock. One screen of rows; a row leaves for today's app, so no step taps one.
const go = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); };

export const screens = [
  { name: "restock", as: "super", go },
  { name: "restock-warehouse", as: "warehouse", go },
];

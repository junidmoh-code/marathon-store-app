// Press jobs P13-cleanup lacks and the made-up data allows: Possible Duplicates with nothing in it, reached through the
// search of the Stock area's first screen (that screen has no row for it). The rest needs groups in the seed: see map/P13.tsv.
export const screens = [
  { name: "duplicates review empty", as: "super",
    go: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.type("input[type=search]", "Possible Dup"); await p.tap("[data-to='stock.duplicates.review']"); } },
];

// P13-cleanup, what can be proved on the made-up data as it is: Possible Duplicates with an empty list, reached the one way
// the new app offers today (the search on the Stock area's first screen: that screen has no row for it).
// Merging another product, the typed label code, "Not this one", "Show more" and the photo need groups in the seed: see map/P13.tsv.
const base = { as: "super", size: "iphone" };
const openNew = async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.type('input[placeholder="Search stock and jobs"]', "Possible Dup"); await p.tap("[data-to='stock.duplicates.review']"); await p.sees("No possible duplicates right now"); };
const openOld = async (p) => { await p.say("Review duplicates →"); await p.sees("No possible duplicates right now"); };

export const jobs = [
  { ...base, name: "possible duplicates: open the empty list", quiet: true, old: openOld, new: openNew },
  // Planted: the new app goes on to the Stock Locator and opens a product, which this device remembers.
  { ...base, name: "self-check: a product is opened that the old app did not open", expect: "different", old: openOld,
    new: async (p) => { await openNew(p); await p.tap(".nx-back"); await p.tap("[aria-label='Clear search']"); await p.tap("[data-to='stock.locator']"); await p.type('input[placeholder="Name, brand or code"]', "Velo Airstride"); await p.say("Velo Airstride 90 Sail Orange"); await p.sees("in stock"); } },
];

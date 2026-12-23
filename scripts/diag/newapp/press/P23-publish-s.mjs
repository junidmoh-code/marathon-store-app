// WRITTEN, NOT RUN. P23: a product with a name suggested from its photo (qa.more publish-more, signal-studio/more.js). Nothing is saved.
export const screens = [
  { name: "p23-s suggested name", as: "super", store: { "qa.more": "publish-more" },
    go: async (p) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap("[data-to='products.publish']"); await p.type(".nx-search input", "Dune Low Triple Black"); await p.tap('[aria-label="Open Dune Low Triple Black"]'); await p.wait(800); },
    steps: [{ name: "the first photo is chosen: its buttons appear", do: (p) => p.tap('[aria-label^="Photo 1"]') }] },
];

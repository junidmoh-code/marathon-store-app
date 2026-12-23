// P21-pricing (S145T-TEST): what the lead's own press file does not open: the photo and the red warning in the price
// sheet, and the price history with its Restore sheet. The history is empty in the made-up data, so one change is
// applied first; `qa.p21.writes` switches that button on, only where the made-up database is.
const owner = { as: "super", store: { "qa.p21.writes": "1" } };
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const tee = async (p) => { await open(p, "products.prices"); await p.tap("[data-act=edit]", 2); };   // the T-shirt without a retail price: its limit is R500
const changed = async (p) => {
  await open(p, "products.pricing"); await p.tap("[data-act=tick]:not([disabled])"); await p.type("[data-testid=percent]", "-10");
  await p.tap("[data-act=preview]"); await p.tap("[data-act=confirm]"); await p.wait(1500);
};

export const screens = [
  { name: "p21-t-price-photo", ...owner, go: async (p) => { await tee(p); await p.tap("[data-act=photo]"); } },
  { name: "p21-t-price-warning", ...owner, go: tee, steps: [
    { name: "a price above the limit: the warning appears", do: (p) => p.type("[data-testid=retail]", "650") },
  ] },
  { name: "p21-t-history", ...owner, go: changed, steps: [
    { name: "the Restore sheet opens", do: (p) => p.tap("[data-act=restore]") },
  ] },
];

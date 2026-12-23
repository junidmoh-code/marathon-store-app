// P17-policy: Engine Policy, one category, Seating and Arming, stock.product.
// confirm: the way in is the lead's stock.settings row [data-to='stock.settings.engine'] (role engine_policy may
// already open it). Product: Velo Airstride 90 Sail Orange (seed.js), searched on the Seating segment.
const SHOE = { id: "p1700000041906", q: "Airstride" };
const policy = { as: "super", role: "engine_policy" };
const seen = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length), sel);
const engine = async (p) => {
  if (await seen(p, "[data-to='stock.settings.engine']")) return p.tap("[data-to='stock.settings.engine']");
  if (await seen(p, "[data-to='stock.settings.seating']")) return;
  await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
  await p.tap("[data-to='stock.settings']");
  await p.tap("[data-to='stock.settings.engine']");
};
const seating = async (p) => { await engine(p); await p.tap("[data-to='stock.settings.seating']"); };
const chosen = async (p) => { await seating(p); await p.type('input[aria-label="Search a product"]', SHOE.q); await p.tap(`[data-pick="${SHOE.id}"]`); };
const category = async (p) => { await engine(p); await p.tap('[aria-label="Open T-Shirts"]'); };

export const screens = [
  { ...policy, name: "engine-policy", go: engine, may: "[data-category-row]" },
  { ...policy, name: "engine-category", go: category, steps: [
    { name: "a number is typed", do: (p) => p.type('input[aria-label="Marathon PE Ask at"]', "1"), may: ".nx-group" },
    { name: "a store is armed", do: (p) => p.tap("[data-act=arm-store]"), may: ".nx-group" },
  ] },
  { ...policy, name: "seating", go: seating, steps: [
    { name: "a product is chosen", do: async (p) => { await p.type('input[aria-label="Search a product"]', SHOE.q); await p.tap(`[data-pick="${SHOE.id}"]`); }, may: ".nx-item,.nx-group" },
  ] },
  { ...policy, name: "seating-location", go: async (p) => { await chosen(p); await p.tap('[data-seat="marathon-pe"]'); }, steps: [
    { name: "move opens", do: (p) => p.tap("[data-act=move-open]"), may: ".nx-group" },
  ] },
  { ...policy, name: "arming", go: async (p) => { await seating(p); await p.tap("[aria-label=Tab] .nx-seg__b", 1); }, may: "[data-arm]", steps: [
    { name: "another list", do: (p) => p.tap("[aria-label=List] .nx-seg__b", 1), may: "[data-arm],.nx-state" },
  ] },
  { ...policy, name: "stock-product", go: async (p) => { await chosen(p); await p.tap("[data-to='stock.product']"); }, steps: [
    { name: "actions sheet opens", do: (p) => p.tap("[data-act=product-actions]") },
  ] },
];

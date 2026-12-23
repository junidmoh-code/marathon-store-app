// P23-publish: the online shop list and one online product.
const pub = { as: "super", role: "shopify_publish" };
const open = (p) => p.tap(".nx-item__tap");
// press.mjs: p.say(selector, words) taps the first control in sight under `selector` whose words include `words`.
const products = (p, words) => p.say('[aria-label="Which products"] .nx-seg__b', words);
const shop = (p, words) => p.say('[aria-label="Which online shop"] .nx-seg__b', words);

export const screens = [
  { name: "publish-list", ...pub, steps: [
    { name: "live products", do: (p) => products(p, "Live"), may: ".nx-item" },
    { name: "awaiting again, then a department", do: async (p) => { await products(p, "Awaiting Review"); await p.tap("[data-act=dept]", 1); }, may: ".nx-item" },
    { name: "select all shown: the batch bar appears", do: (p) => p.tap("[data-act=select-all]") },
    { name: "the going-live list opens", do: (p) => p.tap("[data-act=batch]") },
  ] },
  { name: "publish-concrete", ...pub, go: (p) => shop(p, "Concrete") },
  { name: "publish-search", ...pub, steps: [
    { name: "typing a search", do: (p) => p.type(".nx-search input", "Velo"), may: ".nx-item" },
  ] },
  { name: "publish-detail", ...pub, go: open, steps: [
    { name: "a photo is selected", do: (p) => p.tap(".nx-shelfb"), may: ".nx-group" },
    { name: "typing a listing name", do: (p) => p.type("[data-testid=listing-name]", " Low") },
    { name: "the going-live question", do: async (p) => { await p.tap("[data-act=condition]"); await p.tap("[data-act=publish]"); } },
  ] },
  { name: "publish-detail-live", ...pub, go: async (p) => { await products(p, "Live"); await open(p); } },
];

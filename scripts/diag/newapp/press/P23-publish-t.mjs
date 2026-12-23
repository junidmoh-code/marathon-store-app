// P23-publish (S145T-TEST): the online shop list and one online product. In this harness it is p.say(selector, words).
const pub = { as: "super", role: "shopify_publish" };
const which = '[aria-label="Which products"] button', shop = '[aria-label="Which online shop"] button';
const open = (p) => p.tap(".nx-item__tap");
const live = (p) => p.say(which, "Live");

export const screens = [
  { name: "publish-t-list", ...pub, steps: [
    { name: "live products", do: live, may: ".nx-item" },
    { name: "a department", do: (p) => p.say("[data-act=dept]", "Clothing"), may: ".nx-item, .nx-group" },
    { name: "one product ticked: the bar appears", do: (p) => p.tap("[data-act=select]:not([disabled])") },
    { name: "the going-live list opens", do: async (p) => { await p.tap("[data-act=select]:not([disabled])"); await p.tap("[data-act=batch]"); } },
  ] },
  { name: "publish-t-live-list", ...pub, go: live },
  { name: "publish-t-concrete", ...pub, go: (p) => p.say(shop, "Concrete") },
  { name: "publish-t-detail", ...pub, go: open, steps: [
    { name: "a photo is selected", do: (p) => p.tap(".nx-shelfb"), may: ".nx-group" },
    { name: "the going-live question", do: async (p) => { await p.tap("[data-act=condition]"); await p.tap("[data-act=publish]"); } },
  ] },
  { name: "publish-t-detail-live", ...pub, go: async (p) => { await live(p); await open(p); } },
];

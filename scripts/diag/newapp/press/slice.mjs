// The first screens of the new app: ordering, the hub, the first screen of each area, signing in.
const hub = { as: "warehouse", role: "warehouse", store: { warehouseHub: "hub1" } };
const LIST = ".nx-prow,[role=list]";
const UNDER = "the brand and price fields open under the segments on purpose: only the list below them moves, with its Display pairs today line";
const KEYS = "the keyboard is one file shared word for word with the till app, and ten keys do not fit a phone at 44 px each";
const product = (p) => p.tap(".nx-prow .nx-item__tap", 1);
const cart = async (p) => { await product(p); await p.tap(".nx-sz:not([data-out])", 1); await p.tap("[data-testid=add-to-cart]"); };
const settings = async (p) => { await p.tap("[aria-haspopup=menu]"); await p.say(".nx-mi", "Shop Settings"); };
const area = (name, key) => ({ name, as: "super", go: (p) => p.tap(`.nx-tab[data-tab=${key}],.nx-side__i[data-tab=${key}]`) });

export const screens = [
  // On purpose: the brand and price fields open UNDER the segments, so the list below them, with its "Display pairs today" line, makes room.
  { name: "shop-order", as: "assistant", may: LIST, found: "[role=list]", allow: ["div.nx-stickybar", '"Display pairs today'].flatMap((el) => [{ check: "select", el, when: "filter-button", why: UNDER }, { check: "shift", el, when: "brand and price search opens", why: UNDER }]), steps: [
    { name: "size sheet opens", do: product },
    { name: "menu opens", do: (p) => p.tap("[aria-haspopup=menu]") },
    { name: "cart bar appears", do: cart, lands: "[data-testid=cart-bar]" },
    { name: "brand and price search opens", do: (p) => p.tap("[data-testid=filter-button]"), may: LIST },
  ] },
  { name: "size-sheet", as: "assistant", go: product, allow: [{ check: "cut", el: "nx-alt", why: "one-line names under Available now instead are the design lead's choice" }, { check: "shift", el: "div.nx-sheet__", why: "the note stands on the sheet's foot: the foot grows up over the sizes, and the sizes and buttons themselves stay" }], steps: [
    { name: "a size that is out is tapped", do: (p) => p.tap(".nx-sz[data-out]") },
    { name: "one more pair", do: (p) => p.tap(".nx-stepb", 1) },
  ] },
  { name: "checkout", as: "assistant", go: async (p) => { await cart(p); await p.tap("[data-testid=cart-bar]"); }, steps: [
    { name: "typing the name", do: (p) => p.type("[data-testid=customer-name]", "Le") },
    { name: "typing a phone number", do: (p) => p.type("[data-testid=customer-phone]", "071") },
  ] },
  { name: "shop-menu", as: "assistant", go: (p) => p.tap("[aria-haspopup=menu]") },
  { name: "shop-settings", as: "assistant", go: settings },
  { name: "shop-pick", as: "assistant", go: async (p) => { await settings(p); await p.tap("[data-to='shop.pick']"); } },
  { name: "order-queue", ...hub, allow: [{ check: "answer", el: "[data-act=out]", why: "the made-up database answers a plain write after 250 ms; the real one shows it on the phone at once" }], steps: [
    { name: "substitute sheet opens", do: (p) => p.tap("[data-act=sub]") },
    { name: "an order is sent", do: (p) => p.tap("[data-act=sent]"), may: "[data-glide]" },
  ] },
  { name: "order-detail", ...hub, go: (p) => p.tap(".nx-order .nx-item__tap", 2) },
  { name: "substitute", ...hub, go: (p) => p.tap("[data-act=sub]") },
  { name: "hub-home", ...hub, go: (p) => p.tap(".nx-back") },
  area("home-orders", "orders"), area("home-stock", "stock"), area("home-products", "products"), area("home-you", "you"),
  { name: "not-built", as: "super", go: async (p) => { await area("", "stock").go(p); await p.tap("[data-to='stock.locator']"); } },
  { name: "sign-in", as: null, allow: [..."1234567890"].map((k) => ({ check: "target", el: `button "${k}" in div`, why: KEYS })), steps: [{ name: "the PIN field is tapped", do: (p) => p.tap(".nx-field input", 1), may: ".nx-signin__kb > *" }] },
];

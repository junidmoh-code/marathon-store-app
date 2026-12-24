// P08-transfer: stock.setqty (Set Qty, Adjust, and today's share-out wizard and barcode print sheet as bridges after a
// save) and stock.transfer. Each step starts on the screen as `go` left it; `from` brings it to the state the step needs.
// Made-up data (scripts/diag/signal-studio/seed.js): the sneaker "Velo Airstride 90 Sail Orange" has sizes 3..11
// (Central: size 3 holds 11, size 4 holds 14; Hub 1: size 3 holds 2, size 8 holds 4); its barcode 00020002 carries no
// size. The perfume "Atelier Nine Amber Oud 100ml" (00020042) is one-size; Hub 2 holds 2.
const SHOE = "Velo Airstride 90 Sail Orange", PERFUME = "Atelier Nine Amber Oud 100ml";
const open = (key) => async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap(`[data-to='${key}']`); };
const find = (name) => async (p) => { await p.type("input[type=search]", name.split(" ").slice(1, 3).join(" ")); await p.tap(`[data-act=pick][aria-label="${name}"]`); };
const product = find(SHOE);
const done = async (p) => { await p.evaluate(() => document.activeElement?.blur()); await p.wait(300); };   // the keyboard down, so the bottom bar is back
const where = async (p, label) => { await p.say(".nx-row", "Location"); await p.say(".nx-choice [role=radio]", label); };
const adjustOn = async (p) => { await open("stock.setqty")(p); await p.say(".nx-seg__b", "Adjust"); };

// Transfer, step by step: each state builds on the one before.
const T = {
  src: (p) => p.tap("[data-src=hub1]"),
  search: async (p) => { await T.src(p); await p.type("input[type=search]", "Airstride 90"); },
  sizes: async (p) => { await T.search(p); await p.tap(`[data-found] .nx-item__tap[aria-label="${SHOE}"]`); },
  cart: async (p) => { await T.sizes(p); await p.type("input[data-size='3']", "2"); await p.type("input[data-size='8']", "1"); },
  sheet: async (p) => { await T.cart(p); await done(p); await p.tap("[data-act=destination]"); },
};
// After a save: Set Qty of the perfume into Central (the share-out question), or of the sneaker at Hub 1 (Print Barcodes).
const saved = {
  perfume: async (p) => { await open("stock.setqty")(p); await find(PERFUME)(p); await p.type("input[data-size='_']", "30"); await done(p); await p.tap("[data-act=commit]"); await p.wait(900); },
  // qa-loose-1 (more.js "uncategorised"): no category, so today's share-out wizard opens after a receipt into Central.
  loose: async (p) => { await open("stock.setqty")(p); await find("Made Up Loose Tee Plain")(p); await p.type("input[data-size='S']", "45"); await done(p); await p.tap("[data-act=commit]"); await p.wait(900); },
  shoe: async (p) => { await open("stock.setqty")(p); await product(p); await where(p, "Hub 1"); await p.type("input[data-size='8']", "9"); await done(p); await p.tap("[data-act=commit]"); await p.wait(900); },
};

export const screens = [
  // ── Set Qty ──
  { name: "setqty", as: "super", go: open("stock.setqty"), steps: [
    { name: "a product is searched", do: (p) => p.type("input[type=search]", "Airstride"), may: "[data-testid=product-results],[data-act=pick]" },
    { name: "a product is chosen", from: (p) => p.type("input[type=search]", "Airstride 90"), do: (p) => p.tap(`[data-act=pick][aria-label="${SHOE}"]`) },
    { name: "the location list opens", do: (p) => p.say(".nx-row", "Location") },
  ] },
  { name: "setqty-sizes", as: "super", go: async (p) => { await open("stock.setqty")(p); await product(p); }, steps: [
    { name: "another way of recording", do: (p) => p.tap("[data-intent=correction]") },
    { name: "a count is typed", do: (p) => p.type("input[data-size='3']", "15") },
    { name: "a lower count while receiving", do: (p) => p.type("input[data-size='4']", "1") },
    { name: "another location", do: (p) => where(p, "Hub 1") },
    { name: "the product is changed", do: (p) => p.tap("[data-act=change]") },
  ] },
  { name: "setqty-warehouse", as: "warehouse", go: async (p) => { await open("stock.setqty")(p); await product(p); }, steps: [
    { name: "a count is typed", do: (p) => p.type("input[data-size='8']", "6") },
  ] },
  { name: "setqty-shareout", as: "super", go: saved.perfume },   // today: every seeded product has a category, so the save sends the intake call and no wizard opens
  { name: "setqty-shareout-loose", as: "super", store: { "qa.more": "uncategorised" }, go: saved.loose, steps: [
    { name: "the share-out plan opens", do: (p) => p.say("button", "Start Distribution") },
  ] },
  { name: "setqty-print", as: "super", go: async (p) => { await saved.shoe(p); await p.tap("[data-act=print]"); }, skip: ["answer"] },

  // ── Adjust (admin) ──
  { name: "adjust", as: "super", go: adjustOn, steps: [
    { name: "a location is chosen", do: (p) => where(p, "Hub 1") },
    { name: "a product is chosen", do: product },
    { name: "the size list opens", from: product, do: (p) => p.say(".nx-row", "Size") },
    { name: "a size is chosen", from: async (p) => { await where(p, "Hub 1"); await product(p); }, do: async (p) => { await p.say(".nx-row", "Size"); await p.say(".nx-choice [role=radio]", "8"); } },
    { name: "a signed number is typed", from: product, do: (p) => p.type("input[data-act=delta]", "-2") },
    { name: "back to Set Qty", do: (p) => p.say(".nx-seg__b", "Set Qty") },
  ] },
  { name: "adjust-filled", as: "super", go: async (p) => { await adjustOn(p); await where(p, "Hub 1"); await product(p); await p.say(".nx-row", "Size"); await p.say(".nx-choice [role=radio]", "8"); await p.type("input[data-act=delta]", "-1"); }, steps: [
    { name: "below zero is named", do: (p) => p.type("input[data-act=delta]", "0") },
  ] },

  // ── Transfer ──
  { name: "transfer", as: "super", go: open("stock.transfer"), steps: [
    { name: "a source is chosen", do: T.src },
    { name: "a barcode is typed", from: T.src, do: (p) => p.type("input[data-act=scan]", "0002") },
    { name: "a product is searched", from: T.src, do: (p) => p.type("input[type=search]", "Airstride"), may: "[data-found]" },
    { name: "its sizes open", from: T.search, do: (p) => p.tap(`[data-found] .nx-item__tap[aria-label="${SHOE}"]`), may: "[data-found],[data-testid=found-list] *" },   // meant: the sizes open in place, under their product, and the results below make room (today's ▸ row too)
    { name: "one is put in the cart", from: T.sizes, do: (p) => p.type("input[data-size='3']", "1"), may: "[data-found],[data-cart],[data-testid=cart-head],[data-testid=cart-bar],.nx-search,.nx-group:has(+ .nx-search),[data-testid=found-list] *" },   // meant: the cart is drawn above Category and Search, as today's cart is, so they make room for its first line
    { name: "the destination sheet opens", from: async (p) => { await T.cart(p); await done(p); }, do: (p) => p.tap("[data-act=destination]") },
    { name: "a destination is chosen", from: T.sheet, do: (p) => p.tap("[data-dest=hub2]") },
  ] },
  { name: "transfer-lines", as: "super", go: async (p) => { await open("stock.transfer")(p); await T.cart(p); }, steps: [
    { name: "a line is changed", do: (p) => p.type("input[data-line$='__8']", "2") },
    { name: "a size is taken out", do: (p) => p.tap("[aria-label^='Remove size']", 1) },
  ] },
  { name: "transfer-dest", as: "super", go: async (p) => { await open("stock.transfer")(p); await T.sheet(p); }, skip: ["answer"] },
  { name: "transfer-size", as: "super", go: async (p) => { await open("stock.transfer")(p); await T.src(p); await p.type("input[data-act=scan]", "00020002"); await p.keyboard.press("Enter"); await p.wait(600); } },
  { name: "transfer-warehouse", as: "warehouse", go: async (p) => { await open("stock.transfer")(p); await p.tap("[data-src=hub2]"); await p.type("input[data-act=scan]", "00020042"); await p.keyboard.press("Enter"); await p.wait(600); } },
  { name: "transfer-draft", as: "super", store: { transfer_draft_v1: JSON.stringify({ schema: 1, savedAt: "2026-12-23T07:50:00.000Z", from: "hub1", to: "hub2", refillId: null, transferId: null, basket: { p1700000041906__8: { productId: "p1700000041906", productName: SHOE, size: "8", qty: 1 } }, lineResults: {} }) }, go: open("stock.transfer") },
];

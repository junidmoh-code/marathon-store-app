// P08-transfer: stock.setqty (Set Qty, Adjust) and stock.transfer.
const open = (key) => async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap(`[data-to='${key}']`); };
const product = async (p) => { await p.type("input[type=search]", "Airstride 90"); await p.tap("[data-act=pick]"); };

export const screens = [
  { name: "setqty", as: "super", go: open("stock.setqty"), steps: [
    { name: "a product is searched", do: (p) => p.type("input[type=search]", "Airstride"), may: "[data-act=pick]" },
    { name: "a product is chosen", do: (p) => p.tap("[data-act=pick]") },
    { name: "the location list opens", do: (p) => p.say(".nx-row", "Location") },
  ] },
  { name: "setqty-sizes", as: "super", go: async (p) => { await open("stock.setqty")(p); await product(p); }, steps: [
    { name: "another way of recording", do: (p) => p.tap("[data-intent=correction]") },
    { name: "a count is typed", do: (p) => p.type("input[data-size='3']", "15") },
    { name: "a lower count while receiving", do: async (p) => { await p.tap("[data-intent=received]"); await p.type("input[data-size='4']", "1"); } },
    { name: "the product is changed", do: (p) => p.tap("[data-act=change]") },
  ] },
  { name: "setqty-warehouse", as: "warehouse", go: open("stock.setqty") },
  { name: "adjust", as: "super", go: async (p) => { await open("stock.setqty")(p); await p.say(".nx-seg__b", "Adjust"); }, steps: [
    { name: "a product is chosen", do: product },
    { name: "the size list opens", do: (p) => p.say(".nx-row", "Size") },
    { name: "a signed number is typed", do: (p) => p.type("input[data-act=delta]", "-2") },
    { name: "back to Set Qty", do: (p) => p.say(".nx-seg__b", "Set Qty") },
  ] },
  { name: "transfer", as: "super", go: open("stock.transfer"), steps: [
    { name: "a source is chosen", do: (p) => p.tap("[data-src=hub1]") },
    { name: "a barcode is typed", do: (p) => p.type("input[data-act=scan]", "0002") },
    { name: "a product is searched", do: (p) => p.type("input[type=search]", "Airstride"), may: "[data-found]" },
    { name: "its sizes open", do: (p) => p.tap("[data-found] .nx-item__tap"), may: "[data-found]" },
    { name: "one is put in the cart", do: (p) => p.tap(".nx-stepb", 1), may: "[data-found],[data-cart],[data-testid=cart-head]" },
    { name: "the destination sheet opens", do: (p) => p.tap("[data-act=destination]") },
    { name: "a destination is chosen", do: (p) => p.tap("[data-dest=hub2]") },
  ] },
  { name: "transfer-size", as: "super", go: async (p) => { await open("stock.transfer")(p); await p.tap("[data-src=hub1]"); await p.type("input[data-act=scan]", "00020002"); await p.keyboard.press("Enter"); } },
  { name: "transfer-draft", as: "super", store: { transfer_draft_v1: JSON.stringify({ schema: 1, savedAt: "2026-12-23T07:50:00.000Z", from: "central", to: "", refillId: null, transferId: null, basket: { "p1__8": { productId: "p1", productName: "Test", size: "8", qty: 2 } }, lineResults: {} }) }, go: open("stock.transfer") },
];

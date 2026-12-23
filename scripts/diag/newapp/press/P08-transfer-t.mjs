// P08-transfer, tester's press jobs: Transfer with things in the cart, which press/P08-transfer.mjs does not press:
// the cart's own controls, the Category sheet, and the panel after a failed send (made-up data: Hub 2 holds 2 of 00020042).
const scan = async (p, code) => { await p.type("input[data-act=scan]", code); await p.keyboard.press("Enter"); await p.wait(600); };
const cart = (from, codes) => async (p) => {
  await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.transfer']"); await p.tap(`[data-src=${from}]`);
  for (const c of codes) await scan(p, c);
};
const CART = ".nx-group:has([data-cart])";
export const screens = [
  { name: "transfer-cart", as: "super", go: cart("central", ["00020042", "00020043"]), steps: [
    { name: "one more", do: (p) => p.tap('button[aria-label^="More"].nx-stepb') },
    { name: "a size is removed", do: (p) => p.tap('button[aria-label^="Remove size"]'), may: CART },
    { name: "a product is removed", do: (p) => p.tap("[data-act=remove-product]"), may: CART },
    { name: "the Category sheet opens", do: (p) => p.say("button.nx-row", "Category") },
  ] },
  { name: "transfer-failed", as: "super", go: async (p) => {
    await cart("hub2", ["00020042", "00020042", "00020042"])(p);
    await p.tap("[data-act=destination]"); await p.tap("[data-dest=hub1]"); await p.tap("[data-act=confirm]");
    await p.waitForSelector("[data-act=retry]", { visible: true, timeout: 10000 }); await p.wait(8500);
  } },
];

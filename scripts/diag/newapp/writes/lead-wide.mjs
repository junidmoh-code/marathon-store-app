// Taking an order on a computer (screens/shop-wide.jsx, shop-wide-list.jsx), old app against new: what lead-settings.mjs does not do yet.
import { N, O, SHOE, SHOE2, TEE, both, finish, name, phone, wide } from "./lead-settings.mjs";

const wall = { ...wide, as: "super", store: { "mc.orderView": "wall" } };
const ALT_OLD = '.ad-svbody button:has([style*="aspect-ratio: 3 / 4"])';
const send = async (p) => { await p.say("Send to Marathon PE"); await p.sees(`placed for ${name}`); };

/** Brand and sort, then the n-th product of the list is asked for as a display partner: the write names the product, so the list must stand in the same order. */
const sorted = (brand, sort, n, SORT) => ({
  old: async (p) => {
    if (brand) await p.select('select[aria-label="Brand"]', brand); if (sort) await p.select('select[aria-label="Sort"]', sort); await p.settle();
    await p.tap(".ad-grid .ad-card .ad-cat", n); await p.say("Request Display Partner", { in: ".ad-svbody" }); await p.tap(".ad-svadd"); await finish(p, O);
  },
  new: async (p) => {
    if (brand) { await p.tap('[aria-label^="Brand:"]'); await p.say(`${brand} (`, { in: ".nx-menu" }); } if (sort) { await p.tap('[aria-label^="Sort:"]'); await p.say(SORT, { in: ".nx-menu" }); }
    await p.tap(".nx-wrow .nx-item__tap", n); await p.tap('[role=switch][aria-label="Ask for a Display Partner"]'); await p.tap("[data-testid=add-to-cart]"); await finish(p, N);
  },
});

/** Only the keyboard: Tab until the focus stands on what `is` finds, then the key. Stops when it is never reached. Counts every key. */
const walk = (p) => {
  let keys = 0; const press = async (k) => { keys++; await p.keyboard.press(k); };
  const at = (css, text, card) => p.evaluate((css, text, card) => { const e = document.activeElement; return !!e?.matches?.(css) && (!text || e.textContent.trim() === text) && (!card || !!e.closest(".ad-card, .nx-wrow")?.textContent.includes(card)); }, css, text, card);
  return {
    press, count: () => keys,
    to: async (css, text, card) => { for (let i = 0; i < 900; i++) { if (await at(css, text, card)) return; await press("Tab"); } throw new Error(`the Tab key never came to ${css} ${text || ""}`); },
    write: async (t) => { keys += t.length; await p.keyboard.type(t, { delay: 15 }); await p.settle(); },
  };
};
const keysOnly = async (p, who, css) => {
  const k = walk(p);
  await k.press("/"); await k.write("Airstride 90 Sail"); await k.to(css.size, "8", SHOE); await k.press("Enter"); await p.settle();
  await k.to(css.checkout, css.checkoutText); await k.press("Enter"); await p.settle();
  await k.to(css.name); await k.write(name); await k.to(css.phone); await k.write(phone); await k.to(css.place); await k.press("Enter"); await p.settle();
  await p.sees(`placed for ${name}`); console.log(`    keys pressed, ${who} app: ${k.count()}`);
};

export const jobs = [
  { ...wide, name: "wide: a known customer, picked by phone number", ...both(async (p, A) => {
    await A.add(p, SHOE, "8"); await A.checkout(p); await p.type(A === O ? '[data-testid=confirm-order] input[placeholder="0712345678"]' : "[data-testid=customer-phone]", "0000000003");
    await p.say("Lerato N.", { in: A === O ? "[data-testid=confirm-order]" : ".nx-suggest" }); await A.place(p); await p.sees("placed for Lerato N."); }) },
  { ...wide, name: "wide: clothing only", ...both(async (p, A) => { await A.clothing(p); await A.add(p, TEE, A === O ? "L34" : "L"); await finish(p, A); }) },
  { ...wide, name: "wide: several lines, two of one size, another shoe, a shirt", ...both(async (p, A) => {
    await A.add(p, SHOE, "8"); await A.add(p, SHOE, "8"); await A.add(p, SHOE2, "9"); await A.clothing(p); await A.add(p, TEE, A === O ? "L34" : "L"); await finish(p, A); }) },
  { ...wide, name: "wide: the keyboard only, from the search to Place",
    old: (p) => keysOnly(p, "old", { size: ".ad-sz", checkout: ".ad-dfoot button", name: '[data-testid=confirm-order] input[placeholder="e.g. Ahmed"]', phone: '[data-testid=confirm-order] input[placeholder="0712345678"]', place: "[data-testid=confirm-order] .ad-svadd" }),
    new: (p) => keysOnly(p, "new", { size: ".nx-wsz", checkout: "[data-testid=wide-checkout]", name: "[data-testid=customer-name]", phone: "[data-testid=customer-phone]", place: "[data-testid=place-order]" }) },
  { ...wide, name: "wide: one brand, lowest price first, then the third product", ...sorted("Velo", "pl", 2, "Price, Low First") },
  { ...wide, name: "wide: highest price first, then the sixth product", ...sorted(null, "ph", 5, "Price, High First") },
  { ...wide, name: "wide: by name, then the fourth product", ...sorted(null, "az", 3, "Name, A to Z") },
  { ...wide, name: "wide: one brand, featured order, then the second product", ...sorted("Kairo", null, 1) },
  { ...wide, name: "wide: ten shirts asked for, fewer in the hub: what there is goes in the order",
    old: async (p) => { await O.clothing(p); await O.open(p, TEE); await p.say("L34", { in: ".ad-svsz" }); for (let i = 0; i < 9; i++) await p.say("+", { in: ".ad-svbody" }); await p.tap(".ad-svadd"); await p.tap(".ad-svclose"); await finish(p, O); },
    new: async (p) => { await N.clothing(p); await N.open(p, TEE); await p.tap('.nx-sz[data-size="L"]'); for (let i = 0; i < 9; i++) await p.say("More pairs"); await p.tap("[data-testid=add-to-cart]"); await p.tap(".nx-x"); await finish(p, N); } },
  { ...wide, name: "wide: checkout closed and opened again keeps the customer",
    old: async (p) => { await O.add(p, SHOE, "8"); await O.checkout(p); await O.customer(p); await p.tap("[data-testid=confirm-order] .ad-svclose"); await O.add(p, SHOE2, "9"); await O.checkout(p); await O.place(p); await p.sees(`placed for ${name}`); },
    new: async (p) => { await N.add(p, SHOE, "8"); await N.checkout(p); await N.customer(p); await p.tap(".nx-x"); await N.add(p, SHOE2, "9"); await N.checkout(p); await N.place(p); await p.sees(`placed for ${name}`); } },
  { ...wall, name: "wide: the photo wall, an alternative, back to the first shoe, another size",
    old: async (p) => { await p.tap(`.sw-tile[aria-label="${SHOE}"]`); await p.say("7", { in: ".ad-svsz" }); await p.tap(ALT_OLD); await p.tap(".ad-svback"); await p.say("8", { in: ".ad-svsz" }); await p.tap(".ad-svadd"); await p.tap(".sw-pill"); await O.checkout(p); await O.customer(p); await O.place(p); await send(p); },
    new: async (p) => { await p.tap(`.nx-wall__b[aria-label="${SHOE}"]`); await p.tap('.nx-sz[data-size="7"]'); await p.tap(".nx-alt"); await p.tap("[data-testid=wall-back]"); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=add-to-cart]"); await N.checkout(p); await N.customer(p); await N.place(p); await send(p); } },
  { ...wide, name: "wide self-check: another place in the sorted list", expect: "different", old: sorted(null, "ph", 5, "Price, High First").old, new: sorted(null, "ph", 4, "Price, High First").new },
];

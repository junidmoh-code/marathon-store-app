// Taking an order on a computer (screens/shop-wide.jsx) and the settings lists, old app against new.
const SHOE = "Velo Airstride 90 Sail Orange", SHOE2 = "Solstice Retro Runner Cream Green", DISP = "Solstice Cloudfoam Trainer Stone", TEE = "Marathon Club Essential Tee White";
const wide = { as: "assistant", role: "assistant", size: "desktop" };
const name = "Testing Person", phone = "0712345678";

// The old wide screen shows a card's sizes only under the pointer or with the focus in it: the size is given the focus first, then really tapped.
const mark = async (p, card, size) => {
  await p.evaluate((card, size) => {
    document.querySelectorAll("[data-job]").forEach((e) => e.removeAttribute("data-job"));
    const c = [...document.querySelectorAll(".ad-card")].find((x) => x.textContent.includes(card)); if (!c) return;
    const t = (e) => e.textContent.trim(), all = [...c.querySelectorAll(".ad-sz")], b = all.find((x) => t(x) === size) || all.find((x) => t(x).startsWith(`${size} `)); if (!b) return;
    c.scrollIntoView({ block: "center" }); b.setAttribute("data-job", ""); b.focus({ preventScroll: true });
  }, card, size);
  await p.settle();
};
const row = (card) => `.nx-wrow:has([aria-label="${card}"])`;
const O = {
  add: async (p, card, size) => { await mark(p, card, size); await p.tap("[data-job]"); },
  open: (p, card) => p.say(card, { in: ".ad-grid" }),
  clothing: (p) => p.say("Clothing order"),
  checkout: (p) => p.say("Place order", { in: ".ad-dfoot" }),
  customer: async (p) => { await p.type('[data-testid=confirm-order] input[placeholder="e.g. Ahmed"]', name); await p.type('[data-testid=confirm-order] input[placeholder="0712345678"]', phone); },
  place: (p) => p.tap("[data-testid=confirm-order] .ad-svadd"),
  // a line's minus and plus, by the shoe's name
  step: async (p, card, sign) => { await p.evaluate((card, sign) => { document.querySelectorAll("[data-step]").forEach((e) => e.removeAttribute("data-step")); const l = [...document.querySelectorAll(".ad-line")].find((x) => x.textContent.includes(card)); [...(l?.querySelectorAll(".ad-step button") || [])].find((b) => b.textContent.trim() === sign)?.setAttribute("data-step", ""); }, card, sign); await p.tap("[data-step]"); },
};
const N = {
  add: (p, card, size) => p.tap(`${row(card)} .nx-wsz[data-size="${size}"]`),
  open: (p, card) => p.tap(`${row(card)} .nx-item__tap`),
  clothing: (p) => p.say("Clothing"),
  checkout: (p) => p.tap("[data-testid=wide-checkout]"),
  customer: async (p) => { await p.type("[data-testid=customer-name]", name); await p.type("[data-testid=customer-phone]", phone); },
  place: (p) => p.tap("[data-testid=place-order]"),
  step: (p, card, sign) => p.tap(`.nx-oline [aria-label^="${sign === "+" ? "More" : "Less"} ${card}"]`),
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
const finish = async (p, A) => { await A.checkout(p); await A.customer(p); await A.place(p); await p.sees(`placed for ${name}`); };

export const jobs = [
  { ...wide, name: "wide: one tap on a size, then order", ...both(async (p, A) => { await A.add(p, SHOE, "8"); await finish(p, A); }) },
  { ...wide, name: "wide: plus and minus beside the list, then order",
    ...both(async (p, A) => { await A.add(p, SHOE, "8"); await A.add(p, SHOE2, "9"); await A.step(p, SHOE, "+"); await A.step(p, SHOE2, "−"); await finish(p, A); }) },
  { ...wide, name: "wide: a shoe and a shirt in one order", ...both(async (p, A) => { await A.add(p, SHOE, "8"); await A.clothing(p); await A.add(p, TEE, A === O ? "L34" : "L"); await finish(p, A); }) },
  { ...wide, name: "wide: display partner with a size, from the shoe's own window",
    old: async (p) => { await O.open(p, SHOE); await p.say("Request Display Partner", { in: ".ad-svbody" }); await p.say("8", { in: ".ad-svsz" }); await p.tap(".ad-svadd"); await finish(p, O); },
    new: async (p) => { await N.open(p, SHOE); await p.tap('[role=switch][aria-label="Ask for a Display Partner"]'); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=add-to-cart]"); await finish(p, N); } },
  { ...wide, name: "wide: two pairs from the shoe's own window",
    old: async (p) => { await O.open(p, SHOE); await p.say("8", { in: ".ad-svsz" }); await p.say("+", { in: ".ad-svbody" }); await p.tap(".ad-svadd"); await finish(p, O); },
    new: async (p) => { await N.open(p, SHOE); await p.tap('.nx-sz[data-size="8"]'); await p.say("More pairs"); await p.tap("[data-testid=add-to-cart]"); await finish(p, N); } },
  { ...wide, name: "wide: a size that is out but on a display: ask for the display",
    old: async (p) => { await O.add(p, DISP, "3"); await p.say("Request display"); await finish(p, O); }, new: async (p) => { await N.add(p, DISP, "3"); await p.say("Request Display"); await finish(p, N); } },
  { ...wide, name: "wide: a size that is out: take the first alternative and order it",
    old: async (p) => { await O.add(p, SHOE, "7"); await p.tap('.ad-svbody button:has([style*="aspect-ratio: 3 / 4"])'); await p.tap(".ad-svadd"); await finish(p, O); },
    new: async (p) => { await N.add(p, SHOE, "7"); await p.tap(".nx-alt"); await p.tap("[data-testid=add-to-cart]"); await finish(p, N); } },
  { ...wide, name: "wide: change shop from the home shop, then order",
    old: async (p) => { await p.say("Trophy", { in: ".ad-side" }); await p.say("Yes, switch to TROPHY"); await O.add(p, SHOE, "8"); await finish(p, O); },
    new: async (p) => { await p.say("Trophy", { in: ".nx-under" }); await p.say("Yes, switch to TROPHY"); await N.add(p, SHOE, "8"); await finish(p, N); } },
  { ...wide, as: "super", name: "wide: change shop, account without a home shop, with a shoe in the order (A055)",
    old: async (p) => { await O.add(p, SHOE2, "9"); await p.say("Trophy", { in: ".ad-side" }); await p.sees("will be removed from the cart"); await p.say("Yes, switch"); await O.add(p, SHOE, "8"); await finish(p, O); },
    new: async (p) => { await N.add(p, SHOE2, "9"); await p.say("Trophy", { in: ".nx-under" }); await p.sees("Switching empties it"); await p.say("Switch to Trophy", { in: "#nx-alerts" }); await N.add(p, SHOE, "8"); await finish(p, N); } },
  { ...wide, as: "super", name: "wide: change shop, then Cancel", quiet: true,
    old: async (p) => { await p.say("Trophy", { in: ".ad-side" }); await p.say("Cancel"); }, new: async (p) => { await p.say("Trophy", { in: ".nx-under" }); await p.say("Cancel", { in: "#nx-alerts" }); } },
  { ...wide, as: "super", store: { "mc.orderView": "wall" }, name: "wide: the photo wall, pick a shoe and order it",
    old: async (p) => { await p.tap(`.sw-tile[aria-label="${SHOE}"]`); await p.say("8", { in: ".ad-svsz" }); await p.tap(".ad-svadd"); await p.tap(".sw-pill"); await O.checkout(p); await O.customer(p); await O.place(p); await p.say("Send to Marathon PE"); await p.sees(`placed for ${name}`); },
    new: async (p) => { await p.tap(`.nx-wall__b[aria-label="${SHOE}"]`); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=add-to-cart]"); await N.checkout(p); await N.customer(p); await N.place(p); await p.say("Send to Marathon PE"); await p.sees(`placed for ${name}`); } },
  { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "queue" }, name: "settings: silence alerts, from This Device",
    old: async (p) => { await p.say("Switch View"); await p.say("Silence alerts on all my devices"); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=you]"); await p.tap("[data-to='you.device']"); await p.say("Silence Alerts on All My Devices"); } },
  { ...wide, name: "wide self-check: another size is ordered", expect: "different", old: async (p) => { await O.add(p, SHOE, "8"); await finish(p, O); }, new: async (p) => { await N.add(p, SHOE, "9"); await finish(p, N); } },
];

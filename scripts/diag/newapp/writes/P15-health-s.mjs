// P15-health-s: Attention's Show More. qa.long (database.js) copies the made-up products to 600, so a list passes 48. NOT RUN by the writer.
const long = { as: "super", size: "iphone", role: "attention", store: { "qa.long": "1" } };
const go = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.attention']"); };
const left = async (p, css) => { const n = await p.evaluate((css) => { const b = [...document.querySelectorAll(css)].find((e) => /show more/i.test(e.textContent)); return b ? Number((/([\d\s,.]+)left/i.exec(b.textContent) || [])[1]?.replace(/\D/g, "")) || 0 : 0; }, css); return n; };
/** The button was there, and 48 fewer are left after it. */
const grew = async (p, css, tap) => { const a = await left(p, css); if (!a) throw new Error("no Show More on this list"); await tap(); await p.wait(500); const b = await left(p, css); if (b !== Math.max(0, a - 48)) throw new Error(`${a} left, then ${b}`); };
const oldMore = (p) => grew(p, "button", () => p.say("Show more")), newMore = (p) => grew(p, "[data-act=more]", () => p.tap("[data-act=more]"));
const A = { add: (p) => p.tap(".atn-grid button[aria-expanded]", 0) }, B = { add: (p) => p.tap(".nx-prow .nx-live [aria-haspopup=menu]", 0) };
export const jobs = [
  { ...long, quiet: true, name: "attention: Show More on a long list", old: async (p) => { await p.say("Overstock"); await p.wait(500); await oldMore(p); }, new: async (p) => { await go(p); await p.say("Overstock"); await p.wait(500); await newMore(p); } },
  { ...long, name: "self-check: another list for the first product is caught", expect: "different",
    old: async (p) => { await A.add(p); await p.say("Display"); }, new: async (p) => { await go(p); await B.add(p); await p.tap(".nx-mi", 0); } },
];

// P05-layby-s: Concrete asks at Hub 2 (more.js hub2-concrete: two shoes Hub 2 holds). NOT RUN by the writer.
// And what is in a layby parcel (C232; more.js layby-parcels: at Hub 1 a request with one shoe and one with two): these write nothing.
const hub2 = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub2", "tabState:warehouse": "concrete", "qa.more": "hub2-concrete" } };
const O = { card: (p, n = 0) => p.tap('[data-testid=pine-designer] [style*="cursor: pointer"]', n), fewer: (p) => p.tap("button[aria-label=fewer]"), send: (p) => p.say("Send ") };
const N = { card: (p, n = 0) => p.tap("[data-act=open-card]", n), fewer: (p) => p.tap('.nx-sheet [aria-label^="Less size"]'), send: (p) => p.tap("[data-act=send]") };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
const ONE = "Kairo Dune Low Triple Black", TWO = "Solstice Retro Runner Grey Red", THREE = "Northpeak Heritage Mid Burgundy";   // the shoes of the two parcels
const parcels = { as: "warehouse", role: "warehouse", size: "iphone", quiet: true, store: { warehouseHub: "hub1", "tabState:warehouse": "queue", "qa.more": "layby-parcels" } };
const show = (p, name) => p.tap(`[aria-label="Show ${name} photo full screen"]`);
const shut = { old: (p) => p.tap('[aria-label="Close"]'), new: (p) => p.tap("#nx-covers .nx-back") };   // the photo is open, or this stops
const inside = (p, n) => p.tap(`[data-layby="qa-pull-${n}"] [data-act=layby-items]`);
/** Both sizes stand beside their photos (testid layby-item-size, the same in both apps). */
const sizes = async (p) => { await p.sees(TWO); await p.sees(THREE); const got = (await p.text("[data-testid=layby-item-size]")).split("\n"); for (const s of ["5.5", "11"]) if (!got.includes(s)) throw new Error(`size ${s} is not shown (${got.join(", ")})`); };

/** Lay-bys stand below the orders, and both queues draw only the rows near the screen: scroll down as a person does. */
const down = async (p, text) => { await p.mouse.move(190, 420); for (let i = 0; i < 40; i++) { if (await p.evaluate((t) => document.body.innerText.includes(t), text)) return; await p.mouse.wheel({ deltaY: 400 }); await p.wait(200); } throw new Error(`"${text}" is not in the queue, scrolled to its end`); };

export const jobs = [
  { ...parcels, name: "layby parcel: one item, its photo opened and closed",
    old: async (p) => { await down(p, "L-00091"); await show(p, ONE); await shut.old(p); },
    new: async (p) => { await down(p, "L-00091"); await inside(p, "one"); await shut.new(p); } },
  { ...parcels, name: "layby parcel: two items with their sizes, one photo opened and closed",
    old: async (p) => { await down(p, "L-00092"); await sizes(p); await show(p, THREE); await shut.old(p); },
    new: async (p) => { await down(p, "L-00092"); await inside(p, "two"); await sizes(p); await show(p, THREE); await shut.new(p); } },
  { ...hub2, name: "concrete at Hub 2: send the oldest ask", ...both(async (p, A) => { await A.card(p); await A.send(p); await p.wait(1000); }) },
  { ...hub2, name: "concrete at Hub 2: one fewer than asked, then send", ...both(async (p, A) => { await A.card(p); await A.fewer(p); await A.send(p); await p.wait(1000); }) },
  { ...hub2, name: "self-check: another Hub 2 ask sent is caught", expect: "different", old: async (p) => { await O.card(p); await O.send(p); await p.wait(1000); }, new: async (p) => { await N.card(p, 1); await N.send(p); await p.wait(1000); } },
];

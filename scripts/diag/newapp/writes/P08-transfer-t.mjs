// P08-transfer, tester's jobs: what writes/P08-transfer.mjs does not cover in Transfer. The cart's own controls (plus,
// remove a size, remove a product), the Category picker, and sending again after a failed send, both ways.
// Made-up data (seed.js): three one-size perfumes. Barcode 00020042 (Hub 2 holds 2, Central 6), 00020043 (Central 13),
// 00020044 (Central 8).
const AMBER = "Atelier Nine Amber Oud 100ml", CODES = ["00020042", "00020043", "00020044"];
const transfer = { role: "stock", store: { "tabState:stock": "transfer" }, size: "iphone", as: "super" };
const O = {
  scan: async (p, code) => { await p.type('input[placeholder="Scan or type a barcode… ↵"]', code); await p.keyboard.press("Enter"); await p.settle(); },
  send: async (p, to) => { await p.say("Destination →"); await p.say(to); await p.say(`Confirm → ${to}`); },
};
const N = {
  open: async (p, from) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.transfer']"); await p.tap(`[data-src=${from}]`); },
  scan: async (p, code) => { await p.type("input[data-act=scan]", code); await p.keyboard.press("Enter"); await p.settle(); },
  send: async (p, to) => { await p.tap("[data-act=destination]"); await p.tap(`[data-dest="${to}"]`); await p.tap("[data-act=confirm]"); },
};
// Three scanned where Hub 2 holds two: the send fails and the line stays. The failure message stays up for 8 seconds.
const failOld = async (p) => { await p.say("Hub 2"); for (let i = 0; i < 3; i++) await O.scan(p, CODES[0]); await O.send(p, "Hub 1"); await p.sees("Transfer incomplete"); await p.wait(8500); };
const failNew = async (p) => { await N.open(p, "hub2"); for (let i = 0; i < 3; i++) await N.scan(p, CODES[0]); await N.send(p, "hub1"); await p.sees("Transfer incomplete"); await p.wait(8500); };

export const jobs = [
  { ...transfer, name: "transfer: a cart changed before it is sent (a product removed, a size removed, one more of the last)",
    old: async (p) => { await p.say("Central"); for (const c of CODES) await O.scan(p, c); await p.say("Remove"); await p.say("×"); await p.say("+"); await O.send(p, "Hub 2"); await p.sees("in transit to Hub 2"); },
    new: async (p) => { await N.open(p, "central"); for (const c of CODES) await N.scan(p, c); await p.tap("[data-act=remove-product]"); await p.tap('button[aria-label^="Remove size"]'); await p.tap('button[aria-label^="More"].nx-stepb'); await N.send(p, "hub2"); await p.sees("in transit to Hub 2"); } },
  { ...transfer, name: "transfer: a category chosen, a product found in it, one sent",
    old: async (p) => { await p.say("Hub 2"); await p.say("Category"); await p.say("Perfume"); await p.type('input[placeholder="Search in Hub 2…"]', "Amber Oud"); await p.say(AMBER); await p.type('input[placeholder="0"]', "1"); await O.send(p, "Hub 1"); await p.sees("Transferred 1 line"); },
    new: async (p) => { await N.open(p, "hub2"); await p.say("Category"); await p.say("Perfume", { in: ".nx-choice" }); await p.type("input[type=search]", "Amber Oud"); await p.tap(`[aria-label="${AMBER}"][aria-expanded]`); await p.type('input[data-size="_"]', "1"); await N.send(p, "hub1"); await p.sees("Transferred 1 line"); } },
  { ...transfer, name: "transfer: after a failed send, Retry as it stands",
    old: async (p) => { await failOld(p); await p.say("Retry 1 line"); await p.wait(4000); await p.sees("Transfer incomplete"); },
    new: async (p) => { await failNew(p); await p.tap("[data-act=retry]"); await p.wait(4000); await p.sees("Transfer incomplete"); } },
  { ...transfer, name: "transfer: after a failed send, one fewer, then sent",
    old: async (p) => { await failOld(p); await p.say("−"); await O.send(p, "Hub 1"); await p.sees("Transferred 1 line"); },
    new: async (p) => { await failNew(p); await p.tap('button[aria-label^="Less"].nx-stepb'); await N.send(p, "hub1"); await p.sees("Transferred 1 line"); } },

  // Planted: the new app sends one more than today's.
  { ...transfer, name: "self-check: one more in the cart is caught", expect: "different",
    old: async (p) => { await p.say("Central"); await O.scan(p, CODES[1]); await O.send(p, "Hub 2"); await p.sees("in transit to Hub 2"); },
    new: async (p) => { await N.open(p, "central"); await N.scan(p, CODES[1]); await p.tap('button[aria-label^="More"].nx-stepb'); await N.send(p, "hub2"); await p.sees("in transit to Hub 2"); } },
];

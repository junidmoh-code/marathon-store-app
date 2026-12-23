// P10-moves, tester's jobs: what writes/P10-moves.mjs does not cover in In Transit: closing a short record (admin).
// Made-up data (seed.js): qa-transfer-1, Central to Hub 1, is the newest open transfer; its first line was sent as 2.
// Receiving 1 of it leaves the record short, and only then does today's app offer to close it.
const transit = { as: "super", size: "iphone", role: "stock", store: { "tabState:stock": "intransit" } };
const T1 = "[data-transfer='qa-transfer-1']";
const shortOld = async (p) => { await p.click("input[type=number]", { clickCount: 3 }); await p.keyboard.type("1"); await p.settle(); await p.say("Receive into Hub 1"); await p.sees("Short-received"); await p.wait(4000); };
const shortNew = async (p) => { await p.tap(`${T1} button[aria-label^="Less"]`); await p.tap(`${T1} [data-act=receive]`); await p.sees("Short received."); await p.wait(4000); };

export const jobs = [
  { ...transit, name: "transit: received one short, then the admin closes the record",
    old: async (p) => { await shortOld(p); await p.say("Adjustment booked — close record (admin)"); },
    new: async (p) => { await shortNew(p); await p.tap(`${T1} [data-act=close-short]`); } },
  // Planted: the new app leaves the short record open.
  { ...transit, name: "self-check: a short record left open is caught", expect: "different",
    old: async (p) => { await shortOld(p); await p.say("Adjustment booked — close record (admin)"); },
    new: shortNew },
];

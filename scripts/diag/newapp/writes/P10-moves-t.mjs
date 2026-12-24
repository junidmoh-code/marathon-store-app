// P10-moves, tester's jobs: In Transit with units that are really there. The made-up transfers (seed.js) have no units in the
// In Transit holding, so every line of a receipt is refused in both apps and only the record is stamped "dispatched" again:
// that proves nothing about receiving. Here the units are put there first, the same in both apps, as the sending leaves them.
// qa-transfer-1, Central to Hub 1, is the newest open transfer; its first line was sent as 2, so one of it can stay away.
const transit = { as: "super", size: "iphone", role: "stock", store: { "tabState:stock": "intransit" } };
const T1 = "[data-transfer='qa-transfer-1']";
/** __qa.set is the made-up database's own setter, not a write of the app. */
const parked = async (p) => {
  await p.evaluate(() => {
    let n = 0;
    for (const t of Object.values(window.__qa.get("transfers") || {})) if (t.status === "dispatched") for (const [pid, sizes] of Object.entries(t.lines || {})) for (const [size, qty] of Object.entries(sizes)) {
      const path = `stock/in_transit/${pid}/${size}`, cur = window.__qa.get(path) || {}; window.__qa.set(path, { ...cur, qty: (Number(cur.qty) || 0) + Number(qty) }); n++;
    }
    if (!n) throw new Error("made-up data: no transfer on its way");
  });
  await p.settle();
};
/** The units have left In Transit, or the job stops: a receipt that moves nothing is no receipt. `left` is what must stay behind. */
const landed = async (p, left) => {
  const look = () => p.evaluate(() => { const t = window.__qa.get("transfers/qa-transfer-1"); let n = 0; for (const [pid, sizes] of Object.entries(t.lines)) for (const size of Object.keys(sizes)) n += Number(window.__qa.get(`stock/in_transit/${pid}/${size}`)?.qty) || 0; return `${t.status}, ${n} left in transit`; });
  let got; for (let i = 0; i < 48; i++) { got = await look(); if (got === left) break; await p.wait(250); }
  await p.settle(); if (got !== left) throw new Error(`after receiving: ${got}; it must be: ${left}`);
};
const fullOld = async (p) => { await parked(p); await p.say("Receive into Hub 1"); await landed(p, "received, 0 left in transit"); };
const fullNew = async (p) => { await parked(p); await p.tap(`${T1} [data-act=receive]`); await landed(p, "received, 0 left in transit"); };
const shortOld = async (p) => { await parked(p); await p.refill("input[type=number]", "1"); await p.say("Receive into Hub 1"); await landed(p, "discrepancy, 1 left in transit"); await p.sees("Short-received"); };
const shortNew = async (p) => { await parked(p); await p.tap(`${T1} button[aria-label^="Less"]`); await p.tap(`${T1} [data-act=receive]`); await landed(p, "discrepancy, 1 left in transit"); await p.sees("Short received."); };

export const jobs = [
  { ...transit, name: "transit: units on their way, received in full", old: fullOld, new: fullNew },
  { ...transit, as: "warehouse", name: "transit: units on their way, received in full by a warehouse account", old: fullOld, new: fullNew },
  { ...transit, name: "transit: units on their way, received one short", old: shortOld, new: shortNew },
  // Planted: the new app receives one fewer than the old.
  { ...transit, name: "self-check: units on their way, one fewer received is caught", expect: "different", old: fullOld, new: shortNew },
  { ...transit, name: "transit: received one short, then the admin closes the record",
    old: async (p) => { await shortOld(p); await p.say("Adjustment booked — close record (admin)"); },
    new: async (p) => { await shortNew(p); await p.tap(`${T1} [data-act=close-short]`); } },
  // Planted: the new app leaves the short record open.
  { ...transit, name: "self-check: a short record left open is caught", expect: "different",
    old: async (p) => { await shortOld(p); await p.say("Adjustment booked — close record (admin)"); },
    new: shortNew },
];

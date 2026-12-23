// P07-restock: Restock (today's Source screen), src/next/packages/P07-restock.js.
// The new screen writes nothing to the database. Its one action is choosing a
// refill list: it remembers that tab ("tabState:source", the same device value the
// old Source tabs write) and opens Source in today's app, where every refill
// action (Fulfil, Transfer, Out of Stock, Undo, release) runs in RefillQueue.jsx
// as it does today. So the jobs compare the device write and the reads.
const src = { as: "warehouse", role: "source", size: "iphone" };
const openRestock = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); };

export const jobs = [
  { ...src, name: "open Restock: reads nothing today's Source does not", quiet: true,
    old: async (p) => { await p.sees("Hub 2 Refill"); },
    new: async (p) => { await openRestock(p); await p.sees("Hub 2 Refill"); } },
  { ...src, name: "open the Hub 2 refill list",
    old: async (p) => { await p.say("Hub 2 Refill"); },
    new: async (p) => { await openRestock(p); await p.tap("[data-act=open-clothing]"); await p.wait(2500); } },
  { ...src, name: "open Refill History",
    old: async (p) => { await p.say("Refill History"); },
    new: async (p) => { await openRestock(p); await p.tap("[data-act=open-refillhistory]"); await p.wait(2500); } },
  // Self-check: the new app opens another list on purpose; the test must catch it.
  { ...src, name: "self-check: a different list is caught", expect: "different",
    old: async (p) => { await p.say("Hub 2 Refill"); },
    new: async (p) => { await openRestock(p); await p.tap("[data-act=open-hub1refill]"); await p.wait(2500); } },
];

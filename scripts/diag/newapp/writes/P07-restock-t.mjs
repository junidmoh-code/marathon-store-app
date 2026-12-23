// P07-restock, tester's jobs: what writes/P07-restock.mjs does not cover. The Hub 2 and Hub 3 lists, a second send
// on a request that was sent in part, today's desktop rail against the new app on a computer, and the status line's detail.
// Made-up data (seed.js, 10:00 on 23 Dec): Hub 1's oldest line asks for 3 and Central holds 12; Hub 2's oldest asks
// for 4 and Central holds 10; Hub 3 has open lines; requests raised after 06:00 today wait for the 14:00 release.
const src = { as: "warehouse", role: "source", size: "iphone" };
const owner = { ...src, as: "super" };
// Role "source" opens the new app on Restock itself, as today's opens on Source: going there again would open it twice (P07-restock.mjs, S145B).
const onRestock = (p) => p.evaluate(() => {
  const seen = (sel) => [...document.querySelectorAll(sel)].some((e) => e.getClientRects().length && !e.closest("[inert]"));
  return (seen("[aria-label=List]") || seen("[data-act=fulfil]")) && !seen("[data-to='stock.restock']");
});
const go = async (p) => { if (await onRestock(p)) return; await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); };
// The list chooser is a menu on some builds and a bar on others (the lead changed it on 23 Dec); both are the real control.
const list = async (p, name) => {
  await p.waitForSelector("[aria-label='Choose a list'],[aria-label=List]", { visible: true, timeout: 5000 });
  if (await p.$("[aria-label='Choose a list']")) { await p.tap("[aria-label='Choose a list']"); await p.say(`${name} Refill`, { in: ".nx-menu" }); }
  else await p.say(name, { in: "[aria-label=List]" });
};
const O = {
  open: async (p) => { await p.say("Fulfil"); await p.say("Central"); },
  send: async (p) => { await p.say("Transfer & Fulfil"); await p.wait(4000); },
};
const N = {
  open: async (p) => { await p.tap("[data-act=fulfil]"); await p.tap("[data-act=from-central]"); },
  send: async (p) => { await p.tap("[data-act=transfer]"); await p.wait(4000); },
};
const twice = async (f) => { await f(); await f(); };

export const jobs = [
  { ...src, name: "Hub 2 list: fulfil its first request",
    old: async (p) => { await p.say("Hub 2 Refill"); await O.open(p); await O.send(p); },
    new: async (p) => { await go(p); await list(p, "Hub 2"); await N.open(p); await N.send(p); } },
  { ...src, name: "Hub 2 list: Out of Stock on its first request",
    old: async (p) => { await p.say("Hub 2 Refill"); await p.say("Out of Stock"); await p.wait(3000); },
    new: async (p) => { await go(p); await list(p, "Hub 2"); await p.tap("[data-act=out]"); await p.wait(3000); } },
  { ...owner, name: "Hub 3 list: Out of Stock on its first request",
    old: async (p) => { await p.say("Hub 3 Refill"); await p.say("Out of Stock"); await p.wait(3000); },
    new: async (p) => { await go(p); await list(p, "Hub 3"); await p.tap("[data-act=out]"); await p.wait(3000); } },
  { ...src, name: "a request sent in two goes: one first, then the rest",
    old: async (p) => { await O.open(p); await twice(() => p.say("−")); await O.send(p); await O.open(p); await O.send(p); },
    new: async (p) => { await go(p); await N.open(p); await twice(() => p.tap("[aria-label='Less quantity']")); await N.send(p); await N.open(p); await N.send(p); } },
  { ...owner, size: "desktop", name: "on a computer: the Hub 2 list from the rail, then fulfil its first request",
    old: async (p) => { await p.say("Hub 2 Refill"); await O.open(p); await O.send(p); },
    new: async (p) => { await go(p); await list(p, "Hub 2"); await N.open(p); await N.send(p); } },

  { ...src, name: "status line: open the waiting detail", quiet: true,
    old: async (p) => { await p.say("▾"); await p.sees("raised 23 Dec"); },
    new: async (p) => { await go(p); await p.tap("[data-act=detail]"); await p.sees("raised 23 Dec"); } },

  // Planted: the new app sends one where today's sends all three.
  { ...src, name: "self-check: one sent instead of all is caught", expect: "different",
    old: async (p) => { await O.open(p); await O.send(p); },
    new: async (p) => { await go(p); await N.open(p); await twice(() => p.tap("[aria-label='Less quantity']")); await N.send(p); } },
];

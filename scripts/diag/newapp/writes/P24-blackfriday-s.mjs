// P24-blackfriday-s: what P24-blackfriday-open.mjs says the made-up data could not hold, asked for by name (signal-studio/more.js):
// "bf-ticks" one tick kept on the server, "bf-made" the photo queue has finished a photo, "bf-sneakers" shoes under BF
// Candidates' Sneakers tab (their category is in `cat`: the real bfSaleList sends no `kind`). Nothing here generates, posts or
// approves. WRITTEN, NOT RUN.
import { CALLABLES } from "../../signal-studio/seed.js";
const owner = (more, store = {}) => ({ as: "super", size: "iphone", store: { "qa.more": more, ...store } });
const T0 = Date.parse("2026-12-23T08:00:00Z"), SECOND = CALLABLES.bfCampaignList().review[1].pid;
const device = (agoMs) => ({ "bf.card.ui": JSON.stringify({ at: T0 - agoMs, tab: "review", selectMode: true, sel: { at: T0 - agoMs, sigs: { [SECOND]: "current" } } }) });
const go = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const O = { bf: async (p) => { await p.say("Black Friday"); await p.wait(3500); }, bfLeave: async (p) => { await p.tap("[aria-label=Back]"); await p.wait(1500); },
  cand: async (p) => { await p.say("BF Candidates"); await p.wait(800); await p.say("Sneakers"); await p.wait(3500); }, candLeave: async (p) => { await p.say("Back"); await p.wait(1500); } };
const N = { bf: async (p) => { await go(p, "products.bf"); await p.wait(3500); }, leave: async (p) => { await p.tap(".nx-back"); await p.wait(1500); },
  cand: async (p) => { await go(p, "products.bf.candidates"); await p.wait(800); await p.say("Sneakers", { in: ".nx-seg" }); await p.wait(3500); } };

export const jobs = [
  { ...owner("bf-ticks"), name: "bf state: a tick kept on the server: open, wait, leave",
    old: async (p) => { await O.bf(p); await O.bfLeave(p); }, new: async (p) => { await N.bf(p); await N.leave(p); } },
  { ...owner("bf-ticks", device(3 * 3600000)), name: "bf state: the server's tick is newer than the device's: open, wait, leave",
    old: async (p) => { await O.bf(p); await O.bfLeave(p); }, new: async (p) => { await N.bf(p); await N.leave(p); } },
  { ...owner("bf-ticks", device(10 * 60000)), name: "bf state: the device's tick is newer than the server's and goes up: open, wait, leave",
    old: async (p) => { await O.bf(p); await O.bfLeave(p); }, new: async (p) => { await N.bf(p); await N.leave(p); } },
  { ...owner("bf-ticks"), name: "bf state: a tick kept on the server, then Clear",
    old: async (p) => { await O.bf(p); await p.tap("[data-testid=bulk-clear]"); await p.wait(1500); }, new: async (p) => { await N.bf(p); await p.tap("[data-testid=bulk-clear]"); await p.wait(1500); } },
  { ...owner("bf-made"), name: "bf state: the queue finished a photo: open, wait, leave",
    old: async (p) => { await O.bf(p); await p.sees("Review new photos"); await O.bfLeave(p); }, new: async (p) => { await N.bf(p); await p.sees("Review new photos"); await N.leave(p); } },
  { ...owner("bf-sneakers"), name: "bfc state: shoes without a box on the Sneakers tab: open, wait, leave",
    old: async (p) => { await O.cand(p); await O.candLeave(p); }, new: async (p) => { await N.cand(p); await N.leave(p); } },
  // Planted: the server's tick is cleared in the new app only.
  { ...owner("bf-ticks"), name: "self-check: the server's tick cleared in the new app only is caught", expect: "different",
    old: async (p) => { await O.bf(p); await O.bfLeave(p); }, new: async (p) => { await N.bf(p); await p.tap("[data-testid=bulk-clear]"); await p.wait(1500); await N.leave(p); } },
];

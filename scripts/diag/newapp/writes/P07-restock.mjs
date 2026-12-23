// P07-restock: Restock (today's Source screen), src/next/packages/P07-restock.js.
// The new screen runs today's code: SourceView lifted, RefillQueue copied word for
// word. These jobs do the same refill job in both apps on the made-up shop and
// compare every database write, read and device write: the picking claim, the
// transfer movement and the request answer (Junid's three), Out of Stock, Undo
// and the Sneakers / Clothing choice. Both apps open Source on the tab they
// remember; on a fresh device that is Hub 1 Refill in both.
// Not here: Release now (admin only, asks through window.prompt in both apps,
// which this harness cannot answer). Noted in the hand-in.
const src = { as: "warehouse", role: "source", size: "iphone" };
const openRestock = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await p.tap("[data-act=fulfil]"); };
// The first open line of the list (the same row in both: the order is RefillQueue's own).
const lineNew = (act, n = 0) => async (p) => { await p.tap(`[data-act=${act}]`, n); };

export const jobs = [
  { ...src, name: "open Restock: the same reads as today's Source", quiet: true,
    old: async (p) => { await p.say("Fulfil"); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await p.tap("[data-act=fulfil]"); } },

  { ...src, name: "Fulfil a request: claim, transfer movement, request answer",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openRestock(p); await p.tap("[data-act=from-central]"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },

  { ...src, name: "Fulfil from Hub 3 (another source)",
    old: async (p) => { await p.say("Fulfil"); await p.say("Hub 3"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openRestock(p); await p.tap("[data-act=from-hub3]"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },

  { ...src, as: "super", name: "Fulfil a request as the owner (super)",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openRestock(p); await p.tap("[data-act=from-central]"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },

  // Sale rows (Hub 2, from the sale log). The answer "available" is a real write (SourceView's handleResponse).
  // "Available" shows where the person may not transfer (canAct false): a shop login with no stock role. The harness
  // has no login with stockRole "store" (seed.js PROFILES), so shopstaff stands for the shop side here.
  { ...src, as: "shopstaff", role: "source", name: "Available on a sale row (shop login, no transfer)",
    old: async (p) => { await p.say("Hub 2 Refill"); await p.tap("[data-origin=sale] button"); await p.wait(3000); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await p.tap("[aria-label='Choose a list']"); await p.say("Hub 2 Refill", { in: ".nx-menu" }); await p.tap("[data-origin=sale] [data-act=fulfil]"); await p.wait(3000); } },
  { ...src, name: "Complete Without Stock Transfer on a sale row (warehouse)",
    old: async (p) => { await p.say("Hub 2 Refill"); await p.tap("[data-origin=sale] button"); await p.say("Complete without stock transfer"); await p.wait(3000); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await p.tap("[aria-label='Choose a list']"); await p.say("Hub 2 Refill", { in: ".nx-menu" }); await p.tap("[data-origin=sale] [data-act=fulfil]"); await p.tap("[data-act=without-transfer]"); await p.wait(3000); } },
  { ...src, name: "Out of Stock on a sale row (warehouse)",
    old: async (p) => { await p.say("Hub 2 Refill"); await p.tap("[data-origin=sale] button", 1); await p.wait(3000); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await p.tap("[aria-label='Choose a list']"); await p.say("Hub 2 Refill", { in: ".nx-menu" }); await p.tap("[data-origin=sale] [data-act=out]"); await p.wait(3000); } },

  { ...src, name: "Out of Stock on a request",
    old: async (p) => { await p.say("Out of Stock"); await p.wait(3000); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await lineNew("out")(p); await p.wait(3000); } },

  { ...src, name: "Out of Stock, then Undo",
    old: async (p) => { await p.say("Out of Stock"); await p.wait(2500); await p.say("Undo"); await p.wait(3000); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await lineNew("out")(p); await p.wait(2500); await p.tap("[data-act=undo]"); await p.wait(3000); } },

  { ...src, name: "Hub 2: switch to Clothing",
    old: async (p) => { await p.say("Hub 2 Refill"); await p.say("Clothing"); await p.wait(2500); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await p.tap("[aria-label='Choose a list']"); await p.say("Hub 2 Refill", { in: ".nx-menu" }); await p.say("Clothing", { in: ".nx-seg" }); await p.wait(2500); } },

  // Self-check: the new app sends from Hub 3 instead of Central on purpose: claim, movement and answer differ.
  { ...src, name: "self-check: a transfer from another place is caught", expect: "different",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openRestock(p); await p.tap("[data-act=from-hub3]"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },
  // Self-check: the new app answers the SECOND line on purpose; the test must catch it.
  { ...src, name: "self-check: Out of Stock on another line is caught", expect: "different",
    old: async (p) => { await p.say("Out of Stock"); await p.wait(3000); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); await lineNew("out", 1)(p); await p.wait(3000); } },
];

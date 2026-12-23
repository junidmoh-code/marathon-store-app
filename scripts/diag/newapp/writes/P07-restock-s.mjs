// P07-restock-s: a Hub 2 sale answered today, taken back under Completed Today, and a preview the engine wrote in shadow mode
// ("qa.more": "source-more", signal-studio/more.js). WRITTEN, NOT RUN.
const src = { as: "warehouse", role: "source", size: "iphone", store: { "qa.more": "source-more" } };
// Role "source" opens the new app on Restock itself, as today's opens on Source: going there again would open it twice (P07-restock.mjs, S145B).
const onRestock = (p) => p.evaluate(() => {
  const seen = (sel) => [...document.querySelectorAll(sel)].some((e) => e.getClientRects().length && !e.closest("[inert]"));
  return (seen("[aria-label=List]") || seen("[data-act=fulfil]")) && !seen("[data-to='stock.restock']");
});
const go = async (p) => { if (await onRestock(p)) return; await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); };
const O = async (p) => { await p.say("Hub 2 Refill"); await p.say("Clothing"); await p.wait(1000); await p.say("Completed today"); await p.wait(500); };
const N = async (p) => { await go(p); await p.say("Hub 2", { in: "[aria-label=List]" }); await p.say("Clothing", { in: "[aria-label=Line]" }); await p.wait(1000); await p.tap("[data-act=completed]"); await p.wait(500); };

export const jobs = [
  { ...src, name: "Hub 2 clothing: Completed Today, Undo",
    old: async (p) => { await O(p); await p.say("Undo"); await p.wait(1500); }, new: async (p) => { await N(p); await p.tap("[data-act=undo-completed]"); await p.wait(1500); } },
  { ...src, quiet: true, name: "Hub 1: the shadow preview is shown",
    old: async (p) => { await p.sees("shadow preview"); }, new: async (p) => { await go(p); await p.sees("The engine would raise these in Live Mode"); } },
  { ...src, name: "self-check: undone in the one, only looked at in the other", expect: "different",
    old: async (p) => { await O(p); await p.say("Undo"); await p.wait(1500); }, new: async (p) => { await N(p); } },
];

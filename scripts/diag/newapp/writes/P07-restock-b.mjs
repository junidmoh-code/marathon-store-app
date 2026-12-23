// P07-restock, second builder: Refill History (stock.restock.history).
// Today it is the last tab of the Source screen (RefillHistory.jsx). It writes
// nothing to the database: one-shot ranged reads of stock_movements and
// refill_requests, once on opening and again for each day stepped to. Choosing the
// tab is remembered on the device ("tabState:source" = "refillhistory"); the new
// screen remembers the same. So the jobs compare the reads (the new app may read
// nothing today's does not) and that one device value.
const src = { as: "warehouse", role: "source", size: "iphone" };
// Role "source" boots the new app straight onto Restock, as the old one boots onto Source. Tapping the Stock tab
// there pops to Stock home and Restock opens a second time (extra reads), so from Restock go the way today's app
// does: the History tab of its List bar, one tap. Only when Restock is not on screen go through Stock home.
// (onRestock is S145B's check from writes/P07-restock.mjs, a0ad22b1.)
const onRestock = (p) => p.evaluate(() => {
  const seen = (sel) => [...document.querySelectorAll(sel)].some((e) => e.getClientRects().length && !e.closest("[inert]"));
  return (seen("[aria-label=List]") || seen("[data-act=fulfil]")) && !seen("[data-to='stock.restock']");
});
const openHistory = async (p) => {
  if (await onRestock(p)) await p.say("History", { in: "[aria-label=List]" });
  else { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock.history']"); }
  await p.wait(1500);
};
const oldHistory = async (p) => { await p.say("Refill History"); await p.wait(1500); };

export const jobs = [
  { ...src, name: "open Refill History: the same reads, the same remembered tab",
    old: oldHistory,
    new: openHistory },
  { ...src, as: "super", name: "open Refill History as the owner",
    old: oldHistory,
    new: openHistory },
  { ...src, name: "Refill History: the day before, and back to today",
    old: async (p) => { await oldHistory(p); await p.say("Previous day"); await p.wait(1500); await p.say("Next day"); await p.wait(1500); },
    new: async (p) => { await openHistory(p); await p.tap("[data-act=day-back]"); await p.wait(1500); await p.tap("[data-act=day-forward]"); await p.wait(1500); } },
  { ...src, name: "Refill History: another status and another location read nothing more",
    old: async (p) => { await oldHistory(p); await p.tap("[role=tab]", 3); await p.say("Next location"); await p.wait(1000); },
    new: async (p) => { await openHistory(p); await p.tap("[data-act=status-rejected]"); await p.tap(".nx-seg__b", 1); await p.wait(1000); } },
  // Self-check: today's app opens another Source list; the remembered tab differs and must be caught.
  { ...src, name: "self-check: another Source tab is caught", expect: "different",
    old: async (p) => { await p.say("Hub 2 Refill"); await p.wait(1500); },
    new: openHistory },
];

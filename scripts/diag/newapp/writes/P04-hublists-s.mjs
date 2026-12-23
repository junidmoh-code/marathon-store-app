// P04-hublists-s: an older clothing refill arrives while the list is open: it waits behind "1 new, tap to show" (107). The request is
// put into the made-up database after the list has been drawn, the same in both apps (records no write). WRITTEN, NOT RUN.
const cr = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub2", "tabState:warehouse": "clothing" } };
const late = async (p) => {
  await p.settle();
  await p.evaluate(() => { const o = window.__qa.get("orders/R1-1"), at = new Date(Date.parse(o.createdAt) - 30000).toISOString(); window.__qa.set("orders/R9-1", { ...o, id: "R9-1", createdAt: at, size: "M" }); });
  await p.sees("1 new, tap to show"); await p.wait(1000);   // the bar takes no tap in its first 700 ms
};
const show = async (p) => { await p.tap("[data-testid=new-rows-bar]"); await p.wait(800); };
const O = async (p) => { await p.tap("[data-order-card] [role=button][aria-expanded]"); await p.say("Send", { in: "[data-order-card]" }); await p.wait(1500); };
const N = async (p) => { await p.tap("[data-act=open-refill]"); await p.tap("[data-act=cr-send]"); await p.wait(1500); };

export const jobs = [
  { ...cr, name: "clothing refill: an older one arrives, it is shown, and it is the first to be sent",
    old: async (p) => { await late(p); await show(p); await O(p); }, new: async (p) => { await late(p); await show(p); await N(p); } },
  { ...cr, name: "self-check: shown in the one, left waiting in the other", expect: "different",
    old: async (p) => { await late(p); await show(p); await O(p); }, new: async (p) => { await late(p); await N(p); } },
];

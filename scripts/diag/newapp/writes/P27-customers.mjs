// P27-customers: Customers (A005-A010) and Group Broadcast (A130-A132), on the fakes only.
// The send jobs run against scripts/diag/signal-studio, whose sendWhatsApp, sendBroadcast and storage are fakes
// that only record the call: nothing can reach WhatsApp or the shop. In the new app these buttons are on only in
// such a build (the one write switch, src/next/writes.js; jobs opt-in, send-customers, add-media, send-broadcast,
// confirm-send in P27-customers-draw.jsx); on the preview they stay off until this and a review pass.
// Not a job: adding media (a file picker the drivers cannot fill). Its button stays off.
const you = (p) => p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]");
const customers = async (p) => { await you(p); await p.tap("[data-to='you.customers']"); };
const seg = (words) => async (p) => { await customers(p); await p.say(words, { in: ".nx-seg" }); };
// The saved role "broadcast_groups" already opens Group Broadcast, so going there again opened it twice (an extra
// getBroadcastGroups read in every job). p.at arrives in writes.mjs with S145T's next push: until then `p.at &&`
// keeps the old way working.
const broadcast = async (p) => { if (p.at && await p.at("Group Broadcast")) return; await you(p); await p.tap("[data-to='you.broadcast']"); };
const cust = (tab) => ({ as: "super", size: "iphone", role: "customers_db", store: { "tabState:customers": tab } });
const groups = { as: "super", size: "iphone", role: "broadcast_groups" };
const job = (name, base, oldDo, newDo, extra = {}) => ({ ...base, name, old: oldDo, new: newDo, ...extra });
// The old opt-in toggle is a bare div inside a label (App.jsx CustomersView); the first is the most recent customer in both.
const OLD_TOGGLE = 'label > div[style*="999px"]';

export const jobs = [
  // ── reads only ──
  job("customers: insights opens (all-time log window, customers, broadcasts, returns)", { ...cust("insights"), quiet: true },
    (p) => p.sees("Most orders"), seg("Insights")),
  job("customers: this month", { ...cust("insights"), quiet: true }, (p) => p.say("This month"), async (p) => { await seg("Insights")(p); await p.say("This Month", { in: ".nx-seg" }); }),
  job("customers: list, typed search", { ...cust("list"), quiet: true },
    (p) => p.type('input[placeholder="Search by name or phone…"]', "a"), async (p) => { await seg("List")(p); await p.type(".nx-search input", "a"); }),
  job("customers: one customer from Most Orders", { ...cust("insights"), quiet: true },
    (p) => p.sees("Most orders"), async (p) => { await seg("Insights")(p); await p.tap("[data-act=drill]"); }),
  job("group broadcast: opens (getBroadcastGroups, broadcastHistory)", { ...groups, quiet: true }, (p) => p.sees("Recent Broadcasts"), broadcast),

  // ── writes ──
  job("customers: marketing switch of the first customer", cust("list"),
    (p) => p.tap(OLD_TOGGLE), async (p) => { await seg("List")(p); await p.tap("[data-customer] [role=switch]"); }),
  job("customers: old broadcast to opted-in customers (fake sendWhatsApp, then /broadcasts)", cust("broadcast"),
    async (p) => { await p.type('textarea[placeholder="Type your broadcast message here…"]', "Made-up test message"); await p.say("Send to"); },
    async (p) => { await seg("Broadcast")(p); await p.type("[data-testid=customer-broadcast] textarea", "Made-up test message"); await p.tap("[data-act=customer-send]"); }),
  job("group broadcast: one group, a caption, confirm (fake sendBroadcast, then /broadcastHistory)", groups,
    async (p) => { await p.say("VIP customers"); await p.type('textarea[placeholder="Write your broadcast message…"]', "Made-up caption"); await p.say("Send Broadcast"); await p.say("Confirm & Send"); },
    async (p) => { await broadcast(p); await p.tap("[data-group=g0]"); await p.type("[data-testid=group-broadcast] textarea", "Made-up caption"); await p.tap("[data-act=open-send]"); await p.tap("[data-act=confirm-send]"); }),

  // Self-check: the new app switches the SECOND customer: a different customers/{key} write, which must be caught.
  job("self-check: another customer's switch", cust("list"),
    (p) => p.tap(OLD_TOGGLE), async (p) => { await seg("List")(p); await p.tap("[data-customer] [role=switch]", 1); }, { expect: "different" }),
];

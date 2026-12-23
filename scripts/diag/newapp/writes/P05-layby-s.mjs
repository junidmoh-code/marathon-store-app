// P05-layby-s: Concrete asks at Hub 2 (more.js hub2-concrete: two shoes Hub 2 holds). NOT RUN by the writer.
const hub2 = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub2", "tabState:warehouse": "concrete", "qa.more": "hub2-concrete" } };
const O = { card: (p, n = 0) => p.tap('[data-testid=pine-designer] [style*="cursor: pointer"]', n), fewer: (p) => p.tap("button[aria-label=fewer]"), send: (p) => p.say("Send ") };
const N = { card: (p, n = 0) => p.tap("[data-act=open-card]", n), fewer: (p) => p.tap('.nx-sheet [aria-label^="Less size"]'), send: (p) => p.tap("[data-act=send]") };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
export const jobs = [
  { ...hub2, name: "concrete at Hub 2: send the oldest ask", ...both(async (p, A) => { await A.card(p); await A.send(p); await p.wait(1000); }) },
  { ...hub2, name: "concrete at Hub 2: one fewer than asked, then send", ...both(async (p, A) => { await A.card(p); await A.fewer(p); await A.send(p); await p.wait(1000); }) },
  { ...hub2, name: "self-check: another Hub 2 ask sent is caught", expect: "different", old: async (p) => { await O.card(p); await O.send(p); await p.wait(1000); }, new: async (p) => { await N.card(p, 1); await N.send(p); await p.wait(1000); } },
];

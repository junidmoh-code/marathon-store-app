// P26-insights-g: the steps of the P26 cover list (S145T-TEST 3e) no SAME job did. Insights only READS, so every job is
// quiet and the reads (and the remembered report on the device) are compared.
// "Run Analysis" (A121) is PAID and is not pressed here either (the owner's rule, see P26-insights.mjs).
// A114: the out-of-stock row in P26-insights-t named "Kairo Dune Low Triple Black", which is not in today's list in
// either app (STOPPED in batch 3). "Velo Skyline Mesh Ice Blue" is: it is the first row of today's list in both apps.
const base = { as: "super", size: "iphone", role: "insights", store: { "tabState:insights": "overview" }, quiet: true };
const open = async (p) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.insights']"); };
const report = async (p, label) => { await open(p); await p.tap("[aria-label=Reports]"); await p.say(label, { in: "[role=menu]" }); };
const job = (name, oldDo, newDo, extra = {}) => ({ ...base, name, old: oldDo, new: newDo, ...extra });
const OOS = "Velo Skyline Mesh Ice Blue";

export const jobs = [
  // A114: a product row opened and closed again.
  job("insights: out of stock, a product opened and closed", async (p) => { await p.say("Out of Stock"); await p.say(OOS); await p.say(OOS); },
    async (p) => { await report(p, "Out of Stock"); const row = `[data-report=oos] .nx-item__tap[aria-label^="${OOS}"]`; await p.tap(row); await p.tap(row); }),
  // A124: the audit opened and closed (old: Close; new: back).
  job("insights: order audit opened and closed", async (p) => { await p.say("Run Order Audit"); await p.say("Close"); },
    async (p) => { await open(p); await p.tap("[data-to='you.insights.audit']"); await p.tap(".nx-back"); }),
  // A122: on the computer, another store, then the audit.
  job("insights: computer, store Trophy and the audit", async (p) => { await p.say("Trophy"); await p.say("Run Order Audit"); },
    async (p) => { await open(p); await p.tap("[aria-haspopup=dialog]"); await p.say("Trophy"); await p.tap("[data-to='you.insights.audit']"); }, { size: "desktop" }),
  // A122: on the computer, the Out of Stock report and one week back.
  job("insights: computer, out of stock a week back", async (p) => { await p.say("Out of Stock"); await p.say("Week"); await p.say("◀"); },
    async (p) => { await report(p, "Out of Stock"); await p.say("Week", { in: ".nx-seg" }); await p.tap("[data-act=period-back]"); }, { size: "desktop" }),

  // Self-check: the new app goes to Returns, the old one stays on the Overview: the remembered report differs. Must be caught.
  job("self-check: another report remembered in the new app", (p) => p.sees("Net Sales"), (p) => report(p, "Returns"), { expect: "different" }),
];

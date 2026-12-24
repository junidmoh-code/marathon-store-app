// P10-moves, second builder: what writes/P10-moves.mjs does not yet cover for the two guarded copies
// (Shipment Release, hosts/P10-moves-shipment.jsx; Excess to Central, hosts/P10-moves-excess-central.jsx):
// a delegate removed, two lines carried at once, and a planted difference for each copy that must be caught.
// Held lines need their units parked in In Transit, or the release is refused in both apps and writes nothing.
import { heldSetUp, releasedCheck } from "./P10-moves.mjs";
const hold = { as: "super", size: "iphone", role: "stock_hold" };

// The made-up data names four delegates (seed.js settings/stockHold/config/delegates). Both apps list the accounts
// in the order of the one users read (Object.entries); this finds the first one that is a delegate.
const firstDelegate = (p) => p.evaluate(() => {
  const users = Object.entries(window.__qa.get("users") || {}), dl = window.__qa.get("settings/stockHold/config/delegates") || {};
  const i = users.findIndex(([uid]) => !!dl[uid]);
  const [uid, u] = users[i] || [];
  return { i, name: u?.username || String(uid).slice(0, 6) };
});

// Excess to Central: the same set-up as writes/P10-moves.mjs (Hub 2's footwear default on, a run of 1).
const centralSetUp = (p) => p.evaluate(() => {
  const st = window.__qa.get("stock/hub2") || {}, run = {};
  for (const pid of Object.keys(st)) for (const k of Object.keys(st[pid] || {})) if ((st[pid][k]?.qty || 0) >= 3) run[k] = 1;
  window.__qa.set("config/refillEngine/footwearTargets", { hub2: true });
  window.__qa.set("config/refillEngine/footwearRunByLocation/hub2", run);
  return Object.keys(run).length;
});
const central = { as: "super", size: "iphone", role: "health" };
const oldCentral = async (p) => { await centralSetUp(p); await p.settle(); await p.say("Excess Inventory"); await p.say("Hub 2"); await p.tap('[role=button][aria-expanded="false"]'); };
const newCentral = async (p) => { await centralSetUp(p); await p.settle(); await p.tap("[data-to='stock.excess.central']"); if (await p.$('[aria-label="Hub"]')) await p.say("Hub 2", { in: '[aria-label="Hub"]' }); await p.tap("[data-act=card]"); };

export const jobs = [
  { ...hold, name: "shipment b: the owner removes a delegate",
    old: async (p) => { const d = await firstDelegate(p); if (d.i < 0) throw new Error("no delegate in the made-up data"); await p.say(`✓ ${d.name}`, { in: "div[style*='flex-wrap']" }); },
    new: async (p) => { const d = await firstDelegate(p); if (d.i < 0) throw new Error("no delegate in the made-up data"); await p.tap("[data-act=delegate]", d.i); } },
  { ...hold, name: "shipment b: two lines did not arrive; both carried, the rest released",
    old: async (p) => { await heldSetUp(p); await p.say("Check the lines"); await p.say("Not arrived", { n: 0 }); await p.say("Not arrived", { n: 0 }); await p.say("📦 Box arrived — release"); await releasedCheck(p); },
    new: async (p) => { await heldSetUp(p); await p.tap("[data-act=lines]"); await p.tap("[data-act=not-arrived][aria-pressed=false]", 0); await p.tap("[data-act=not-arrived][aria-pressed=false]", 0); await p.tap("[data-act=release]"); await releasedCheck(p); } },
  { ...hold, name: "shipment b: a line marked, then marked back as here, then all released",
    old: async (p) => { await heldSetUp(p); await p.say("Check the lines"); await p.say("Not arrived"); await p.say("↩ It IS here"); await p.say("📦 Box arrived — release"); await releasedCheck(p); },
    new: async (p) => { await heldSetUp(p); await p.tap("[data-act=lines]"); await p.tap("[data-act=not-arrived]"); await p.tap("[data-act=not-arrived][aria-pressed=true]"); await p.tap("[data-act=release]"); await releasedCheck(p); } },

  // ── Self-checks: a planted difference in each copied action must be caught ──
  { ...hold, name: "self-check b: another line marked not arrived", expect: "different",
    old: async (p) => { await heldSetUp(p); await p.say("Check the lines"); await p.say("Not arrived", { n: 0 }); await p.say("📦 Box arrived — release"); await releasedCheck(p); },
    new: async (p) => { await heldSetUp(p); await p.tap("[data-act=lines]"); await p.tap("[data-act=not-arrived]", 1); await p.tap("[data-act=release]"); await releasedCheck(p); } },
  { ...central, name: "self-check b: excess to central sends one fewer than the old", expect: "different",
    old: async (p) => { await oldCentral(p); await p.say("Transfer ", { in: "body" }); },
    new: async (p) => { await newCentral(p); await p.tap("[data-card] button[aria-label^=Less]"); await p.tap("[data-act=transfer]"); } },
];

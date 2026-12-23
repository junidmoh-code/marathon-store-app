// P10-moves-s: a transfer whose every line landed but whose record was not closed (Finalize), and Move Excess to the hub
// with its pick list. What the made-up data lacks is put in with __qa.set before anything is tapped, the same in both
// apps; that is not a write of the app. NOT RUN by the writer.
const stock = (tab) => ({ as: "super", size: "iphone", role: "stock", store: { "tabState:stock": tab } });
const transit = stock("intransit"), excess = stock("excess");
const T1 = "[data-transfer='qa-transfer-1']";
const landed = async (p, short = 0) => { await p.evaluate((short) => { const at = "transfers/qa-transfer-1", lines = window.__qa.get(`${at}/lines`), got = JSON.parse(JSON.stringify(lines)); const pid = Object.keys(got)[0], k = Object.keys(got[pid])[0]; got[pid][k] -= short; window.__qa.set(`${at}/received`, got); }, short); await p.wait(700); };
/** One clothing size at Marathon PE is over its target; Hub 2 is short of the same size by `need`. */
const hubNeed = async (p, need = 40) => { const ok = await p.evaluate((need) => {
  const st = window.__qa.get("stock/marathon-pe") || {}, hub = window.__qa.get("stock/hub2") || {}, prods = window.__qa.get("products") || {};
  for (const pid of Object.keys(st).sort()) { if (prods[pid]?.productType !== "clothing") continue;
    for (const k of Object.keys(st[pid]).sort()) if ((st[pid][k]?.qty || 0) >= 4) { window.__qa.set(`stock_targets/marathon-pe/${pid}/${k}`, { target: 1 }); window.__qa.set(`stock_targets/hub2/${pid}/${k}`, { target: Math.max(hub[pid]?.[k]?.qty || 0, 0) + need }); return true; } }
  return false; }, need); if (!ok) throw new Error("no clothing size with 4 units at Marathon PE"); await p.wait(700); };

export const jobs = [
  { ...transit, name: "transit: everything landed, Finalize Record",
    old: async (p) => { await landed(p); await p.say("Finalize record"); await p.wait(1000); },
    new: async (p) => { await landed(p); await p.tap(`${T1} [data-act=finalize]`); await p.wait(1000); } },
  { ...transit, name: "transit: landed one short, Finalize Record",
    old: async (p) => { await landed(p, 1); await p.say("Finalize record"); await p.wait(1000); },
    new: async (p) => { await landed(p, 1); await p.tap(`${T1} [data-act=finalize]`); await p.wait(1000); } },
  { ...excess, name: "excess: a shop's surplus to the hub that needs it",
    old: async (p) => { await hubNeed(p); await p.sees("to Hub 2"); await p.say("Transfer "); await p.wait(1000); },
    new: async (p) => { await hubNeed(p); await p.tap("[data-act=transfer]"); await p.wait(1000); } },
  { ...excess, name: "excess: one fewer than the hub's need",
    old: async (p) => { await hubNeed(p); await p.say("−"); await p.say("Transfer "); await p.wait(1000); },
    new: async (p) => { await hubNeed(p); await p.tap("[data-card] button[aria-label^=Less]"); await p.tap("[data-act=transfer]"); await p.wait(1000); } },
  { ...excess, name: "excess: print the pick list to Hub 2 (moves nothing)",
    old: async (p) => { await hubNeed(p); await p.say("🖨 Marathon PE → Hub 2"); await p.wait(1000); },
    new: async (p) => { await hubNeed(p); await p.tap("[aria-label='Print Pick Lists'][aria-haspopup=menu]"); await p.say("Marathon PE → Hub 2", { in: ".nx-menu" }); await p.wait(1000); } },
  // Planted: the new side finds one line short.
  { ...transit, name: "self-check: a record closed as short is caught", expect: "different",
    old: async (p) => { await landed(p); await p.say("Finalize record"); await p.wait(1000); },
    new: async (p) => { await landed(p, 1); await p.tap(`${T1} [data-act=finalize]`); await p.wait(1000); } },
];
